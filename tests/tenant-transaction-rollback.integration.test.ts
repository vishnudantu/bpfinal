/**
 * A transaction that fails must leave nothing behind, under the real tenant extension stack.
 *
 * Why this suite exists: when the isolation extension believed every statement inside an
 * interactive transaction was standalone, each one opened a transaction of its own on another
 * connection and committed at once. A request that failed "after" writing had in fact already
 * written, and its rollback did nothing. Nothing in a mocked suite can see that, so this runs
 * the real client stack (as lib/prisma.ts builds it) against a real database.
 *
 * Opt-in: set ACA_TX_INTEGRATION=1. ACA_TX_TEST_DATABASE_URL must be a dedicated, disposable
 * database; the suite never creates or resets it. Skipped otherwise.
 */
import { PrismaClient, type Prisma } from '@prisma/client'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import { tenantTransactionContextExtension } from '@/lib/tenant-rls-context'
import { runWithTenantScope } from '@/lib/tenant-context'

const enabled = process.env.ACA_TX_INTEGRATION === '1'
const url = process.env.ACA_TX_TEST_DATABASE_URL ?? 'postgresql://aca_local@127.0.0.1:55479/aca_tx_test'
if (enabled && process.env.DATABASE_URL !== url) {
  throw new Error('Transaction integration tests require the dedicated local test database: set DATABASE_URL to ACA_TX_TEST_DATABASE_URL')
}

/** Builds the client exactly as lib/prisma.ts does. */
function applicationClient(base: PrismaClient): PrismaClient {
  return base.$extends(tenantIsolationExtension(base)).$extends(tenantTransactionContextExtension()) as unknown as PrismaClient
}

const base = new PrismaClient({ datasources: { db: { url } } })
const prisma = applicationClient(base)

async function asPlatform<T>(work: () => Promise<T>): Promise<T> {
  return runWithTenantScope({ kind: 'platform' }, async () => work())
}
async function newTenant(): Promise<string> {
  const key = Math.random().toString(36).slice(2)
  const tenant = await asPlatform(() => prisma.tenant.create({ data: { name: key, slug: key, domain: key, branding: {} } }))
  return tenant.id
}

class DeliberateFailure extends Error {
  constructor() { super('deliberate failure inside the transaction') }
}

(enabled ? describe : describe.skip)('a failed transaction leaves nothing behind', () => {
  afterAll(() => prisma.$disconnect())

  it('rolls back a tenant-owned record that was created inside a transaction that then throws', async () => {
    const tenantId = await newTenant()
    let createdId: string | null = null
    let raised: unknown = null

    await runWithTenantScope({ kind: 'tenant', tenantId }, async () => {
      await prisma.$transaction(async (tx) => {
        const venue = await tx.venue.create({ data: { name: 'created-then-rolled-back', shortName: 'rb', city: 'c', state: 's', tenantId } })
        createdId = venue.id
        // The record is really there, on this transaction's own connection, before the failure.
        expect(await tx.venue.count({ where: { id: venue.id } })).toBe(1)
        throw new DeliberateFailure()
      }).catch((error: unknown) => { raised = error })
    })

    // The failure is the one that was arranged, and it is not swallowed.
    expect(raised).toBeInstanceOf(DeliberateFailure)
    expect(createdId).not.toBeNull()
    // Read without any tenant filter, as the platform does: the record must not exist at all.
    expect(await asPlatform(() => prisma.venue.count({ where: { id: createdId! } }))).toBe(0)
  })

  it('rolls back an update made inside a transaction that then throws', async () => {
    const tenantId = await newTenant()
    const venue = await runWithTenantScope({ kind: 'tenant', tenantId }, async () =>
      prisma.venue.create({ data: { name: 'kept', shortName: 'k', city: 'original', state: 's', tenantId } }))
    let raised: unknown = null

    await runWithTenantScope({ kind: 'tenant', tenantId }, async () => {
      await prisma.$transaction(async (tx) => {
        const result = await tx.venue.updateMany({ where: { id: venue.id }, data: { city: 'written-then-rolled-back' } })
        expect(result.count).toBe(1)
        throw new DeliberateFailure()
      }).catch((error: unknown) => { raised = error })
    })

    expect(raised).toBeInstanceOf(DeliberateFailure)
    expect(await asPlatform(async () => (await prisma.venue.findUniqueOrThrow({ where: { id: venue.id } })).city)).toBe('original')
  })

  it('keeps the writes of a transaction that succeeds', async () => {
    const tenantId = await newTenant()
    const created = await runWithTenantScope({ kind: 'tenant', tenantId }, async () => {
      const venue = await prisma.venue.create({ data: { name: 'committed', shortName: 'ok', city: 'c', state: 's', tenantId } })
      await prisma.$transaction(async (tx) => {
        await tx.venue.update({ where: { id: venue.id }, data: { city: 'committed-inside-transaction' } })
        await tx.venue.create({ data: { name: 'committed-too', shortName: 'ct', city: 'c2', state: 's', tenantId } })
      })
      return venue.id
    })
    expect(await asPlatform(async () => (await prisma.venue.findUniqueOrThrow({ where: { id: created } })).city)).toBe('committed-inside-transaction')
    expect(await asPlatform(() => prisma.venue.count({ where: { name: 'committed-too', tenantId } }))).toBe(1)
  })

  it('does not let a statement inside a transaction escape to another connection', async () => {
    const tenantId = await newTenant()
    const venue = await runWithTenantScope({ kind: 'tenant', tenantId }, async () =>
      prisma.venue.create({ data: { name: 'escape', shortName: 'e', city: 'before', state: 's', tenantId } }))
    let seenInside: string | null = null
    let raised: unknown = null

    await runWithTenantScope({ kind: 'tenant', tenantId }, async () => {
      await prisma.$transaction(async (tx) => {
        await tx.venue.updateMany({ where: { id: venue.id }, data: { city: 'inside' } })
        // Read-your-write: the update is visible to the SAME transaction...
        seenInside = (await tx.venue.findUniqueOrThrow({ where: { id: venue.id } })).city
        throw new DeliberateFailure()
      }).catch((error: unknown) => { raised = error })
    })

    expect(raised).toBeInstanceOf(DeliberateFailure)
    expect(seenInside).toBe('inside')
    expect(await asPlatform(async () => (await prisma.venue.findUniqueOrThrow({ where: { id: venue.id } })).city)).toBe('before')
  })
})

/**
 * BATCH (array) transactions, the other form routes use. They had no test of their own, and that
 * hid two defects in turn: the context statement was refused, so every list page failed; and the
 * first repair HUNG, because the statement was created on another client layer and the batch
 * waited forever for a transaction that never began. A hang looks like nothing at all to Jest,
 * so every test here settles or fails within a fixed time.
 */
const BATCH_LIMIT_MS = 20_000

/** Fails the test, instead of hanging, when a batch does not settle. */
async function settles<T>(work: () => Promise<T>): Promise<T> {
  return Promise.race([
    work(),
    new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error('The batch transaction did not settle: it hung')), BATCH_LIMIT_MS)),
  ])
}

/** A raw statement as the caller would write one: a Prisma promise, so it may sit in a batch. */
type Raw = { $executeRawUnsafe: (sql: string, ...values: unknown[]) => Prisma.PrismaPromise<number> }

(enabled ? describe : describe.skip)('a batch transaction runs in its own tenant context', () => {
  it('completes for a tenant and returns only the caller’s results', async () => {
    const tenantId = await newTenant()
    const batch = await runWithTenantScope({ kind: 'tenant', tenantId }, () =>
      settles(() => prisma.$transaction([prisma.venue.count(), prisma.venue.findMany({ select: { name: true } })])))
    expect(batch).toHaveLength(2)
    expect(batch[0]).toBe(0)
    expect(batch[1]).toEqual([])
  })

  it('completes as the platform, seeing every tenant', async () => {
    await newTenant()
    const [venues, tenants] = await asPlatform(() => settles(() => prisma.$transaction([prisma.venue.count(), prisma.tenant.count()])))
    expect(tenants).toBeGreaterThan(0)
    expect(venues).toBeGreaterThanOrEqual(0)
  })

  it('leaves nothing behind when a later element fails', async () => {
    const tenantId = await newTenant()
    // The second element reuses the primary key the first has just created in this transaction.
    const id = 'batch-' + Math.random().toString(36).slice(2)
    const row = { id, name: id, shortName: 'b', city: 'c', state: 's', tenantId }

    await expect(runWithTenantScope({ kind: 'tenant', tenantId }, () =>
      settles(() => prisma.$transaction([prisma.venue.create({ data: row }), prisma.venue.create({ data: row })])))).rejects.toThrow()
    expect(await asPlatform(() => prisma.venue.count({ where: { id } }))).toBe(0)
  })

  it('refuses a caller’s raw statement, even identical to the context statement and placed first', async () => {
    const tenantId = await newTenant()
    const raw = prisma as unknown as Raw
    const forged = "SELECT set_config('app.tenant_id', $1, true)"
    const attempt = () => settles(() => prisma.$transaction([raw.$executeRawUnsafe(forged, 'another-tenant'), prisma.venue.count()]))
    await expect(runWithTenantScope({ kind: 'tenant', tenantId }, attempt)).rejects.toThrow('Refused $executeRawUnsafe')
  })

  it('refuses a caller’s attempt to raise the platform flag', async () => {
    const tenantId = await newTenant()
    const raw = prisma as unknown as Raw
    const attempt = () => settles(() => prisma.$transaction([raw.$executeRawUnsafe("SELECT set_config('app.is_platform', 'true', true)"), prisma.venue.count()]))
    await expect(runWithTenantScope({ kind: 'tenant', tenantId }, attempt)).rejects.toThrow('Refused $executeRawUnsafe')
  })

  it('refuses a batch with no authenticated scope', async () => {
    await expect(settles(() => prisma.$transaction([prisma.venue.count()]))).rejects.toThrow('no authenticated tenant scope')
  })

  it('keeps working after a refused batch: no admission is left over', async () => {
    const tenantId = await newTenant()
    const raw = prisma as unknown as Raw
    await expect(runWithTenantScope({ kind: 'tenant', tenantId }, () =>
      settles(() => prisma.$transaction([prisma.venue.count(), raw.$executeRawUnsafe('SELECT 2')])))).rejects.toThrow('Refused $executeRawUnsafe')
    const after = await runWithTenantScope({ kind: 'tenant', tenantId }, () => settles(() => prisma.$transaction([prisma.venue.count(), prisma.venue.count()])))
    expect(after).toEqual([0, 0])
  })

  it('gives each of many concurrent batches its own scope', async () => {
    const a = await newTenant()
    const b = await newTenant()
    const marker = 'c-' + Math.random().toString(36).slice(2)
    const row = (suffix: string, tenantId: string) => ({ name: marker + suffix, shortName: suffix, city: 'c', state: 's', tenantId })
    for (const suffix of ['a1', 'a2', 'a3']) await runWithTenantScope({ kind: 'tenant', tenantId: a }, async () => prisma.venue.create({ data: row(suffix, a) }))
    await runWithTenantScope({ kind: 'tenant', tenantId: b }, async () => prisma.venue.create({ data: row('b1', b) }))

    const mine = { where: { name: { startsWith: marker } } }
    const one = (scope: 'platform' | 'a' | 'b') => runWithTenantScope(
      scope === 'platform' ? { kind: 'platform' } : { kind: 'tenant', tenantId: scope === 'a' ? a : b },
      async () => (await settles(() => prisma.$transaction([prisma.venue.count(mine)])))[0])
    const results = await Promise.all(Array.from({ length: 12 }, (_, index) => one(index % 3 === 0 ? 'platform' : index % 3 === 1 ? 'a' : 'b')))
    expect(results).toEqual(Array.from({ length: 12 }, (_, index) => (index % 3 === 0 ? 4 : index % 3 === 1 ? 3 : 1)))
  })
})
