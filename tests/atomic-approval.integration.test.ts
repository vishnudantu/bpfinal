/**
 * Approval lifecycle against a real PostgreSQL: partial approval, competing approvals, final
 * allocation across categories, quota rollback and exactly-once release on cancellation.
 *
 * These tests run the REAL routes, the REAL tenant extension and the REAL database. Nothing in
 * the data path is mocked except who is signed in and notifications.
 *
 * Every fixture builds its own tenant, so each test's data is isolated from every other test's
 * and the requests are handled exactly as a tenant user's request is in production: inside that
 * tenant's scope. Assertions read the database directly, in the platform scope, so they observe
 * what was stored regardless of tenant.
 *
 * Opt-in: set ACA_APPROVAL_INTEGRATION=1. The database is taken from
 * ACA_APPROVAL_TEST_DATABASE_URL and MUST be a dedicated, disposable one: the suite refuses to
 * run against anything that does not look like a test database, and never creates or resets it.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ownedByTenant, runWithTenantScope, tenantScopeForSession } from '@/lib/tenant-context'

/** Who is signed in for the next request. Replaced by each fixture; no session until then. */
const signedIn: { current: Promise<SessionLike | null> } = { current: Promise.resolve(null) }
interface SessionLike { tenantId: string | null; roles: readonly string[] }

jest.mock('@/lib/auth-server', () => ({
  ...jest.requireActual('@/lib/auth-server'),
  // Faithful to the real ones: the handler runs in the tenant scope that belongs to the session
  // resolved for it, not merely with a session object handed to it. `signedIn` is read when a
  // request arrives, so the hoisted factory never touches an uninitialised binding.
  getSession: () => signedIn.current,
  withSessionScope: async (fn: (session: unknown) => Promise<unknown>) => {
    const session = await signedIn.current
    return runWithTenantScope(tenantScopeForSession(session as SessionLike), () => fn(session))
  },
  withSessionOr: async (fallback: unknown, fn: (session: unknown) => Promise<unknown>) => {
    const session = await signedIn.current
    return session ? runWithTenantScope(tenantScopeForSession(session as SessionLike), () => fn(session)) : fallback
  },
}))
jest.mock('@/lib/notifications', () => ({ sendNotification: jest.fn() }))

// Application imports come after the mocks: loading a route is what invokes the factories.
import { POST as approve } from '@/app/api/approvals/route'
import { POST as distribute } from '@/app/api/distribution/route'
import { POST as cancel } from '@/app/api/allocations/[id]/cancel/route'

const enabled = process.env.ACA_APPROVAL_INTEGRATION === '1'
const isolatedUrl = process.env.ACA_APPROVAL_TEST_DATABASE_URL
  ?? 'postgresql://aca_local@127.0.0.1:55479/aca_approval_test'
if (enabled && process.env.DATABASE_URL !== isolatedUrl) {
  throw new Error('Approval integration tests require the dedicated local test database: set DATABASE_URL to ACA_APPROVAL_TEST_DATABASE_URL')
}

const post = (path: string, body: object) => new NextRequest(`http://localhost${path}`, { method: 'POST', body: JSON.stringify(body) })

/**
 * Runs `work` as the platform does: without a tenant filter.
 *
 * `work` is awaited INSIDE the scope. A Prisma promise handed straight back out would only be
 * started once the scope had already ended, and would then be refused as unscoped.
 */
async function asPlatform<T>(work: () => Promise<T>): Promise<T> {
  return runWithTenantScope({ kind: 'platform' }, async () => work())
}

/**
 * Builds one tenant with a venue, a match, a category, a quota pool, a requester, stock and an
 * approval workflow, and signs in an approver of that tenant. All of it is created inside the
 * tenant's scope, so the tenant extension stamps and confines every row as it does in production.
 */
async function fixture(stock: number, quotaCap = stock) {
  const key = randomUUID()
  const tenant = await asPlatform(() => prisma.tenant.create({ data: { name: key, slug: `t${key.slice(0, 8)}`, domain: `t${key.slice(0, 8)}`, branding: {} } }))
  const tenantId = tenant.id
  const user = await asPlatform(() => prisma.user.create({ data: { email: `${key}@example.test`, passwordHash: 'fixture', fullName: 'Test approver', tenantId } }))
  const session = {
    userId: user.id, email: user.email, fullName: user.fullName, roles: [],
    permissions: ['approvals:decide', 'distribution:issue', 'allocations:confirm'],
    tenantId, tenantBranding: null,
  }
  // The session is module-wide and each fixture replaces it, so a test that builds two tenants
  // signs back in as the one it is acting for.
  const signIn = () => { signedIn.current = Promise.resolve(session) }
  signIn()

  // Every write below runs in the tenant's scope and the top-level create states its tenant,
  // exactly as the application's own writes do: the extension confines and stamps, the code says
  // whose it is. Nested children (items, steps, quota allocations) state no tenant: a nested
  // create derives it from its parent through the composite foreign key, and Prisma rejects a
  // nested child that is given one.
  // The work is awaited inside the scope (see asPlatform).
  const inTenant = <T>(write: () => Promise<T>) => runWithTenantScope({ kind: 'tenant', tenantId }, async () => write())
  const venue = await inTenant(() => prisma.venue.create({ data: ownedByTenant({ name: key, shortName: 'Test', city: 'Test', state: 'Test' }) }))
  const match = await inTenant(() => prisma.match.create({ data: ownedByTenant({ venueId: venue.id, title: key, format: 'T20', matchDate: new Date(), startTime: '10:00' }) }))
  const category = await inTenant(() => prisma.ticketCategory.create({ data: ownedByTenant({ matchId: match.id, name: 'pavilion', displayName: 'Pavilion' }) }))
  const quota = await inTenant(() => prisma.quotaPool.create({ data: ownedByTenant({
    matchId: match.id, name: 'stakeholder', displayName: 'Stakeholder', totalAllocation: quotaCap,
    quotaAllocations: { create: { ticketCategoryId: category.id, allocatedQuantity: quotaCap } },
  }) }))
  const org = await inTenant(() => prisma.organisation.create({ data: ownedByTenant({ name: key, category: 'TEST', quotaPoolId: quota.id }) }))
  const requester = await inTenant(() => prisma.requester.create({ data: ownedByTenant({ fullName: 'Test requester', mobileNumber: key, requesterCategory: 'TEST', organisationId: org.id }) }))
  const pool = await inTenant(() => prisma.inventoryPool.create({ data: ownedByTenant({
    matchId: match.id, ticketCategoryId: category.id, standName: 'East', totalQuantity: stock, availableQuantity: stock,
  }) }))
  const workflow = await inTenant(() => prisma.approvalWorkflow.create({ data: ownedByTenant({
    matchId: match.id, name: 'Test workflow', steps: { create: { stepOrder: 1, name: 'Final' } },
  }), include: { steps: true } }))
  async function request(quantity: number) {
    return inTenant(() => prisma.request.create({ data: ownedByTenant({
      requestNumber: randomUUID(), matchId: match.id, requesterId: requester.id, createdById: user.id, source: 'IN_PERSON',
      totalRequested: quantity, status: 'UNDER_REVIEW',
      items: { create: { ticketCategoryId: category.id, requestedQuantity: quantity } },
      approvalSteps: { create: {
        workflowId: workflow.id, stepDefinitionId: workflow.steps[0].id, stepOrder: 1, name: 'Final', status: 'IN_PROGRESS', assignedToId: user.id,
      } },
    }), include: { items: true, approvalSteps: true } }))
  }
  return { request, pool, quota, tenantId, inTenant, signIn }
}

type Fixture = Awaited<ReturnType<typeof fixture>>

async function decide(record: Awaited<ReturnType<Fixture['request']>>, approved = record.totalRequested) {
  return approve(post('/api/approvals', {
    stepId: record.approvalSteps[0].id, action: approved === record.totalRequested ? 'APPROVE' : 'PARTIAL',
    remarks: 'Test decision', items: [{ requestItemId: record.items[0].id, approvedQuantity: approved }],
  }))
}

(enabled ? describe : describe.skip)('approval lifecycle with isolated PostgreSQL', () => {
  afterAll(() => prisma.$disconnect())

  it('partially approves, consumes quota once, and issues from fully committed stock', async () => {
    const { pool, quota, request } = await fixture(5)
    const record = await request(7)
    expect((await decide(record, 5)).status).toBe(200)
    expect((await decide(record, 5)).status).toBe(409)
    expect(await asPlatform(() => prisma.request.findUnique({ where: { id: record.id } }))).toMatchObject({
      status: 'PARTIALLY_APPROVED', fulfilmentStatus: 'ALLOCATED', totalApproved: 5, totalAllocated: 5,
    })
    const allocation = await asPlatform(() => prisma.allocation.findFirstOrThrow({ where: { requestId: record.id }, include: { items: true } }))
    const issuance = { action: 'ISSUE', idempotencyKey: randomUUID(), items: [{
      allocationItemId: allocation.items[0].id, quantity: 2, recipientName: 'Collector',
    }] }
    const issue = await distribute(post('/api/distribution', issuance))
    expect(issue.status).toBe(201)
    const replay = await distribute(post('/api/distribution', issuance))
    expect(replay.status).toBe(201)
    expect((await replay.json()).issuances).toEqual((await issue.json()).issuances)
    const changed = { ...issuance, items: [{ ...issuance.items[0], quantity: 1 }] }
    expect((await distribute(post('/api/distribution', changed))).status).toBe(409)
    expect(await asPlatform(() => prisma.inventoryPool.findUnique({ where: { id: pool.id } }))).toMatchObject({ availableQuantity: 0, allocatedQuantity: 5, issuedQuantity: 2 })
    expect(await asPlatform(() => prisma.quotaPool.findUnique({ where: { id: quota.id } }))).toMatchObject({ consumedQuantity: 5 })
    expect(await asPlatform(() => prisma.request.findUnique({ where: { id: record.id } }))).toMatchObject({ fulfilmentStatus: 'PARTIALLY_ISSUED', totalIssued: 2 })
    expect((await cancel(post('/api/cancel', { reason: 'Attempt after issuance' }), { params: Promise.resolve({ id: allocation.id }) })).status).toBe(409)
  })

  it('commits only one of two competing approvals and leaves the losing request pending', async () => {
    const { pool, request } = await fixture(5, 10)
    const records = [await request(5), await request(5)]
    const results = await Promise.all(records.map((record) => decide(record)))
    expect(results.map((result) => result.status).sort()).toEqual([200, 409])
    const losing = records[results.findIndex((result) => result.status === 409)]
    expect(await asPlatform(() => prisma.approvalStep.findUnique({ where: { id: losing.approvalSteps[0].id } }))).toMatchObject({ status: 'IN_PROGRESS' })
    expect(await asPlatform(() => prisma.allocation.count({ where: { requestId: losing.id } }))).toBe(0)
    expect(await asPlatform(() => prisma.inventoryPool.findUnique({ where: { id: pool.id } }))).toMatchObject({ availableQuantity: 0, allocatedQuantity: 5 })
  })

  it('keeps intermediate approval stock-neutral and allocates multiple categories on the final step', async () => {
    const { pool, quota, request, inTenant } = await fixture(8, 12)
    const record = await request(5)
    const first = record.approvalSteps[0]
    const category = await inTenant(() => prisma.ticketCategory.create({ data: ownedByTenant({ matchId: pool.matchId, name: 'premium', displayName: 'Premium' }) }))
    const premium = await inTenant(() => prisma.inventoryPool.create({ data: ownedByTenant({
      matchId: pool.matchId, ticketCategoryId: category.id, standName: 'West', totalQuantity: 5, availableQuantity: 5,
    }) }))
    await inTenant(() => prisma.quotaAllocation.create({ data: ownedByTenant({ quotaPoolId: quota.id, ticketCategoryId: category.id, allocatedQuantity: 5 }) }))
    const extra = await inTenant(() => prisma.requestItem.create({ data: ownedByTenant({ requestId: record.id, ticketCategoryId: category.id, requestedQuantity: 3 }) }))
    await inTenant(() => prisma.request.update({ where: { id: record.id }, data: { totalRequested: 8 } }))
    const definition = await inTenant(() => prisma.approvalStepDefinition.create({ data: ownedByTenant({ workflowId: first.workflowId, stepOrder: 2, name: 'Sign-off' }) }))
    const final = await inTenant(() => prisma.approvalStep.create({ data: ownedByTenant({
      requestId: record.id, workflowId: first.workflowId, stepDefinitionId: definition.id,
      stepOrder: 2, name: 'Sign-off', status: 'PENDING', assignedToId: first.assignedToId,
    }) }))
    const submit = (stepId: string) => approve(post('/api/approvals', {
      stepId, action: 'APPROVE', remarks: 'Test multi-category workflow',
      items: [{ requestItemId: record.items[0].id, approvedQuantity: 5 }, { requestItemId: extra.id, approvedQuantity: 3 }],
    }))
    expect((await submit(final.id)).status).toBe(409)
    expect((await submit(first.id)).status).toBe(200)
    expect(await asPlatform(() => prisma.allocation.count({ where: { requestId: record.id } }))).toBe(0)
    expect(await asPlatform(() => prisma.inventoryPool.findUnique({ where: { id: pool.id } }))).toMatchObject({ availableQuantity: 8 })
    expect(await asPlatform(() => prisma.quotaPool.findUnique({ where: { id: quota.id } }))).toMatchObject({ consumedQuantity: 0 })
    expect((await submit(final.id)).status).toBe(200)
    expect(await asPlatform(() => prisma.inventoryPool.findUnique({ where: { id: premium.id } }))).toMatchObject({ availableQuantity: 2 })
    expect(await asPlatform(() => prisma.request.findUnique({ where: { id: record.id } }))).toMatchObject({ status: 'APPROVED', totalAllocated: 8 })
  })

  it('rolls back a quota shortage and releases stock and quota on cancellation exactly once', async () => {
    const { pool, quota, request } = await fixture(10, 4)
    const record = await request(5)
    const rejected = await decide(record)
    expect(rejected.status).toBe(409)
    expect((await rejected.json()).error).toMatch(/quota Stakeholder remaining: 4/i)
    expect(await asPlatform(() => prisma.approvalDecision.count({ where: { requestId: record.id } }))).toBe(0)
    expect(await asPlatform(() => prisma.request.findUnique({ where: { id: record.id } }))).toMatchObject({ version: 1, status: 'UNDER_REVIEW' })
    expect((await decide(record, 4)).status).toBe(200)
    const { id } = await asPlatform(() => prisma.allocation.findFirstOrThrow({ where: { requestId: record.id } }))
    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect((await cancel(post('/api/cancel', { reason: 'Cancelled by test' }), { params: Promise.resolve({ id }) })).status).toBe(200)
    }
    expect(await asPlatform(() => prisma.inventoryPool.findUnique({ where: { id: pool.id } }))).toMatchObject({ availableQuantity: 10, allocatedQuantity: 0 })
    expect(await asPlatform(() => prisma.quotaPool.findUnique({ where: { id: quota.id } }))).toMatchObject({ consumedQuantity: 0 })
    expect(await asPlatform(() => prisma.request.findUnique({ where: { id: record.id } }))).toMatchObject({ fulfilmentStatus: 'CANCELLED', totalAllocated: 0 })
  })

  it('keeps one tenant entirely out of another: the same approver steps cannot touch another tenant\'s request', async () => {
    // Two tenants with identical-looking data. Tenant A's approver acts; tenant B's data must not move.
    const a = await fixture(5)
    const b = await fixture(5)
    const recordA = await a.request(5)
    const recordB = await b.request(5)
    a.signIn()
    expect((await decide(recordA)).status).toBe(200)

    // B's request and stock are untouched by A's approval.
    expect(await asPlatform(() => prisma.request.findUnique({ where: { id: recordB.id } }))).toMatchObject({ status: 'UNDER_REVIEW', totalAllocated: 0 })
    expect(await asPlatform(() => prisma.inventoryPool.findUnique({ where: { id: b.pool.id } }))).toMatchObject({ availableQuantity: 5, allocatedQuantity: 0 })

    // A's approver names B's step id: refused, because the step is not in A's tenant.
    const forged = await approve(post('/api/approvals', {
      stepId: recordB.approvalSteps[0].id, action: 'APPROVE', remarks: 'Cross-tenant attempt',
      items: [{ requestItemId: recordB.items[0].id, approvedQuantity: 5 }],
    }))
    expect(forged.status).toBeGreaterThanOrEqual(400)
    expect(await asPlatform(() => prisma.request.findUnique({ where: { id: recordB.id } }))).toMatchObject({ status: 'UNDER_REVIEW', totalAllocated: 0 })
    expect(await asPlatform(() => prisma.approvalDecision.count({ where: { requestId: recordB.id } }))).toBe(0)
  })
})
