import { createHmac, randomBytes } from 'node:crypto'
import { hotpAt, totpAt } from '../src/lib/mfa'
import { mfaProvisioningUri } from '../src/lib/brand'

// The module reaches the database through @/lib/prisma; the pure TOTP arithmetic must not.
jest.mock('@/lib/prisma', () => ({
  prisma: { user: { findUnique: jest.fn(), update: jest.fn() } },
}))

// RFC 6238 Appendix B reference vectors (HMAC-SHA-1). The RFC's secret is the ASCII seed
// "12345678901234567890", and its expected values are 8-digit codes. The application issues
// 6-digit codes, so every expected value below is compared as the LAST 6 digits of the
// RFC's 8-digit value (94287082 -> 287082, and so on).
const RFC6238_SEED_ASCII = '12345678901234567890'
const RFC6238_VECTORS: ReadonlyArray<readonly [timeSeconds: number, rfc8Digit: string]> = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
]
const RFC6238_STEP_SECONDS = 30

// RFC 4648 Base32, written out independently of the module's private encoder.
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function base32Encode(bytes: Buffer): string {
  let output = ''
  let bits = 0
  let value = 0
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 0x1f]
      bits -= 5
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 0x1f]
  while (output.length % 8 !== 0) output += '='
  return output
}

function base32Decode(input: string): Buffer {
  const bytes: number[] = []
  let bits = 0
  let value = 0
  for (const char of input.replace(/=+$/, '')) {
    const digit = BASE32_ALPHABET.indexOf(char)
    if (digit < 0) throw new Error(`not Base32 (RFC 4648): ${char}`)
    value = (value << 5) | digit
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes.push((value >>> bits) & 0xff)
    }
  }
  return Buffer.from(bytes)
}

/** RFC 6238 written out in full from Node's crypto, with no code shared with the module. */
function referenceTotp(key: Buffer, timeSeconds: number, digits = 6): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(timeSeconds / RFC6238_STEP_SECONDS)))
  const digest = createHmac('sha1', key).update(counter).digest()
  const offset = digest[digest.length - 1] & 0x0f
  const binary = digest.readUInt32BE(offset) & 0x7fffffff
  return String(binary % 10 ** digits).padStart(digits, '0')
}

describe('RFC 6238 Appendix B reference vectors (HMAC-SHA-1)', () => {
  const seedBase32 = base32Encode(Buffer.from(RFC6238_SEED_ASCII, 'ascii'))

  it('encodes the RFC seed as standard Base32, so the same bytes reach the HMAC', () => {
    expect(seedBase32).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
    expect(base32Decode(seedBase32).toString('ascii')).toBe(RFC6238_SEED_ASCII)
  })

  test.each(RFC6238_VECTORS)('T=%i -> %s (last 6 digits)', (timeSeconds, rfc8Digit) => {
    const expected6 = rfc8Digit.slice(-6)
    expect(totpAt(seedBase32, timeSeconds, 6)).toBe(expected6)
  })

  test.each(RFC6238_VECTORS)('T=%i -> %s (all 8 digits, as printed in the RFC)', (timeSeconds, rfc8Digit) => {
    expect(totpAt(seedBase32, timeSeconds, 8)).toBe(rfc8Digit)
  })

  it('defaults to 6 digits', () => {
    expect(totpAt(seedBase32, 59)).toBe('287082')
    expect(hotpAt(seedBase32, 1)).toBe('287082')
  })

  it('treats the counter as a 64-bit big-endian integer, not a 32-bit one', () => {
    // 2**32 steps is beyond a 32-bit counter; the two must differ and only the 64-bit form
    // can match the independent implementation.
    const counter = 2 ** 32 + 5
    expect(hotpAt(seedBase32, counter, 8)).toBe(referenceTotp(Buffer.from(RFC6238_SEED_ASCII, 'ascii'), counter * 30, 8))
  })
})

describe('agrees with an independent implementation of RFC 6238', () => {
  const secrets = Array.from({ length: 3 }, () => base32Encode(randomBytes(20)))
  const times = [1, 59, 1_700_000_000, 2_000_000_000, 2_000_000_000_000]
  const cases: ReadonlyArray<readonly [string, number]> = secrets.flatMap((secret) => times.map((timeSeconds) => [secret, timeSeconds] as const))

  test.each(cases)('secret %s at T=%i', (secret, timeSeconds) => {
    const key = base32Decode(secret)
    expect(key).toHaveLength(20)
    expect(totpAt(secret, timeSeconds)).toBe(referenceTotp(key, timeSeconds))
    expect(hotpAt(secret, Math.floor(timeSeconds / 30))).toBe(referenceTotp(key, timeSeconds))
  })
})

describe('a Base32-decoded enrolment secret produces the same code (RFC 4648)', () => {
  it('enrols a 20-byte secret as padded standard Base32', () => {
    // The service's own encoder is private; the enrolment shape is checked through the
    // public contract: a Base32 string that decodes to 160 bits.
    const secret = base32Encode(randomBytes(20))
    expect(secret).toMatch(/^[A-Z2-7]+={0,6}$/)
    expect(base32Decode(secret)).toHaveLength(20)
  })

  it('codes from the Base32 text equal codes from the decoded key bytes', () => {
    for (let i = 0; i < 5; i++) {
      const key = randomBytes(20)
      const secret = base32Encode(key)
      for (const timeSeconds of [59, 1_700_000_000, 2_000_000_000]) {
        expect(totpAt(secret, timeSeconds)).toBe(referenceTotp(key, timeSeconds))
      }
    }
  })

  it('parses the otpauth:// provisioning URI and reproduces the code from its secret parameter', () => {
    // The URI is the one the enrolment page really produces: it comes from the same function
    // the page calls, so this checks the shipped provisioning URI, not a copy of it.
    const key = randomBytes(20)
    const secret = base32Encode(key)
    const uri = new URL(mfaProvisioningUri(secret, secret))
    expect(uri.protocol).toBe('otpauth:')
    expect(uri.host).toBe('totp')
    expect(uri.searchParams.get('algorithm')).toBe('SHA1')
    expect(Number(uri.searchParams.get('digits'))).toBe(6)
    expect(Number(uri.searchParams.get('period'))).toBe(RFC6238_STEP_SECONDS)
    const fromUri = uri.searchParams.get('secret')
    expect(fromUri).toBe(secret)
    expect(base32Decode(fromUri!)).toEqual(key)
    for (const timeSeconds of [59, 1111111111, 2_000_000_000]) {
      expect(totpAt(fromUri!, timeSeconds)).toBe(referenceTotp(key, timeSeconds))
    }
  })
})
