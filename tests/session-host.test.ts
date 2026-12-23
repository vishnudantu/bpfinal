/**
 * Whether a session may be used on a host. The rule is pure, so every combination of session
 * and host is decided without a database. The database-backed path (the session resolver) is
 * covered by the suites that run the real tenant extension.
 *
 * The two environments are configured separately, as the deployment does:
 *   production  behindplay.com            tenants at <tenant>.behindplay.com
 *   staging     staging.behindplay.com    tenants at <tenant>.staging.behindplay.com
 */
import { sessionAllowedOnHost } from '../src/lib/session-host'
import type { SessionIdentity, SessionHostConfig } from '../src/lib/session-host'
import { parseTrustedHosts, resolveTenantHost } from '../src/lib/tenant-host'

const PRODUCTION = { hosts: parseTrustedHosts('behindplay.com'), administrationHost: 'app.behindplay.com' }
const STAGING = { hosts: parseTrustedHosts('staging.behindplay.com'), administrationHost: 'staging.behindplay.com' }
const TRUST_NOTHING = { hosts: [], administrationHost: null }

const ALPHA = 'tenant-alpha', BETA = 'tenant-beta'
const alphaSession = { tenantId: ALPHA, roles: [] as string[] }
const betaSession = { tenantId: BETA, roles: [] as string[] }
const platformSession = { tenantId: null, roles: ['SUPER_ADMIN'] }

/** The tenants that exist in each environment, by the label of their host. */
const productionTenants: Record<string, string> = { alpha: ALPHA, beta: BETA }
const stagingTenants: Record<string, string> = { alpha: ALPHA, beta: BETA }

/** Decides as the resolver does: looks the host's tenant up, then applies the rule. */
function decide(session: SessionIdentity, host: string | null | undefined, config: SessionHostConfig, tenants: Record<string, string>) {
  const resolved = resolveTenantHost(host, config)
  const hostTenantId = resolved.kind === 'tenant' ? tenants[resolved.subdomain] ?? null : null
  return sessionAllowedOnHost(session, host, config, hostTenantId)
}

describe('a tenant session is valid only on its own tenant\'s host', () => {
  it('alpha session on Alpha succeeds', () => {
    expect(decide(alphaSession, 'alpha.behindplay.com', PRODUCTION, productionTenants)).toBe(true)
  })
  it('alpha session on Beta is rejected', () => {
    expect(decide(alphaSession, 'beta.behindplay.com', PRODUCTION, productionTenants)).toBe(false)
  })
  it('beta session on Alpha is rejected', () => {
    expect(decide(betaSession, 'alpha.behindplay.com', PRODUCTION, productionTenants)).toBe(false)
  })
  it('beta session on Beta succeeds', () => {
    expect(decide(betaSession, 'beta.behindplay.com', PRODUCTION, productionTenants)).toBe(true)
  })
  it('a tenant session on the platform host is rejected', () => {
    for (const host of ['behindplay.com', 'www.behindplay.com', 'app.behindplay.com', 'status.behindplay.com']) {
      expect(decide(alphaSession, host, PRODUCTION, productionTenants)).toBe(false)
    }
  })
  it('a session is rejected on the host of a tenant that is not its own, even with a similar name', () => {
    expect(decide(alphaSession, 'alpha-other.behindplay.com', PRODUCTION, { 'alpha-other': BETA })).toBe(false)
    expect(decide(alphaSession, 'alphax.behindplay.com', PRODUCTION, productionTenants)).toBe(false)
  })
})

describe('the platform administrator acts only on the administration host', () => {
  it('succeeds on the configured administration host', () => {
    expect(decide(platformSession, 'app.behindplay.com', PRODUCTION, productionTenants)).toBe(true)
    expect(decide(platformSession, 'staging.behindplay.com', STAGING, stagingTenants)).toBe(true)
  })
  it('is rejected on the marketing, www and status hosts: they serve pages, not administration', () => {
    for (const host of ['behindplay.com', 'www.behindplay.com', 'status.behindplay.com']) {
      expect(decide(platformSession, host, PRODUCTION, productionTenants)).toBe(false)
    }
  })
  it('is rejected on a tenant host', () => {
    expect(decide(platformSession, 'alpha.behindplay.com', PRODUCTION, productionTenants)).toBe(false)
    expect(decide(platformSession, 'beta.behindplay.com', PRODUCTION, productionTenants)).toBe(false)
  })
  it('has no session on any platform host when no administration host is configured', () => {
    const unconfigured = { hosts: PRODUCTION.hosts, administrationHost: null }
    for (const host of ['behindplay.com', 'www.behindplay.com', 'app.behindplay.com', 'status.behindplay.com']) {
      expect(decide(platformSession, host, unconfigured, productionTenants)).toBe(false)
    }
  })
  it('an administration host outside the trusted domains grants nothing', () => {
    expect(decide(platformSession, 'admin.evil.example', { hosts: PRODUCTION.hosts, administrationHost: 'admin.evil.example' }, productionTenants)).toBe(false)
  })
  it('a tenant session is never valid on a platform host, whatever roles it carries', () => {
    const tenantUserWithPlatformRole = { tenantId: ALPHA, roles: ['SUPER_ADMIN'] }
    expect(decide(tenantUserWithPlatformRole, 'behindplay.com', PRODUCTION, productionTenants)).toBe(false)
    expect(decide(tenantUserWithPlatformRole, 'alpha.behindplay.com', PRODUCTION, productionTenants)).toBe(true)
  })
  it('the host rule alone does not decide platform status: a tenantless user without the platform role is refused earlier', () => {
    // This rule sees only the tenant. A user with no tenant and no platform role never reaches
    // it: the scope derived from live database state is `none`, and no session is resolved.
    // That is covered by the suites that run the real resolver (tests/tenant-scope.test.ts).
    const nobody = { tenantId: null, roles: [] as string[] }
    expect(decide(nobody, 'app.behindplay.com', PRODUCTION, productionTenants)).toBe(true)
    expect(decide(nobody, 'alpha.behindplay.com', PRODUCTION, productionTenants)).toBe(false)
  })
})

describe('unknown, malformed and reserved hosts are rejected', () => {
  it('rejects an untrusted host', () => {
    expect(decide(alphaSession, 'alpha.evil.example', PRODUCTION, productionTenants)).toBe(false)
    expect(decide(platformSession, 'evil.behindplay.com.attacker.example', PRODUCTION, productionTenants)).toBe(false)
  })
  it('rejects a missing host', () => {
    expect(decide(alphaSession, null, PRODUCTION, productionTenants)).toBe(false)
    expect(decide(alphaSession, undefined, PRODUCTION, productionTenants)).toBe(false)
    expect(decide(alphaSession, '', PRODUCTION, productionTenants)).toBe(false)
  })
  it('rejects when nothing is trusted', () => {
    expect(decide(alphaSession, 'alpha.behindplay.com', TRUST_NOTHING, productionTenants)).toBe(false)
    expect(decide(platformSession, 'behindplay.com', TRUST_NOTHING, productionTenants)).toBe(false)
  })
  it('a reserved label is the platform, never a tenant: a tenant session is refused on it', () => {
    for (const label of ['www', 'app', 'api', 'staging', 'admin', 'mail', 'static', 'status']) {
      const host = `${label}.behindplay.com`
      expect(resolveTenantHost(host, PRODUCTION).kind).toBe('platform')
      expect(decide({ ...alphaSession, tenantId: 'tenant-' + label }, host, PRODUCTION, { [label]: 'tenant-' + label })).toBe(false)
      // A platform session is carried only by the one administration host, never by a reserved one.
      expect(decide(platformSession, host, PRODUCTION, productionTenants)).toBe(host === 'app.behindplay.com')
    }
  })
  it('rejects a host with more than one label beneath the platform domain', () => {
    expect(decide(alphaSession, 'a.b.behindplay.com', PRODUCTION, productionTenants)).toBe(false)
  })
  it('rejects a disabled or unknown tenant, because the host then resolves to no tenant', () => {
    expect(decide(alphaSession, 'gone.behindplay.com', PRODUCTION, { ...productionTenants, gone: ALPHA })).toBe(true) // control: it would match by id
    expect(decide(alphaSession, 'gone.behindplay.com', PRODUCTION, productionTenants)).toBe(false) // the tenant does not exist
    // A disabled tenant resolves to no tenant id, exactly like an unknown one.
    expect(sessionAllowedOnHost(alphaSession, 'alpha.behindplay.com', PRODUCTION, null)).toBe(false)
  })
})

describe('production and staging are separate', () => {
  it('a staging tenant session works on the staging host', () => {
    expect(decide(alphaSession, 'alpha.staging.behindplay.com', STAGING, stagingTenants)).toBe(true)
  })
  it('a staging tenant session is rejected on the production host and the other way round', () => {
    expect(decide(alphaSession, 'alpha.behindplay.com', STAGING, stagingTenants)).toBe(false)
    expect(decide(alphaSession, 'alpha.staging.behindplay.com', PRODUCTION, productionTenants)).toBe(false)
  })
  it('the staging platform host is the staging domain itself', () => {
    expect(decide(platformSession, 'staging.behindplay.com', STAGING, stagingTenants)).toBe(true)
    expect(decide(alphaSession, 'staging.behindplay.com', STAGING, stagingTenants)).toBe(false)
  })
  it('with both environments trusted, a staging tenant host belongs to the staging environment', () => {
    const both = { hosts: parseTrustedHosts('behindplay.com,staging.behindplay.com'), administrationHost: 'app.behindplay.com' }
    const resolved = resolveTenantHost('alpha.staging.behindplay.com', both)
    expect(resolved).toMatchObject({ kind: 'tenant', subdomain: 'alpha', platformDomain: 'staging.behindplay.com' })
    expect(decide(alphaSession, 'alpha.staging.behindplay.com', both, stagingTenants)).toBe(true)
    // And the production host still works for the same session in the same deployment.
    expect(decide(alphaSession, 'alpha.behindplay.com', both, productionTenants)).toBe(true)
  })
})

describe('the host decides nothing on its own', () => {
  it('a forwarded header is never consulted: the rule takes only the Host', () => {
    // sessionAllowedOnHost receives one host string. There is no forwarded header to influence it.
    expect(sessionAllowedOnHost.length).toBe(4)
    expect(decide(alphaSession, 'alpha.behindplay.com', PRODUCTION, productionTenants)).toBe(true)
  })
  it('a host naming the session\'s tenant is accepted, one naming another is not, regardless of case or port', () => {
    expect(decide(alphaSession, 'ALPHA.BehindPlay.com', PRODUCTION, productionTenants)).toBe(true)
    expect(decide(alphaSession, 'alpha.behindplay.com:443', PRODUCTION, productionTenants)).toBe(true)
    expect(decide(alphaSession, 'beta.behindplay.com:443', PRODUCTION, productionTenants)).toBe(false)
  })
})
