import { normalizeHostname, parseTrustedHosts, resolveTenantHost } from '../src/lib/tenant-host'

// staging.behindplay.com is the platform; tenant-a.staging.behindplay.com is a tenant.
const config = { hosts: ['staging.behindplay.com', 'app.behindplay.com', 'behindplay.com'] }

describe('normalizeHostname', () => {
  it('lower-cases, strips a port and a trailing dot', () => {
    expect(normalizeHostname('Tenant-A.Staging.BehindPlay.com.:443')).toBe('tenant-a.staging.behindplay.com')
    expect(normalizeHostname('app.behindplay.com')).toBe('app.behindplay.com')
  })

  it.each([
    ['empty', ''],
    ['whitespace', '   '],
    ['null', null],
    ['undefined', undefined],
    ['contains a path', 'app.behindplay.com/evil'],
    ['contains an @ (userinfo)', 'victim.com@attacker.test'],
    ['contains a space', 'app .behindplay.com'],
    ['only dots', '...'],
  ])('rejects a malformed host: %s', (_case, value) => {
    expect(normalizeHostname(value as string | null | undefined)).toBeNull()
  })
})

describe('parseTrustedHosts', () => {
  it('splits on commas and whitespace and drops invalid entries', () => {
    expect(parseTrustedHosts(' Staging.BehindPlay.com , app.behindplay.com\tbehindplay.com')).toEqual([
      'staging.behindplay.com', 'app.behindplay.com', 'behindplay.com',
    ])
    // A malformed entry (path, or a port without a host) is dropped; valid ones survive.
    expect(parseTrustedHosts('good.test, bad/path, :443, other.test')).toEqual(['good.test', 'other.test'])
  })

  it('is empty when unset, so nothing is trusted by default', () => {
    expect(parseTrustedHosts(undefined)).toEqual([])
    expect(parseTrustedHosts('')).toEqual([])
  })
})

describe('resolveTenantHost', () => {
  it('treats an exact configured domain as the platform itself', () => {
    expect(resolveTenantHost('staging.behindplay.com', config)).toEqual({
      kind: 'platform', hostname: 'staging.behindplay.com', platformDomain: 'staging.behindplay.com',
    })
  })

  it('resolves a single label beneath a platform domain to that tenant', () => {
    expect(resolveTenantHost('tenant-a.staging.behindplay.com', config)).toEqual({
      kind: 'tenant', hostname: 'tenant-a.staging.behindplay.com', subdomain: 'tenant-a', platformDomain: 'staging.behindplay.com',
    })
    expect(resolveTenantHost('Tenant-B.Staging.BehindPlay.com:443', config)).toMatchObject({ kind: 'tenant', subdomain: 'tenant-b' })
  })

  it('rejects a host that is not a configured application domain', () => {
    expect(resolveTenantHost('attacker.test', config)).toEqual({ kind: 'rejected', reason: 'untrusted_host' })
    // A look-alike suffix must not match.
    expect(resolveTenantHost('tenant-a.staging.behindplay.com.evil.test', config)).toEqual({ kind: 'rejected', reason: 'untrusted_host' })
    expect(resolveTenantHost('evilbehindplay.com', config)).toEqual({ kind: 'rejected', reason: 'untrusted_host' })
  })

  it('rejects a missing host', () => {
    expect(resolveTenantHost(null, config)).toEqual({ kind: 'rejected', reason: 'missing_host' })
    expect(resolveTenantHost('', config)).toEqual({ kind: 'rejected', reason: 'missing_host' })
  })

  it('rejects labels that are not a valid tenant subdomain', () => {
    const invalid = [
      'a.b.staging.behindplay.com', // deeper than one label
      '-leading.staging.behindplay.com',
      'trailing-.staging.behindplay.com',
      'double--hyphen.staging.behindplay.com',
      'under_score.staging.behindplay.com',
      'xn--bcher65-j6a.staging.behindplay.com', // punycode (international look-alike) label
      `${'x'.repeat(64)}.staging.behindplay.com`,
    ]
    for (const host of invalid) {
      // Some are malformed as hostnames and are rejected before subdomain validation;
      // what matters is that none of them is ever resolved as a tenant.
      expect(resolveTenantHost(host, config)).toMatchObject({ kind: 'rejected' })
    }
  })

  it('accepts a well-formed label with inner single hyphens', () => {
    expect(resolveTenantHost('tenant-a.staging.behindplay.com', config)).toMatchObject({ kind: 'tenant', subdomain: 'tenant-a' })
    expect(resolveTenantHost(`${'x'.repeat(63)}.staging.behindplay.com`, config)).toMatchObject({ kind: 'tenant' })
  })

  it('never resolves a reserved platform label as a tenant: it is served by the platform itself', () => {
    // A reserved label names infrastructure, so it can never select a tenant. It resolves to
    // the platform, where only the platform administrator has a session (lib/session-host).
    for (const reserved of ['www', 'app', 'api', 'staging', 'admin', 'mail', 'static', 'status']) {
      const resolved = resolveTenantHost(`${reserved}.staging.behindplay.com`, config)
      expect(resolved.kind).not.toBe('tenant')
      expect(resolved).toEqual({ kind: 'platform', hostname: `${reserved}.staging.behindplay.com`, platformDomain: 'staging.behindplay.com' })
    }
  })

  it('still rejects a malformed label beneath a platform domain', () => {
    expect(resolveTenantHost('a--b.staging.behindplay.com', config)).toEqual({ kind: 'rejected', reason: 'invalid_subdomain' })
    expect(resolveTenantHost('a.b.staging.behindplay.com', config)).toEqual({ kind: 'rejected', reason: 'invalid_subdomain' })
  })

  it('trusts nothing when no hosts are configured', () => {
    expect(resolveTenantHost('tenant-a.staging.behindplay.com', { hosts: [] })).toEqual({ kind: 'rejected', reason: 'untrusted_host' })
  })

  it('prefers the longest matching platform domain', () => {
    const nested = { hosts: ['a.behindplay.com', 'behindplay.com'] }
    expect(resolveTenantHost('tenant.a.behindplay.com', nested)).toMatchObject({ kind: 'tenant', subdomain: 'tenant', platformDomain: 'a.behindplay.com' })
  })
})
