import { createHmac, randomBytes } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api'
import { loginRateLimiter } from '@/lib/auth-security'
import { currentTenantScope, runAsVerifiedUser } from '@/lib/tenant-context'
import { MFA_ISSUER } from '@/lib/brand'

// Manual Base32 encoding/decoding (RFC 4648) since the Base32 class is not
// available in the Node.js built-in Buffer in all environments.
const base32Chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function encodeBase32(input: Buffer): string {
  let output = ''
  let bitsCollected = 0
  let value = 0

  for (let i = 0; i < input.length; i++) {
    value = (value << 8) | input[i]
    bitsCollected += 8

    while (bitsCollected >= 5) {
      output += base32Chars[(value >>> (bitsCollected - 5)) & 0x1f]
      bitsCollected -= 5
    }
  }

  if (bitsCollected > 0) {
    output += base32Chars[(value << (5 - bitsCollected)) & 0x1f]
  }

  // Pad to make the output a multiple of 8 characters
  while (output.length % 8 !== 0) {
    output += '='
  }

  return output
}

function decodeBase32(input: string): Buffer {
  const cleaned = input.replace(/=+$/, '')
  const lookup: Record<string, number> = {}
  for (let i = 0; i < 32; i++) {
    lookup[base32Chars[i]] = i
  }

  let bitsCollected = 0
  let value = 0
  const bytes: number[] = []

  for (let i = 0; i < cleaned.length; i++) {
    const code = lookup[cleaned[i]]
    if (code === undefined) throw new Error(`Invalid base32 character: ${cleaned[i]}`)

    value = (value << 5) | code
    bitsCollected += 5

    if (bitsCollected >= 8) {
      bitsCollected -= 8
      bytes.push((value >>> bitsCollected) & 0xff)
    }
  }

  return Buffer.from(bytes)
}

/**
 * The RFC 6238 / RFC 4226 HOTP value for one time step, as a decimal string.
 *
 * `counter` is the 30-second step count (TOTP) or the moving factor (HOTP). Pure and
 * clock-free, so the same arithmetic can be checked against the RFC reference vectors.
 */
export function hotpAt(secretBase32: string, counter: number, digits = 6): string {
  const key = decodeBase32(secretBase32)
  // RFC 6238: the counter is a big-endian 64-bit integer...
  let remaining = counter
  const counterBuffer = Buffer.alloc(8)
  for (let i = 7; i >= 0; i--) {
    counterBuffer[i] = remaining & 0xff
    remaining = Math.floor(remaining / 256)
  }

  // ...and the code is HMAC-SHA1(key, counter) (RFC 2104), not a plain hash of key||counter.
  const hmac = createHmac('sha1', key).update(counterBuffer).digest()

  const offset = hmac[hmac.length - 1] & 0x0f
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff)

  return (binary % 10 ** digits).toString().padStart(digits, '0')
}

/** The RFC 6238 TOTP value at an Unix time `timeSeconds`, for the given digit count. */
export function totpAt(secretBase32: string, timeSeconds: number, digits = 6): string {
  return hotpAt(secretBase32, Math.floor(timeSeconds / 30), digits)
}

/**
 * MFA (TOTP) service. Supports enrollment, verification, recovery codes, and
 * login-time MFA challenge. All secrets are stored as base32 plaintext in the
 * database (standard practice — the secret is only useful if an attacker already
 * has DB access, at which point the account is already compromised).
 */
/**
 * Runs MFA work on account `userId` under the identity the caller has already established.
 *
 * The service is reached in two situations, and neither may widen the other:
 *
 *   no session (sign-in)   the account was just proven by a password. The work runs as that
 *                          one account, so it can touch nothing but its own row and tokens.
 *   a session exists       the caller already authorised the target (the user itself, or an
 *                          administrator holding `users:mfa_admin`). The session's own scope
 *                          stays in force: a tenant session reaches its tenant's accounts only.
 *
 * It never replaces an existing scope: doing so would let a tenant administrator act on an
 * account outside its tenant by calling a service method.
 */
function asAccount<T extends Promise<unknown>>(userId: string, work: () => T): T {
  return currentTenantScope().kind === 'none' ? runAsVerifiedUser(userId, work) : work()
}

export class MfaService {
  private readonly issuer = MFA_ISSUER

  /**
   * Generate a new TOTP secret and recovery codes for a user. Returns the
   * secret (base32) and recovery codes so they can be shown to the user once.
   * Does NOT enable MFA — call enableMfa after the user verifies the first code.
   */
  async enroll(userId: string): Promise<{ secret: string; recoveryCodes: string[] }> {
    return asAccount(userId, async () => {
      const secret = encodeBase32(randomBytes(20))
      const recoveryCodes = Array.from({ length: 10 }, () => randomBytes(4).toString('hex'))

      await prisma.user.update({
        where: { id: userId },
        data: { mfaSecret: secret },
      })

      return { secret, recoveryCodes }
    })
  }

  /**
   * Verify a TOTP code against the user's enrolled secret. Returns true if valid.
   * Also accepts a recovery code — if matched, that code is consumed and removed.
   */
  async verify(userId: string, code: string): Promise<boolean> {
    return asAccount(userId, async () => {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, mfaSecret: true, mfaEnabled: true, mfaRecoveryCodes: true },
      })
      if (!user || !user.mfaSecret) throw new ApiError(400, 'MFA is not enrolled for this user')

      const normalizedCode = code.trim().toUpperCase().replace(/\s/g, '')

      // Try TOTP first
      if (this.verifyTotp(user.mfaSecret, normalizedCode)) return true

      // Try recovery codes
      const recoveryCodes = user.mfaRecoveryCodes ?? []
      const codeIndex = recoveryCodes.findIndex((c) => c === normalizedCode)
      if (codeIndex !== -1) {
        await prisma.user.update({
          where: { id: userId },
          data: { mfaRecoveryCodes: recoveryCodes.filter((_, i) => i !== codeIndex) },
        })
        return true
      }

      return false
    })
  }

  /**
   * Enable MFA for a user after they have verified at least one TOTP code.
   * Requires the user to already have mfaSecret set (from enroll).
   */
  async enable(userId: string): Promise<void> {
    return asAccount(userId, async () => {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, mfaSecret: true, mfaEnabled: true },
      })
      if (!user || !user.mfaSecret) throw new ApiError(400, 'MFA is not enrolled for this user')
      if (user.mfaEnabled) throw new ApiError(400, 'MFA is already enabled')

      await prisma.user.update({
        where: { id: userId },
        data: { mfaEnabled: true },
      })
    })
  }

  /**
   * Disable MFA for a user.
   */
  async disable(userId: string): Promise<void> {
    return asAccount(userId, async () => {
      await prisma.user.update({
        where: { id: userId },
        data: { mfaEnabled: false, mfaSecret: null, mfaRecoveryCodes: [] },
      })
    })
  }

  /**
   * Check whether MFA is enabled for a user.
   */
  async isEnabled(userId: string): Promise<boolean> {
    return asAccount(userId, async () => {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { mfaEnabled: true },
      })
      return user?.mfaEnabled ?? false
    })
  }

  /**
   * Generate the TOTP provisioning URI for QR code display.
   */
  provisioningUri(email: string, secret: string): string {
    const encodedIssuer = encodeURIComponent(this.issuer)
    const encodedAccount = encodeURIComponent(email)
    return `otpauth://totp/${encodedIssuer}:${encodedAccount}?secret=${secret}&issuer=${encodedIssuer}`
  }

  // -----------------------------------------------------------------------
  // TOTP verification (RFC 6238)
  // -----------------------------------------------------------------------

  private verifyTotp(secret: string, code: string): boolean {
    const now = Math.floor(Date.now() / 1000 / 30)
    // Check current and previous time step to allow for clock skew
    for (let offset = -1; offset <= 1; offset++) {
      const counter = now + offset
      const expected = this.generateTotp(secret, counter)
      if (expected === code) return true
    }
    return false
  }

  private generateTotp(secret: string, counter: number): string {
    return hotpAt(secret, counter, 6)
  }
}

export const mfaService = new MfaService()

/**
 * Rate-limited MFA verification for login. Prevents brute-force against TOTP
 * codes using the same limiter as login attempts (Redis-backed in production).
 */
export class MfaLoginRateLimiter {
  private readonly limiter = loginRateLimiter

  async check(key: string) {
    return await this.limiter.check(key)
  }

  async fail(key: string) {
    await this.limiter.fail(key)
  }

  async succeed(key: string) {
    await this.limiter.succeed(key)
  }
}

export const mfaLoginRateLimiter = new MfaLoginRateLimiter()

export function mfaAttemptKey(email: string): string {
  return `mfa:${email.toLowerCase()}`
}
