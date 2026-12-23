import { createHash, randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'

/**
 * Second-factor challenge for sign-in.
 *
 * After a correct password, the server issues a short-lived, single-use challenge rather than
 * a session. The browser holds only an opaque random id in an HttpOnly cookie; the user it
 * belongs to never leaves the server, so a client cannot choose whose second factor to verify.
 *
 * The store is in-process. That is sufficient for a single application instance and it means
 * a restart simply asks users to sign in again. It is not shared between replicas: with more
 * than one instance this must move to the shared store used for rate limiting.
 */

export const MFA_CHALLENGE_COOKIE = 'aca-ticketops-mfa-challenge'
/** Lifetime of a challenge: enough to open an authenticator app, short enough to be useless if stolen. */
export const MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000

interface Challenge {
  readonly userId: string
  readonly expiresAt: number
}

type Store = Map<string, Challenge>

const globalStore = globalThis as unknown as { __mfaChallenges: Store | undefined }

function challenges(): Store {
  const existing = globalStore.__mfaChallenges
  if (existing) return existing
  const created: Store = new Map()
  globalStore.__mfaChallenges = created
  return created
}

/** Only the SHA-256 of an id is kept, so a memory dump cannot be replayed as a challenge. */
const digest = (id: string): string => createHash('sha256').update(id).digest('hex')

export function createMfaChallenge(userId: string, now = Date.now()): string {
  const id = randomBytes(32).toString('base64url')
  const store = challenges()
  // Drop expired entries while we are here; the store stays bounded by active challenges.
  for (const [key, challenge] of store) if (challenge.expiresAt <= now) store.delete(key)
  store.set(digest(id), { userId, expiresAt: now + MFA_CHALLENGE_TTL_MS })
  return id
}

/**
 * Redeems a challenge: returns the user it was issued for and invalidates it.
 * A second presentation of the same id, or an expired or unknown one, yields null.
 */
export function consumeMfaChallenge(id: string | null | undefined, now = Date.now()): string | null {
  if (!id) return null
  const store = challenges()
  const key = digest(id)
  const challenge = store.get(key)
  if (!challenge) return null
  store.delete(key)
  if (challenge.expiresAt <= now) return null
  return challenge.userId
}

export async function setMfaChallengeCookie(id: string): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.set(MFA_CHALLENGE_COOKIE, id, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    // Not a session: scoped to the one endpoint that redeems it.
    path: '/api/auth/mfa',
    maxAge: Math.floor(MFA_CHALLENGE_TTL_MS / 1000),
  })
}

export async function clearMfaChallengeCookie(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.delete(MFA_CHALLENGE_COOKIE)
}

export async function readMfaChallengeCookie(): Promise<string | null> {
  const cookieStore = await cookies()
  return cookieStore.get(MFA_CHALLENGE_COOKIE)?.value ?? null
}
