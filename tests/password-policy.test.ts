import {
  minimumPasswordLength,
  passwordSchemaFor,
  isCommonPassword,
  passwordStrength,
  PASSWORD_MIN_MFA,
  PASSWORD_MIN_PASSWORD_ONLY,
  PASSWORD_MAX,
} from '@/lib/password-policy'

describe('password policy (Module 2)', () => {
  it('uses 6 as the minimum when MFA is mandatory, 7 otherwise', () => {
    expect(PASSWORD_MIN_MFA).toBe(6)
    expect(PASSWORD_MIN_PASSWORD_ONLY).toBe(7)
    expect(minimumPasswordLength(true)).toBe(6)
    expect(minimumPasswordLength(false)).toBe(7)
  })

  it('accepts a 6-character password only when MFA is mandatory', () => {
    expect(passwordSchemaFor(true).safeParse('abcdef').success).toBe(true)
    expect(passwordSchemaFor(false).safeParse('abcdef').success).toBe(false)
  })

  it('accepts passphrases and password-manager output without composition rules', () => {
    // No uppercase/digit/symbol required: a long lowercase passphrase is fine.
    expect(passwordSchemaFor(false).safeParse('correct horse battery staple').success).toBe(true)
    // A short password with all four character classes is still rejected for length alone.
    expect(passwordSchemaFor(false).safeParse('aA1!').success).toBe(false)
  })

  it('accepts at least 64 characters and rejects more than 64', () => {
    expect(passwordSchemaFor(false).safeParse('x'.repeat(64)).success).toBe(true)
    expect(passwordSchemaFor(false).safeParse('x'.repeat(65)).success).toBe(false)
    expect(PASSWORD_MAX).toBe(64)
  })

  it('rejects common passwords', () => {
    for (const bad of ['password', 'Password123', '12345678', 'qwerty', 'behindplay', 'admin']) {
      expect(isCommonPassword(bad)).toBe(true)
      expect(passwordSchemaFor(false).safeParse(bad).success).toBe(false)
    }
  })

  it('does not reject an uncommon password', () => {
    expect(isCommonPassword('kohli-drive-cover-2026')).toBe(false)
    expect(passwordSchemaFor(false).safeParse('kohli-drive-cover-2026').success).toBe(true)
  })

  it('scores strength monotonically with length and variety', () => {
    expect(passwordStrength('')).toBe(0)
    expect(passwordStrength('abc')).toBe(0)
    expect(passwordStrength('abcdefgh')).toBeLessThanOrEqual(passwordStrength('Abcdefgh123'))
    expect(passwordStrength('Correct Horse Battery Staple 2026!')).toBe(4)
  })
})
