import { LoginRateLimiter, type RateLimitResult } from './auth-core'
import { RedisRateLimiter } from './redis-rate-limiter'

// Rate limiter used for login attempts. Prefers the Redis-backed shared instance
// when REDIS_URL is configured (production multi-replica), falls back to the
// local LoginRateLimiter for development/single-replica deployments.
export const loginRateLimiter: AuthRateLimiter =
  process.env.REDIS_URL !== undefined
    ? new RedisRateLimiter(process.env.REDIS_URL)
    : new LoginRateLimiter()

// Same bounded limiter used for password changes, keyed by authenticated account
// so a stolen session cannot be used for unlimited password guessing.
export const passwordRateLimiter = new LoginRateLimiter({ maxAttempts: 5 })

// Both LoginRateLimiter (sync) and RedisRateLimiter (async) satisfy this.
// Callers must `await` the result of check/fail/succeed to support both.
export interface AuthRateLimiter {
  check: (key: string) => RateLimitResult | Promise<RateLimitResult>
  fail: (key: string) => void | Promise<unknown>
  succeed: (key: string) => void | Promise<unknown>
}

/**
 * Whether a reverse proxy controlled by the operator fronts the application.
 *
 * Only then may `X-Forwarded-For` be believed. A client that reaches the application directly
 * sets that header freely, so trusting it unconditionally would let an attacker choose a new
 * rate-limit bucket for every password guess. Off by default.
 */
export function trustedProxyEnabled(): boolean {
  return (process.env.TRUST_PROXY ?? '').trim().toLowerCase() === 'true'
}

/**
 * Builds the rate-limit key for a sign-in attempt: one bucket per client address and email.
 *
 * The client address is taken from `X-Forwarded-For` only when a trusted proxy is configured.
 * Otherwise the peer address is unknown and every caller shares a single bucket per email,
 * which limits guessing more strictly rather than less.
 */
export function loginAttemptKey(request: Request, email: string): string {
  const forwardedAddress = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  const address = trustedProxyEnabled() && forwardedAddress ? forwardedAddress : 'local'
  return `${address}:${email}`
}
