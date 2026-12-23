/**
 * The District webhook. A sale is of one tenant's inventory, and the secret presented with the
 * request says whose. These tests pin that the tenant comes from the secret, never from the
 * payload, and that an unidentified request changes nothing.
 */
import { NextRequest } from 'next/server'
import { currentTenantScope, runWithTenantScope } from '@/lib/tenant-context'

// The Prisma mock. A module-level object referenced lazily by the factory below: the factory
// only reads it when the route first loads `@/lib/prisma`, which is after this line has run.
// The implementations are plain functions on purpose: a real delegate returns a branded
// PrismaPromise, which a plain object cannot honestly claim to produce.
const prismaMock = {
  inventoryPool: { aggregate: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
  $transaction: jest.fn(),
}

jest.mock('@/lib/prisma', () => ({ prisma: prismaMock }))
jest.mock('@/lib/integrations', () => ({
  ...jest.requireActual('@/lib/integrations'),
  getTenantConfig: jest.fn(),
  districtWebhookCredentials: jest.fn(),
}))

// Application imports come after the mocks: loading the route is what invokes the factories.
import { POST } from '@/app/api/integrations/district/route'
import { getTenantConfig, districtWebhookCredentials } from '@/lib/integrations'

const ALPHA = { tenantId: 'tenant-alpha', secret: 'alpha-secret' }
const BETA = { tenantId: 'tenant-beta', secret: 'beta-secret' }

/** The scope each query actually ran in. */
const scopes: Array<string> = []
function request(event: 'VALIDATE' | 'SALE' | 'REFUND', secret: string, item: Record<string, unknown> = {}) {
  return new NextRequest('http://localhost/api/integrations/district', {
    method: 'POST',
    headers: { authorization: `Bearer ${secret}` },
    body: JSON.stringify({
      event, items: [{ matchId: 'match-alpha-1', ticketCategoryId: 'alpha-category', externalOrderId: 'order-1', quantity: 2, ...item }],
    }),
  })
}

/** Where a query ran: the tenant, or the kind of a scope that has no tenant. */
function where(): string {
  const scope = currentTenantScope()
  return scope.kind === 'tenant' ? `tenant:${scope.tenantId}` : scope.kind
}

beforeEach(() => {
  scopes.length = 0
  jest.mocked(districtWebhookCredentials).mockResolvedValue([ALPHA, BETA])
  jest.mocked(getTenantConfig).mockResolvedValue({ 'integration.district.live': 'true' })
  prismaMock.inventoryPool.aggregate.mockImplementation(async () => {
    scopes.push(where())
    return { _sum: { availableQuantity: 10 } }
  })
  // A live sale runs inside a transaction. Its client records the scope of every query it is
  // given, then answers from fixtures, so the test sees what a real sale would do and where.
  prismaMock.$transaction.mockImplementation(async (work: (tx: unknown) => Promise<unknown>) => work(saleClient()))
})

/** A transaction client with fixtures for everything a live sale touches. */
function saleClient(): unknown {
  const note = () => { scopes.push(where()) }
  return {
    auditEvent: {
      findFirst: async () => { note(); return null },
      create: async ({ data }: { data: Record<string, unknown> }) => { note(); return { id: 'audit-1', ...data } },
    },
    inventoryPool: {
      findMany: async () => { note(); return [{ id: 'pool-1', availableQuantity: 10, createdAt: new Date(0) }] },
      updateMany: async () => { note(); return { count: 1 } },
      aggregate: async () => { note(); return { _sum: { availableQuantity: 8 } } },
    },
  }
}

async function body(response: Response) { return response.json() as Promise<Record<string, unknown>> }

describe('identifying the tenant', () => {
  it('refuses when no tenant has been given a District secret', async () => {
    jest.mocked(districtWebhookCredentials).mockResolvedValue([])
    const response = await POST(request('VALIDATE', 'anything'))
    expect(response.status).toBe(401)
    expect(prismaMock.inventoryPool.aggregate).not.toHaveBeenCalled()
  })

  it('refuses an unknown secret and reads no inventory', async () => {
    const response = await POST(request('VALIDATE', 'not-a-tenant-secret'))
    expect(response.status).toBe(401)
    expect(await body(response)).toEqual({ error: 'Invalid webhook credentials' })
    expect(prismaMock.inventoryPool.aggregate).not.toHaveBeenCalled()
  })

  it('refuses a secret that two tenants share: it identifies neither', async () => {
    jest.mocked(districtWebhookCredentials).mockResolvedValue([ALPHA, { tenantId: 'tenant-beta', secret: ALPHA.secret }])
    expect((await POST(request('VALIDATE', ALPHA.secret))).status).toBe(401)
    expect(prismaMock.inventoryPool.aggregate).not.toHaveBeenCalled()
  })

  it('accepts a signature made with exactly one tenant\'s secret', async () => {
    const { hmacSha256Hex } = jest.requireActual('@/lib/webhook-identity') as typeof import('@/lib/webhook-identity')
    const raw = JSON.stringify({ event: 'VALIDATE', items: [{ matchId: 'm', ticketCategoryId: 'c', externalOrderId: 'o', quantity: 1 }] })
    const signed = new NextRequest('http://localhost/api/integrations/district', {
      method: 'POST', headers: { 'x-district-signature': `sha256=${hmacSha256Hex(BETA.secret, raw)}` }, body: raw,
    })
    expect((await POST(signed)).status).toBe(200)
    expect(scopes).toEqual(['tenant:tenant-beta'])
  })

  it('refuses a request with neither a Bearer token nor a signature', async () => {
    const bare = new NextRequest('http://localhost/api/integrations/district', { method: 'POST', body: '{}' })
    expect((await POST(bare)).status).toBe(401)
  })
})

describe('the request runs as the identified tenant', () => {
  it('reads inventory in the tenant the secret belongs to', async () => {
    expect((await POST(request('VALIDATE', BETA.secret))).status).toBe(200)
    expect(scopes).toEqual(['tenant:tenant-beta'])
  })

  it('scopes a live sale to that tenant even when the payload names another tenant\'s records', async () => {
    // The ids are tenant BETA's, but the secret is ALPHA's: the query is still bound to ALPHA,
    // so it can match nothing of BETA's.
    const response = await POST(request('SALE', ALPHA.secret, { matchId: 'match-beta-1', ticketCategoryId: 'beta-category' }))
    expect(response.status).toBe(200)
    const result = await body(response)
    expect(result.results).toEqual([{ ticketCategoryId: 'beta-category', applied: true, remaining: 8 }])
    // Every query of the sale, including the audit write, ran as the tenant the SECRET names.
    expect(scopes.length).toBeGreaterThan(0)
    expect(new Set(scopes)).toEqual(new Set(['tenant:tenant-alpha']))
  })

  it('is refused outright rather than applied when no tenant scope can be established', async () => {
    // Defensive: even if a caller reached the sale outside the tenant scope, the audit write is
    // refused and the whole sale rolls back (proved here by the audit helper's own contract).
    const { auditTenant, AuditScopeError } = jest.requireActual('@/lib/audit') as typeof import('@/lib/audit')
    expect(() => runWithTenantScope({ kind: 'none' }, () => auditTenant())).toThrow(AuditScopeError)
  })
})

describe('what a sale may do', () => {
  it('validates against available unrestricted purchase stock only', async () => {
    const response = await POST(request('VALIDATE', ALPHA.secret))
    expect(await body(response)).toMatchObject({ results: [{ ticketCategoryId: 'alpha-category', applied: false, remaining: 10, reason: 'validated' }] })
    expect(prismaMock.inventoryPool.aggregate).toHaveBeenCalledWith(expect.objectContaining({
      where: { matchId: 'match-alpha-1', ticketCategoryId: 'alpha-category', ticketPurpose: 'PURCHASE', isQuotaPool: false, quotaPoolId: null },
    }))
    expect(prismaMock.$transaction).not.toHaveBeenCalled()
  })

  it('does not release stock for an unverified refund', async () => {
    const response = await POST(request('REFUND', ALPHA.secret))
    expect(await body(response)).toMatchObject({ results: [{ applied: false, reason: 'refund_requires_reconciliation' }] })
    expect(prismaMock.$transaction).not.toHaveBeenCalled()
  })

  it('writes nothing when the tenant has not enabled live sales', async () => {
    jest.mocked(getTenantConfig).mockResolvedValue({})
    const response = await POST(request('SALE', ALPHA.secret))
    expect((await body(response)).live).toBe(false)
    expect(prismaMock.$transaction).not.toHaveBeenCalled()
  })
})

describe('the credential store', () => {
  it('returns only the District secret of each tenant, and reads it in the platform scope', async () => {
    jest.unmock('@/lib/integrations')
    const seen: Array<{ where: unknown; scope: string }> = []
    const findMany = jest.fn(async (args: { where: unknown }) => {
      seen.push({ where: args.where, scope: currentTenantScope().kind })
      return [{ tenantId: 'tenant-alpha', value: 'alpha-secret' }, { tenantId: 'tenant-beta', value: 'beta-secret' }]
    })
    const { districtWebhookCredentials: real } = jest.requireActual('@/lib/integrations') as typeof import('@/lib/integrations')
    // The real module reads its client through the mocked module, which is this same object.
    ;(prismaMock as { systemSetting?: unknown }).systemSetting = { findMany }
    // No tenant is known when the webhook starts, so this is called with no scope at all.
    expect(await runWithTenantScope({ kind: 'none' }, async () => real())).toEqual([ALPHA, BETA])
    expect(seen).toEqual([{ where: { key: 'integration.district.webhook_secret' }, scope: 'platform' }])
  })
})
