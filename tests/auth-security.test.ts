import { loginAttemptKey, trustedProxyEnabled } from '../src/lib/auth-security'

function request(headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/api/auth/login', { headers })
}

const EMAIL = 'operator@example.test'

describe('loginAttemptKey', () => {
  const original = process.env.TRUST_PROXY

  afterEach(() => {
    if (original === undefined) delete process.env.TRUST_PROXY
    else process.env.TRUST_PROXY = original
  })

  it('does not trust X-Forwarded-For by default', () => {
    delete process.env.TRUST_PROXY
    expect(trustedProxyEnabled()).toBe(false)

    const key = loginAttemptKey(request({ 'x-forwarded-for': '203.0.113.7' }), EMAIL)

    // The spoofed address must not reach the key: it would give the caller a private bucket.
    expect(key).toBe(`local:${EMAIL}`)
    expect(key).not.toContain('203.0.113.7')
  })

  it('gives every caller the same bucket per email when no proxy is trusted', () => {
    delete process.env.TRUST_PROXY
    const first = loginAttemptKey(request({ 'x-forwarded-for': '1.1.1.1' }), EMAIL)
    const second = loginAttemptKey(request({ 'x-forwarded-for': '2.2.2.2' }), EMAIL)

    expect(first).toBe(second)
  })

  it('an attacker cannot mint fresh buckets by varying X-Forwarded-For', () => {
    delete process.env.TRUST_PROXY
    const keys = new Set(
      Array.from({ length: 50 }, (_, index) => loginAttemptKey(request({ 'x-forwarded-for': `10.0.${index}.${index}` }), EMAIL)),
    )

    expect(keys.size).toBe(1)
  })

  it('uses the first forwarded address only when a proxy is trusted', () => {
    process.env.TRUST_PROXY = 'true'

    expect(trustedProxyEnabled()).toBe(true)
    expect(loginAttemptKey(request({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' }), EMAIL)).toBe(`203.0.113.7:${EMAIL}`)
  })

  it.each(['TRUE', ' true ', 'True'])('accepts the flag case-insensitively: %s', (value) => {
    process.env.TRUST_PROXY = value
    expect(trustedProxyEnabled()).toBe(true)
  })

  it.each(['false', 'yes', '1', 'on', ''])('is off for any value other than true: %s', (value) => {
    process.env.TRUST_PROXY = value
    expect(trustedProxyEnabled()).toBe(false)
  })

  it('falls back to the shared bucket when the trusted header is absent', () => {
    process.env.TRUST_PROXY = 'true'
    expect(loginAttemptKey(request(), EMAIL)).toBe(`local:${EMAIL}`)
  })

  it('keys per email, so one account cannot lock out another', () => {
    delete process.env.TRUST_PROXY
    expect(loginAttemptKey(request(), 'a@example.test')).not.toBe(loginAttemptKey(request(), 'b@example.test'))
  })
})
