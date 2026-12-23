import { BRAND_DOMAIN, BRAND_NAME, BRAND_TAGLINE, MFA_ISSUER, mfaProvisioningUri } from '../src/lib/brand'

// The names the product must no longer show anywhere a user reads it.
const LEGACY_NAMES = ['MAIDAN', 'MAIDAN OS', 'ACA TicketOps', 'ACA Ticket Ops', 'CR Sports', 'TicketOps']

describe('brand', () => {
  it('is the one-word product name', () => {
    expect(BRAND_NAME).toBe('Behindplay')
    expect(BRAND_NAME).not.toMatch(/\s/)
  })

  it('carries no legacy product name in anything a user or a recipient reads', () => {
    for (const text of [BRAND_NAME, BRAND_TAGLINE, BRAND_DOMAIN, MFA_ISSUER, mfaProvisioningUri('SECRET', 'a@b.test')]) {
      for (const legacy of LEGACY_NAMES) {
        expect(text.toLowerCase()).not.toContain(legacy.toLowerCase())
      }
    }
  })

  it('uses the product domain', () => {
    expect(BRAND_DOMAIN).toBe('behindplay.com')
  })

  it('keeps the tagline tenant-neutral', () => {
    // Not one association's name, and not a standalone product subtitle.
    expect(BRAND_TAGLINE).toBe('Sports administration and operations')
    expect(BRAND_TAGLINE.toLowerCase()).not.toContain('ticketops')
  })

  describe('the authenticator provisioning URI', () => {
    const secret = 'JBSWY3DPEHPK3PXP'
    const account = 'secretary@example.test'
    const provisioningUri = mfaProvisioningUri(secret, account)
    const parsed = new URL(provisioningUri)

    /**
     * The account label as an authenticator reads it: the part of the path after "issuer:".
     * (`otpauth:` is not a hierarchical scheme, so the WHATWG parser leaves username empty and
     * keeps the whole "issuer:label" in the path.)
     */
    const labelOf = (uri: string) => {
      const path = new URL(uri).pathname
      return decodeURIComponent(path.slice(path.indexOf(':') + 1))
    }

    it('is a time-based otpauth URI', () => {
      expect(parsed.protocol).toBe('otpauth:')
      expect(parsed.host).toBe('totp')
    })

    it('carries the issuer the authenticator will label the account with', () => {
      expect(parsed.searchParams.get('issuer')).toBe('Behindplay')
      expect(labelOf(provisioningUri)).toBe(account)
      // The issuer prefixes the account, as authenticator apps expect.
      expect(provisioningUri).toMatch(/^otpauth:\/\/totp\/Behindplay:/)
    })

    it('carries the algorithm, length and step the service verifies with', () => {
      expect(parsed.searchParams.get('algorithm')).toBe('SHA1')
      expect(parsed.searchParams.get('digits')).toBe('6')
      expect(parsed.searchParams.get('period')).toBe('30')
    })

    it('returns the secret unchanged', () => {
      expect(parsed.searchParams.get('secret')).toBe(secret)
    })

    it('encodes an account label so it cannot break the URI', () => {
      const awkward = 'name?x=1&issuer=someone.else'
      const text = mfaProvisioningUri(secret, awkward)
      const uri = new URL(text)
      // The label's own "?" and "&" are encoded, so they cannot add or override a parameter.
      expect(uri.searchParams.get('issuer')).toBe('Behindplay')
      expect(uri.searchParams.getAll('issuer')).toEqual(['Behindplay'])
      expect(uri.searchParams.get('secret')).toBe(secret)
      expect(labelOf(text)).toBe(awkward)
    })
  })
})
