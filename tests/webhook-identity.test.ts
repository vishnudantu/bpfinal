import { createHmac } from 'node:crypto'
import { hmacSha256Hex, identifyWebhookTenant, secretEquals, signatureMatches, type TenantCredential } from '@/lib/webhook-identity'

const ALPHA: TenantCredential = { tenantId: 'tenant-alpha', secret: 'alpha-secret-0001' }
const BETA: TenantCredential = { tenantId: 'tenant-beta', secret: 'beta-secret-0002' }
const BOTH = [ALPHA, BETA]

const sign = (secret: string, body: string) => createHmac('sha256', secret).update(body, 'utf8').digest('hex')

describe('identifyWebhookTenant', () => {
  it('identifies the tenant whose secret was presented', () => {
    expect(identifyWebhookTenant('alpha-secret-0001', BOTH)?.tenantId).toBe('tenant-alpha')
    expect(identifyWebhookTenant('beta-secret-0002', BOTH)?.tenantId).toBe('tenant-beta')
  })

  it('identifies nobody for an unknown, empty or missing secret', () => {
    expect(identifyWebhookTenant('not-a-secret', BOTH)).toBeNull()
    expect(identifyWebhookTenant('', BOTH)).toBeNull()
    expect(identifyWebhookTenant('alpha-secret-0001', [])).toBeNull()
  })

  it('requires the whole secret: a prefix or a superset is not a match', () => {
    expect(identifyWebhookTenant('alpha-secret-00', BOTH)).toBeNull()
    expect(identifyWebhookTenant('alpha-secret-0001-extra', BOTH)).toBeNull()
    expect(identifyWebhookTenant('ALPHA-SECRET-0001', BOTH)).toBeNull()
  })

  it('identifies NEITHER tenant when two tenants share a secret', () => {
    const duplicated = [ALPHA, { tenantId: 'tenant-beta', secret: ALPHA.secret }]
    expect(identifyWebhookTenant(ALPHA.secret, duplicated)).toBeNull()
  })

  it('ignores a tenant whose secret is blank', () => {
    expect(identifyWebhookTenant('', [{ tenantId: 'blank', secret: '' }, ALPHA])).toBeNull()
    expect(identifyWebhookTenant('anything', [{ tenantId: 'blank', secret: '' }])).toBeNull()
  })

  it('does not depend on which tenant appears first', () => {
    expect(identifyWebhookTenant(BETA.secret, [BETA, ALPHA])?.tenantId).toBe('tenant-beta')
    expect(identifyWebhookTenant(BETA.secret, [ALPHA, BETA])?.tenantId).toBe('tenant-beta')
  })
})

describe('secretEquals', () => {
  it('compares whole secrets of any length exactly', () => {
    const long = 'x'.repeat(5_000)
    expect(secretEquals(long, long)).toBe(true)
    // Same long prefix, different final character: must not be equal.
    expect(secretEquals(long, long.slice(0, -1) + 'y')).toBe(false)
    // A very long secret and its own prefix must not be equal either.
    expect(secretEquals(long, long.slice(0, 4_000))).toBe(false)
  })

  it('treats empty strings as unequal to anything non-empty and equal to each other', () => {
    expect(secretEquals('', '')).toBe(true)
    expect(secretEquals('', 'a')).toBe(false)
  })

  it('is sensitive to a single-character difference anywhere', () => {
    const base = 'abcdefghijklmnop'
    for (let index = 0; index < base.length; index += 1) {
      const changed = base.slice(0, index) + (base[index] === 'a' ? 'b' : 'a') + base.slice(index + 1)
      expect(secretEquals(base, changed)).toBe(false)
    }
    expect(secretEquals(base, base)).toBe(true)
  })
})

describe('signatureMatches', () => {
  const body = '{"event":"SALE"}'

  it('accepts a correct HMAC-SHA256 signature, with or without the sha256= prefix', () => {
    const good = sign(ALPHA.secret, body)
    expect(signatureMatches(body, ALPHA.secret, good)).toBe(true)
    expect(signatureMatches(body, ALPHA.secret, `sha256=${good}`)).toBe(true)
  })

  it('rejects a signature made with another tenant\'s secret', () => {
    expect(signatureMatches(body, ALPHA.secret, sign(BETA.secret, body))).toBe(false)
  })

  it('rejects a signature over a different body', () => {
    expect(signatureMatches(body + ' ', ALPHA.secret, sign(ALPHA.secret, body))).toBe(false)
  })

  it('rejects a malformed or missing signature and an empty secret', () => {
    expect(signatureMatches(body, ALPHA.secret, '')).toBe(false)
    expect(signatureMatches(body, ALPHA.secret, 'not-hex')).toBe(false)
    expect(signatureMatches(body, '', sign('', body))).toBe(false)
  })

  it('agrees with an independent HMAC computation', () => {
    // RFC 6238/4231 style check vector for HMAC-SHA256 with an ASCII key.
    expect(hmacSha256Hex('key', 'The quick brown fox jumps over the lazy dog'))
      .toBe('f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8')
  })
})
