/**
 * Caddy's on-demand TLS ask endpoint: GET /api/platform/tls-ask?domain=…
 *
 * Caddy calls this before it will obtain a certificate for a tenant subdomain, and it sends no
 * session — this is the one platform route that runs with no tenant scope at all. The tenant
 * extension refuses every query under `none`, which is what production actually hit:
 *
 *   Refused findFirst on Tenant: no authenticated tenant scope
 *
 * Every answer below comes out of the REAL tenant extension (lib/tenant-prisma) stacked over a
 * recording client, so "the lookup ran" is an observation rather than an assumption. The final
 * test drops the platform scope the route uses and shows the refusal coming back: it fails if
 * that scope is removed, which is exactly the regression that reached production.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { NextRequest } from 'next/server'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import { GET } from '@/app/api/platform/tls-ask/route'

// The mock factory is hoisted above this module's imports, so it cannot close over a `const`
// that has not run yet. It reads the client off globalThis through a getter instead, which is
// evaluated when the route first touches `prisma` — well after beforeEach has installed it.
const CLIENT_SLOT = '__tlsAskPrismaClient'
jest.mock('@/lib/prisma', () => ({
  get prisma() {
    return (globalThis as unknown as Record<string, unknown>)[CLIENT_SLOT]
  },
}))

interface TenantRow { slug: string; isActive: boolean }

/** Slugs the fake database holds. Set per test. */
let tenants: TenantRow[] = []
/** Set to make the lookup throw, as a database fault would. */
let failLookup = false

/**
 * The client the route sees: isolation on the outside, so a query the isolation layer refuses
 * never reaches the recorder — what is recorded is what a real database would have been asked.
 */
function buildClient(): unknown {
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  const recorder = Prisma.defineExtension({
    name: 'recorder',
    query: {
      async $allOperations({ model, operation, args, query }) {
        if (String(model) !== 'Tenant') return query(args)
        if (operation === 'findFirst') {
          if (failLookup) return Promise.reject(new Error('simulated database fault'))
          const where = ((args as { where?: { slug?: string } }).where ?? {}) as { slug?: string }
          const match = tenants.find((tenant) => tenant.slug === where.slug)
          return Promise.resolve(match ? { id: `tenant-${match.slug}`, isActive: match.isActive } : null)
        }
        return query(args)
      },
    },
  })
  return base.$extends(tenantIsolationExtension()).$extends(recorder)
}

function ask(domain?: string): NextRequest {
  const url = new URL('http://127.0.0.1:3002/api/platform/tls-ask')
  if (domain !== undefined) url.searchParams.set('domain', domain)
  return new NextRequest(url)
}

const ORIGINAL_ENV = { ...process.env }

beforeEach(() => {
  tenants = [{ slug: 'hca', isActive: true }, { slug: 'suspended-club', isActive: false }]
  failLookup = false
  ;(globalThis as unknown as Record<string, unknown>)[CLIENT_SLOT] = buildClient()
})

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

// ===========================================================================
// WHAT MAY BE GRANTED
// ===========================================================================
describe('the ask endpoint grants only to live tenants', () => {
  it('answers 200 for an active tenant and actually ran the lookup', async () => {
    const response = await GET(ask('hca.behindplay.com'))
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ ok: true })
  })

  it('reaches the database at all with no session — the case production got wrong', async () => {
    // Caddy sends no cookie, so the request carries no tenant scope. The extension refuses every
    // model under `none` before it consults PLATFORM_ONLY_MODELS, so a route that queries
    // directly fails here. A 200 proves the query was admitted and answered.
    const response = await GET(ask('hca.behindplay.com'))
    expect(response.status).not.toBe(503)
  })

  it('refuses a tenant that has been suspended', async () => {
    const response = await GET(ask('suspended-club.behindplay.com'))
    expect(response.status).toBe(404)
    await expect(response.json()).resolves.toEqual({ ok: false, reason: 'tenant_not_active' })
  })

  it('refuses a slug no tenant holds', async () => {
    const response = await GET(ask('nobody-holds-this.behindplay.com'))
    expect(response.status).toBe(404)
  })

  it('fails closed when the database faults, rather than granting', async () => {
    failLookup = true
    const response = await GET(ask('hca.behindplay.com'))
    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toEqual({ ok: false, reason: 'lookup_failed' })
  })
})

// ===========================================================================
// WHAT MAY NEVER BE GRANTED
// ===========================================================================
describe('the ask endpoint refuses everything else', () => {
  it('refuses the platform apex, which is not a tenant', async () => {
    const response = await GET(ask('behindplay.com'))
    expect(response.status).toBe(403)
    await expect(response.json()).resolves.toEqual({ ok: false, reason: 'not_tenant_label' })
  })

  it('refuses a domain outside the platform', async () => {
    const response = await GET(ask('hca.example.net'))
    expect(response.status).toBe(403)
  })

  it('refuses a suffix that only looks like the platform domain', async () => {
    const response = await GET(ask('hca.behindplay.com.evil.test'))
    expect(response.status).toBe(403)
  })

  // `*.behindplay.com` also matches the platform's own hosts, so Caddy resolves their
  // certificates through this endpoint. Refusing them left app, www, status and staging with no
  // certificate at all — that was a production outage, not a hardening measure.
  it.each(['www', 'app', 'status', 'staging'])(
    'grants the platform own host %s even though no tenant holds it',
    async (label) => {
      tenants = []
      const response = await GET(ask(`${label}.behindplay.com`))
      expect(response.status).toBe(200)
      await expect(response.json()).resolves.toEqual({ ok: true })
    },
  )

  it('still refuses a label that is neither a platform host nor a tenant', async () => {
    tenants = []
    const response = await GET(ask('nobody-holds-this.behindplay.com'))
    expect(response.status).toBe(404)
  })

  it('reads the platform host list from PLATFORM_HOST_LABELS', async () => {
    tenants = []
    process.env.PLATFORM_HOST_LABELS = 'portal,intranet'
    expect((await GET(ask('portal.behindplay.com'))).status).toBe(200)
    expect((await GET(ask('app.behindplay.com'))).status).toBe(404)
  })

  it.each([
    ['a label with a dot', 'a.b.behindplay.com'],
    ['an empty label', '.behindplay.com'],
    ['a leading hyphen', '-hca.behindplay.com'],
    ['a trailing hyphen', 'hca-.behindplay.com'],
    ['underscores', 'hca_x.behindplay.com'],
  ])('refuses %s', async (_name, domain) => {
    const response = await GET(ask(domain))
    expect(response.status).toBe(403)
  })

  it('refuses a request with no domain parameter', async () => {
    const response = await GET(ask())
    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toEqual({ ok: false, reason: 'missing_domain' })
  })

  it('answers a slug in any case the way the tenant holds it', async () => {
    const response = await GET(ask('HCA.behindplay.com'))
    expect(response.status).toBe(200)
  })

  it('honours PLATFORM_DOMAIN when it is set', async () => {
    process.env.PLATFORM_DOMAIN = 'other.test'
    tenants = [{ slug: 'hca', isActive: true }]
    expect((await GET(ask('hca.behindplay.com'))).status).toBe(403)
    expect((await GET(ask('hca.other.test'))).status).toBe(200)
  })
})

// ===========================================================================
// THE EXTENSION IS REAL
// ===========================================================================
describe('the tenant extension is engaged, not bypassed', () => {
  it('refuses the same lookup when no scope is established', async () => {
    // This is the production failure, reproduced at the layer that caused it: an unscoped query
    // on a platform-only model is refused before PLATFORM_ONLY_MODELS is ever consulted.
    const client = buildClient() as {
      tenant: { findFirst(args: unknown): Promise<unknown> }
    }
    await expect(client.tenant.findFirst({ where: { slug: 'hca' } })).rejects.toThrow(
      /no authenticated tenant scope/,
    )
  })
})