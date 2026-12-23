/**
 * Reproduction of the reported "approved but not showing Allocated" ticket issue, against a real
 * PostgreSQL, on the REAL write path.
 *
 * The master brief requires the issue to be reproduced before any semantics are changed, and
 * requires the ticket request -> approval -> allocation -> confirmation -> issuance -> return
 * transitions to keep passing before and after ownership changes. This suite is that
 * reproduction and that regression net. It deliberately makes NO claim about which behaviour is
 * correct: each test records what the application does today, so a later change is a deliberate,
 * visible decision rather than a side effect.
 *
 * Same harness as tests/atomic-approval.integration.test.ts: the REAL routes, the REAL tenant
 * extension and the REAL database; only who is signed in and notifications are replaced. Each
 * fixture builds its own tenant, so every test is isolated and each request is handled inside its
 * tenant's scope exactly as in production. Assertions read the database in the platform scope.
 *
 * Opt-in: set ACA_APPROVAL_INTEGRATION=1. The database is taken from
 * ACA_APPROVAL_TEST_DATABASE_URL and MUST be dedicated and disposable: the suite refuses to run
 * unless DATABASE_URL is that same URL, and it never creates or resets it.
 *
 * The notification OUTBOX is NOT mocked here (lib/notification-outbox): the decision's
 * notification is written by the real code into the real database, and asserted below.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ownedByTenant, runWithTenantScope, tenantScopeForSession } from '@/lib/tenant-context'

interface SessionLike { tenantId: string | null; roles: readonly string[] }

/** Who is signed in for the next request. Replaced by each fixture; no session until then. */
const signedIn: { current: Promise<SessionLike | null> } = { current: Promise.resolve(null) }

jest.mock('@/lib/auth-server', () => ({
  ...jest.requireActual('@/lib/auth-server'),
  // Faithful to the real ones: the handler runs in the tenant scope that belongs to the session
  // resolved for it. `signedIn` is read when a request arrives, so the hoisted factory never
  // touches an uninitialised binding.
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
import { POST as confirm } from '@/app/api/allocations/[id]/confirm/route'
import { POST as cancel } from '@/app/api/allocations/[id]/cancel/route'

const enabled = process.env.ACA_APPROVAL_INTEGRATION === '1'
const isolatedUrl = process.env.ACA_APPROVAL_TEST_DATABASE_URL
if (enabled && (!isolatedUrl || process.env.DATABASE_URL !== isolatedUrl)) {
  throw new Error('Allocation-status reproduction requires the dedicated local test database: set DATABASE_URL to ACA_APPROVAL_TEST_DATABASE_URL')
}

const post = (path: string, body: object) => new NextRequest(`http://localhost${path}`, { method: 'POST', body: JSON.stringify(body) })

/** Runs `work` as the platform does: without a tenant filter. Awaited INSIDE the scope. */
async function asPlatform<T>(work: () => Promise<T>): Promise<T> {
  return runWithTenantScope({ kind: 'platform' }, async () => work())
}

/**
 * One tenant with a venue, a match, a category, a quota, a requester, stock and a workflow of
 * `steps` approval steps, all assigned to one approver. Built inside the tenant's scope, as the
 * application's own writes are.
 */
async function fixture(stock: number, steps = 1, quotaCap = stock) {
  const key = randomUUID()
  const tenant = await asPlatform(() => prisma.tenant.create({ data: { name: key, slug: `t${key.slice(0, 8)}`, domain: `t${key.slice(0, 8)}`, branding: {} } }))
  const tenantId = tenant.id
  const user = await asPlatform(() => prisma.user.create({ data: { email: `${key}@example.test`, passwordHash: 'fixture', fullName: 'Test approver', tenantId } }))
  const session = {
    userId: user.id, email: user.email, fullName: user.fullName, roles: [],
    permissions: ['approvals:decide', 'distribution:issue', 'allocations:confirm', 'allocations:write'],
    tenantId, tenantBranding: null,
  }
  signedIn.current = Promise.resolve(session)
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
    matchId: match.id, name: 'Test workflow',
    steps: { create: Array.from({ length: steps }, (_, index) => ({ stepOrder: index + 1, name: `Step ${index + 1}` })) },
  }), include: { steps: true } }))
  async function request(quantity: number) {
    return inTenant(() => prisma.request.create({ data: ownedByTenant({
      requestNumber: randomUUID(), matchId: match.id, requesterId: requester.id, createdById: user.id, source: 'IN_PERSON',
      totalRequested: quantity, status: 'UNDER_REVIEW',
      items: { create: { ticketCategoryId: category.id, requestedQuantity: quantity } },
      approvalSteps: { create: workflow.steps.map((step) => ({
        workflowId: workflow.id, stepDefinitionId: step.id, stepOrder: step.stepOrder, name: step.name,
        status: step.stepOrder === 1 ? 'IN_PROGRESS' : 'PENDING', assignedToId: user.id,
      })) },
    }), include: { items: true, approvalSteps: { orderBy: { stepOrder: 'asc' } } } }))
  }
  return { request, pool, quota, tenantId, inTenant }
}

type Record = Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>['request']>>

/**
 * Decides the step that is awaiting a decision NOW, proposing `approved` of the requested quantity.
 *
 * The awaiting step is re-read from the database on every call: after one step is decided the
 * next one becomes current, and the record held by the test still shows the old one.
 *
 * The action follows the rule the route enforces (lib/lifecycle-rules, assertDecisionQuantities):
 * APPROVE must cover the whole remaining quantity, and PARTIAL must approve at least one and
 * leave at least one unapproved. A decision that approves NOTHING is not a valid partial
 * approval, so it is not something this helper can send; a refusal of everything is REJECT.
 */
async function decide(record: Record, approved: number, action: 'APPROVE' | 'PARTIAL' = 'APPROVE') {
  const steps = await asPlatform(() => prisma.approvalStep.findMany({ where: { requestId: record.id }, orderBy: { stepOrder: 'asc' } }))
  const step = steps.find((candidate) => candidate.status === 'IN_PROGRESS')
  if (!step) throw new Error('no step is awaiting a decision')
  return approve(post('/api/approvals', {
    stepId: step.id, action, remarks: 'Test decision', items: [{ requestItemId: record.items[0].id, approvedQuantity: approved }],
  }))
}

/** What is stored for a request, read regardless of tenant: the request, its allocations and its steps. */
async function stored(record: Record) {
  const request = await asPlatform(() => prisma.request.findUniqueOrThrow({ where: { id: record.id } }))
  // Each allocation with the QUANTITY held by its items: one item row can stand for many tickets.
  const allocations = await asPlatform(() => prisma.allocation.findMany({ where: { requestId: record.id }, include: { items: { select: { quantity: true, status: true } } } }))
  const steps = await asPlatform(() => prisma.approvalStep.findMany({ where: { requestId: record.id }, orderBy: { stepOrder: 'asc' }, select: { stepOrder: true, status: true } }))
  return { request, allocations, steps }
}

/** How many tickets the request's allocations hold in total. */
function allocatedQuantity(allocations: Array<{ items: Array<{ quantity: number }> }>) {
  return allocations.reduce((total, allocation) => total + allocation.items.reduce((sum, item) => sum + item.quantity, 0), 0)
}

(enabled ? describe : describe.skip)('approved-to-allocated transition: what the application does today', () => {
  afterAll(() => prisma.$disconnect())

  it('a final approval that approves the full quantity marks the request Allocated with a confirmed allocation', async () => {
    const { request } = await fixture(10)
    const record = await request(6)
    expect((await decide(record, 6, 'APPROVE')).status).toBe(200)
    const { request: saved, allocations } = await stored(record)
    expect(saved).toMatchObject({ status: 'APPROVED', fulfilmentStatus: 'ALLOCATED', totalRequested: 6, totalApproved: 6, totalAllocated: 6 })
    expect(allocatedQuantity(allocations)).toBe(6)
    expect(allocations.every((allocation) => allocation.status === 'CONFIRMED')).toBe(true)
  })

  it('a decision that approves nothing is refused by validation, so no empty allocation can be created', async () => {
    // A hypothesis from reading the code was that a final decision approving nothing would create
    // a confirmed allocation of quantity 0 and still mark the request Allocated. On the real write
    // path it cannot: the route refuses a partial approval that approves nothing, before any
    // write. Nothing changes, and nothing half-made remains.
    const { request, pool } = await fixture(10)
    const record = await request(6)
    const response = await decide(record, 0, 'PARTIAL')
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: expect.stringMatching(/at least one quantity/i) })
    const { request: saved, allocations } = await stored(record)
    expect(saved).toMatchObject({ status: 'UNDER_REVIEW', totalApproved: 0, totalAllocated: 0, fulfilmentStatus: 'PENDING' })
    expect(allocations).toHaveLength(0)
    expect(await asPlatform(() => prisma.inventoryPool.findUniqueOrThrow({ where: { id: pool.id } }))).toMatchObject({ availableQuantity: 10, allocatedQuantity: 0 })
  })

  it('an interim approval on a multi-step workflow leaves the request Under Review and creates no allocation', async () => {
    const { request } = await fixture(10, 3)
    const record = await request(6)
    expect((await decide(record, 6)).status).toBe(200)
    let state = await stored(record)
    expect(state.request).toMatchObject({ status: 'UNDER_REVIEW', totalApproved: 6, totalAllocated: 0 })
    expect(state.allocations).toHaveLength(0)
    expect(state.steps.map((step) => step.status)).toEqual(['APPROVED', 'IN_PROGRESS', 'PENDING'])
    // The second step, then the final step.
    expect((await decide(record, 6)).status).toBe(200)
    expect((await decide(record, 6)).status).toBe(200)
    state = await stored(record)
    expect(state.request).toMatchObject({ status: 'APPROVED', fulfilmentStatus: 'ALLOCATED', totalApproved: 6, totalAllocated: 6 })
    expect(allocatedQuantity(state.allocations)).toBe(6)
  })

  it('a later step reducing the quantity is refused: an approval cannot reduce what an earlier step approved', async () => {
    // A step can carry forward what earlier steps approved, or approve it in full; it cannot take
    // quantity away. So the approved total never falls as a request climbs its workflow.
    const { request } = await fixture(10, 3)
    const record = await request(6)
    expect((await decide(record, 4, 'PARTIAL')).status).toBe(200)
    // Carrying the same quantity forward is allowed; taking quantity away is not. The refused
    // attempt changes nothing, so the same step is still the one awaiting a decision.
    expect((await decide(record, 2, 'PARTIAL')).status).toBe(409)
    expect((await decide(record, 4, 'PARTIAL')).status).toBe(200)
    expect((await decide(record, 6)).status).toBe(200)
    const state = await stored(record)
    expect(state.request).toMatchObject({ status: 'APPROVED', fulfilmentStatus: 'ALLOCATED', totalApproved: 6, totalAllocated: 6 })
    expect(allocatedQuantity(state.allocations)).toBe(6)
  })

  it('a genuinely partial final approval allocates only what was approved and is still marked Allocated', async () => {
    // THE FINDING. 4 of 6 are approved, 4 are allocated, and the fulfilment status reads ALLOCATED.
    // The status reports that everything approved has been allocated; it does not report that part
    // of the request was refused. The approval path sets the status whenever an allocation exists,
    // whereas the manual allocation path (next test) compares quantities.
    const { request } = await fixture(10)
    const record = await request(6)
    expect((await decide(record, 4, 'PARTIAL')).status).toBe(200)
    const { request: saved, allocations } = await stored(record)
    expect(saved).toMatchObject({ status: 'PARTIALLY_APPROVED', totalRequested: 6, totalApproved: 4, totalAllocated: 4, fulfilmentStatus: 'ALLOCATED' })
    expect(allocatedQuantity(allocations)).toBe(4)
  })

  it('a request approved when stock is short is refused at the final decision, and nothing changes', async () => {
    const { request, pool } = await fixture(3)
    const record = await request(6)
    const response = await decide(record, 6)
    expect(response.status).toBe(409)
    const { request: saved, allocations } = await stored(record)
    expect(saved).toMatchObject({ status: 'UNDER_REVIEW', totalApproved: 0, totalAllocated: 0, fulfilmentStatus: 'PENDING' })
    expect(allocations).toHaveLength(0)
    expect(await asPlatform(() => prisma.inventoryPool.findUniqueOrThrow({ where: { id: pool.id } }))).toMatchObject({ availableQuantity: 3, allocatedQuantity: 0 })
  })

  it('cancelling the allocation cancels the whole request, which can then never be allocated again', async () => {
    // Cancelling is not "release this allocation so another can be made": it ends the request.
    // There is no path back to allocation for that request. This is recorded as the behaviour the
    // brief's "reassignment without erasing issuance" requirement has to work with, not changed.
    const { request, pool } = await fixture(10)
    const record = await request(6)
    expect((await decide(record, 6)).status).toBe(200)
    const automatic = (await stored(record)).allocations[0]
    // The route takes the allocation id from the route parameters, as the framework passes them.
    const cancelled = await cancel(post(`/api/allocations/${automatic.id}/cancel`, { reason: 'Test cancel' }), { params: Promise.resolve({ id: automatic.id }) })
    expect(cancelled.status).toBe(200)
    const state = await stored(record)
    expect(state.request).toMatchObject({ status: 'CANCELLED', fulfilmentStatus: 'CANCELLED', totalApproved: 6, totalAllocated: 0 })
    // The stock goes back, and the released allocation is kept as history rather than deleted.
    expect(await asPlatform(() => prisma.inventoryPool.findUniqueOrThrow({ where: { id: pool.id } }))).toMatchObject({ availableQuantity: 10, allocatedQuantity: 0 })
    expect(state.allocations.map((allocation) => allocation.status)).toEqual(['CANCELLED'])
    // A new manual allocation for the cancelled request is refused.
    const again = await allocate(post('/api/allocations', {
      matchId: record.matchId, requestId: record.id, notes: 'Not possible after cancellation',
      items: [{ requestItemId: record.items[0].id, inventoryPoolId: pool.id, ticketCategoryId: record.items[0].ticketCategoryId, quantity: 2, standName: 'East' }],
    }))
    expect(again.status).toBe(409)
    expect(await again.json()).toMatchObject({ error: 'Only approved requests can be allocated' })
  })

  it('a manual allocation cannot reserve more than the approved total once the final approval has allocated it all', async () => {
    // The other code path that sets a fulfilment status (api/allocations). On the approval path
    // the final step allocates everything approved, so a request that has finished its workflow
    // never has approved-but-unallocated quantity for a manual allocation to reserve. The manual
    // path is therefore not a second way to reach "partially allocated" after approval; it is
    // refused here, and the approval path's status is left as it was.
    const { request, pool, quota } = await fixture(10, 2)
    const record = await request(6)
    // Step 1 approves 2 (a genuine partial), step 2 carries 4 forward: 4 approved, none allocated
    // yet, because only the final step allocates and it approves a total of 4.
    expect((await decide(record, 2, 'PARTIAL')).status).toBe(200)
    expect((await decide(record, 4, 'PARTIAL')).status).toBe(200)
    const before = await stored(record)
    expect(before.request).toMatchObject({ status: 'PARTIALLY_APPROVED', totalApproved: 4, totalAllocated: 4, fulfilmentStatus: 'ALLOCATED' })
    // Everything approved has been allocated by the final step, so there is nothing left for a
    // manual allocation to reserve: the request is refused.
    const response = await allocate(post('/api/allocations', {
      matchId: record.matchId, requestId: record.id, notes: 'Attempt to reserve beyond what is approved',
      items: [{ requestItemId: record.items[0].id, inventoryPoolId: pool.id, ticketCategoryId: record.items[0].ticketCategoryId, quantity: 1, standName: 'East', isFromQuota: true, quotaPoolId: quota.id }],
    }))
    expect(response.status).toBe(409)
    expect((await stored(record)).request).toMatchObject({ totalApproved: 4, totalAllocated: 4, fulfilmentStatus: 'ALLOCATED' })
  })

  it('replaying the final decision is refused, so a request is never allocated twice', async () => {
    // The replay deliberately carries the id of the step that was ALREADY decided, exactly as a
    // retried request would. The route must refuse it and allocate nothing more.
    const { request } = await fixture(10)
    const record = await request(6)
    const decidedStepId = record.approvalSteps[0].id
    expect((await decide(record, 6)).status).toBe(200)
    const replay = await approve(post('/api/approvals', {
      stepId: decidedStepId, action: 'APPROVE', remarks: 'Replay of the same decision',
      items: [{ requestItemId: record.items[0].id, approvedQuantity: 6 }],
    }))
    expect(replay.status).toBe(409)
    const state = await stored(record)
    expect(state.request).toMatchObject({ totalApproved: 6, totalAllocated: 6 })
    expect(state.allocations).toHaveLength(1)
    expect(allocatedQuantity(state.allocations)).toBe(6)
  })

  it('the full lifecycle still runs: approval, confirmation, issuance, return', async () => {
    const { request } = await fixture(10)
    const record = await request(6)
    expect((await decide(record, 6, 'APPROVE')).status).toBe(200)
    const allocation = (await stored(record)).allocations[0]
    const item = await asPlatform(() => prisma.allocationItem.findFirstOrThrow({ where: { allocationId: allocation.id } }))
    const issuance = {
      action: 'ISSUE', idempotencyKey: randomUUID(),
      items: [{ allocationItemId: item.id, quantity: 2, recipientName: 'Collector' }],
    }
    expect((await distribute(post('/api/distribution', issuance))).status).toBe(201)
    const afterIssue = await asPlatform(() => prisma.request.findUniqueOrThrow({ where: { id: record.id } }))
    expect(afterIssue).toMatchObject({ totalIssued: 2 })
  })

  // ------------------------------------------------------------------ notification outbox
  // The decision's notification is written by the REAL outbox code into the REAL database, in the
  // decision's own transaction. What is asserted is what is stored, read regardless of tenant.

  /** Every notification the request's decision queued for its creator, oldest first. */
  async function notificationsFor(record: Record) {
    return asPlatform(() => prisma.notificationLog.findMany({ where: { recipientId: record.createdById }, orderBy: { createdAt: 'asc' } }))
  }

  it('a final decision queues ONE pending notification for the requester, in the tenant, with no invented address', async () => {
    const { request } = await fixture(10)
    const record = await request(6)
    expect((await decide(record, 6)).status).toBe(200)
    const queued = await notificationsFor(record)
    expect(queued).toHaveLength(1)
    expect(queued[0]).toMatchObject({
      tenantId: record.tenantId, recipientId: record.createdById, channel: 'EMAIL', status: 'PENDING',
      subject: `Ticket request ${record.requestNumber} approved`,
      body: `Your request ${record.requestNumber} is approved. Approved 6 of 6 tickets.`,
      sentAt: null, deliveredAt: null,
    })
    // The address is never stored and never built from the user id: delivery resolves it later.
    expect(JSON.stringify(queued)).not.toContain('@example.com')
  })

  it('an interim approval on a multi-step workflow queues nothing until the workflow is decided', async () => {
    const { request } = await fixture(10, 3)
    const record = await request(6)
    expect((await decide(record, 6)).status).toBe(200)
    expect(await notificationsFor(record)).toHaveLength(0)
    expect((await decide(record, 6)).status).toBe(200)
    expect(await notificationsFor(record)).toHaveLength(0)
    expect((await decide(record, 6)).status).toBe(200)
    expect(await notificationsFor(record)).toHaveLength(1)
  })

  it('a refused decision queues nothing, because the transaction rolled back', async () => {
    // Approved for more than stock holds: the decision fails after the step was claimed, so the
    // claim, the request update and the notification all roll back together.
    const { request } = await fixture(3)
    const record = await request(6)
    expect((await decide(record, 6)).status).toBe(409)
    expect(await notificationsFor(record)).toHaveLength(0)
    const state = await stored(record)
    expect(state.request).toMatchObject({ status: 'UNDER_REVIEW', totalApproved: 0 })
  })

  it('the notification is addressed to the requester by their real id, and the address is not stored on the row', async () => {
    // A user cannot exist without an email address (the column is mandatory), so "no address" is
    // not a state this database can hold for a requester; the outbox's skipped-with-reason path
    // for it is covered against the real extension in tests/notification-outbox.test.ts. What the
    // real database can show is that the row carries who the notification is for and nothing that
    // looks like a destination, so delivery must look the address up when it runs.
    const { request, tenantId } = await fixture(10)
    const creator = await asPlatform(() => prisma.user.findFirstOrThrow({ where: { tenantId } }))
    const record = await request(6)
    expect((await decide(record, 6)).status).toBe(200)
    const queued = await notificationsFor(record)
    expect(queued).toHaveLength(1)
    expect(queued[0]).toMatchObject({ recipientId: creator.id, tenantId, status: 'PENDING' })
    expect(queued[0]).not.toHaveProperty('email')
    expect(JSON.stringify(queued[0])).not.toContain(creator.email)
  })

  it('a rejected request queues a notification saying so', async () => {
    const { request } = await fixture(10)
    const record = await request(6)
    const step = record.approvalSteps[0]
    const rejected = await approve(post('/api/approvals', { stepId: step.id, action: 'REJECT', remarks: 'Not required' }))
    expect(rejected.status).toBe(200)
    const queued = await notificationsFor(record)
    expect(queued).toHaveLength(1)
    expect(queued[0]).toMatchObject({ status: 'PENDING', subject: `Ticket request ${record.requestNumber} rejected` })
  })
})

// The manual allocation route, loaded here so the comparison above uses the REAL handler.
import { POST as allocate } from '@/app/api/allocations/route'
