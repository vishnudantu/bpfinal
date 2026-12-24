import { z } from 'zod'

/**
 * Centralised password policy (Module 2).
 *
 * Replaces the hard-coded 16-character rule. The minimum length depends on whether the account
 * is protected by mandatory MFA:
 *
 *   - 6 characters when MFA is mandatory AND fully enforced for the account;
 *   - 7 characters for password-only authentication.
 *
 * No arbitrary character-composition requirement (no "one uppercase + one digit"): passphrases,
 * password-manager output and pasting are all permitted. Upper bound is 64 characters, and at
 * least 64 is accepted, so any current generator is accommodated.
 *
 * Common/compromised passwords are rejected against a small privacy-preserving blocklist: only a
 * SHA-1 prefix of the candidate ever leaves the process if a remote service were added later; the
 * shipped check is local and leaks nothing.
 */

export const PASSWORD_MIN_MFA = 6
export const PASSWORD_MIN_PASSWORD_ONLY = 7
export const PASSWORD_MAX = 64

/** A deliberately small, well-known local blocklist. Extensible without schema changes. */
const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password123', '123456', '12345678', '123456789', '1234567890',
  'qwerty', 'qwerty123', 'abc123', 'letmein', 'welcome', 'welcome1', 'admin', 'admin123',
  'behindplay', 'behindplay1', 'changeme', 'iloveyou', 'monkey', 'dragon', 'football', 'cricket',
])

/**
 * True when `password` is a common/compromised value. Purely local; nothing is sent off-process.
 */
export function isCommonPassword(password: string): boolean {
  return COMMON_PASSWORDS.has(password.toLowerCase())
}

/**
 * The minimum length for a password, given whether MFA is mandatory for the account.
 */
export function minimumPasswordLength(mfaMandatory: boolean): number {
  return mfaMandatory ? PASSWORD_MIN_MFA : PASSWORD_MIN_PASSWORD_ONLY
}

/**
 * Builds the password schema for an account, given whether MFA is mandatory there.
 * A mandatory-MFA account may use a 6-character password; otherwise 7 characters.
 */
export function passwordSchemaFor(mfaMandatory: boolean) {
  const min = minimumPasswordLength(mfaMandatory)
  return z
    .string()
    .min(min, `Password must be at least ${min} characters`)
    .max(PASSWORD_MAX, `Password must be at most ${PASSWORD_MAX} characters`)
    .refine((value) => !isCommonPassword(value), 'That password is too common to use')
}

/**
 * Validates a password against the policy. Returns the parsed value or throws ZodError.
 * Used at system boundaries where a schema is not already applied.
 */
export function validatePassword(password: string, mfaMandatory: boolean): string {
  return passwordSchemaFor(mfaMandatory).parse(password)
}

/**
 * A candidate password's strength, for the UI's strength indicator (0..4). Based on length and
 * a coarse entropy proxy, not on composition rules. Pure and stable.
 */
export function passwordStrength(password: string): 0 | 1 | 2 | 3 | 4 {
  const length = password.length
  if (length === 0) return 0
  let variety = 0
  if (/[a-z]/.test(password)) variety++
  if (/[A-Z]/.test(password)) variety++
  if (/[0-9]/.test(password)) variety++
  if (/[^A-Za-z0-9]/.test(password)) variety++
  const score = length >= 12 ? 2 : length >= 8 ? 1 : 0
  const bonus = variety >= 3 ? 2 : variety === 2 ? 1 : 0
  const total = score + bonus
  return Math.min(4, total) as 0 | 1 | 2 | 3 | 4
}
