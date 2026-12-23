/**
 * Row-level security against a real PostgreSQL, with the REAL tenant extension in the client
 * stack and the application connected as a RESTRICTED role (NOBYPASSRLS, owner of nothing).
 *
 * These tests run the real Prisma client with `base.$extends(tenantIsolationExtension(base))
 * .$extends(tenantTransactionContextExtension())`, exactly as lib/prisma stacks it, so the
 * where-rewriting AND the transaction-local database context are both exercised. Nothing in
 * the data path is mocked.
 *
 * Fixtures are created through the ADMIN connection as the table owner (which is also subject
 * to FORCE ROW LEVEL SECURITY, hence through a platform-context transaction of its own), and
 * assertions that must observe "what is stored regardless of tenant" read through that admin
 * connection with the platform flag set explicitly.
 *
 * Opt-in: set ACA_RLS_INTEGRATION=1, ACA_RLS_ADMIN_URL (owner/migration role) and
 * ACA_RLS_APP_URL (the restricted role created by scripts/create-app-role.sql). The suite
 * refuses to run when either is missing, and never creates or resets a database.
 */
import { PrismaClient } from '@prisma/client'
import { randomUUID } from 'node:crypto'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import { tenantTransactionContextExtension, readTenantContext } from '@/lib/tenant-rls-context'
import { ownedByTenant, runWithTenantScope } from '@/lib/tenant-context'
import type { Prisma } from '@prisma/client'

/** A venue payload shaped as the venues route builds it; `ownedByTenant` stamps the tenant. */
function venueData(): ReturnType<typeof ownedByTenant<{ name: string; shortName: string; city: string; state: string }>> {
  return ownedByTenant({ name: `V ${randomUUID().slice(0, 8)}`, shortName: 'V', city: 'C', state: 'S' })
}

const enabled = process.env.ACA_RLS_INTEGRATION === '1'
const adminUrl = process.env.ACA_RLS_ADMIN_URL
const appUrl = process.env.ACA_RLS_APP_URL
if (enabled && (!adminUrl || !appUrl)) {
  throw new Error('RLS integration tests require ACA_RLS_ADMIN_URL and ACA_RLS_APP_URL')
}

/** SQLSTATE for "insufficient_privilege": what WITH CHECK violations surface as. */
const INSUFFICIENT_PRIVILEGE = '42501'

/** The owner connection: creates tenants and verifies what is stored regardless of tenant. */
const adminBase = new PrismaClient({ datasourceUrl: adminUrl ?? 'postgresql://none@127.0.0.1:1/none' })
/** The application connection: the restricted role, with the real extension stack. */
const appBase = new PrismaClient({ datasourceUrl: appUrl ?? 'postgresql://none@127.0.0.1:1/none' })
const app = appBase.$extends(tenantIsolationExtension(appBase)).$extends(tenantTransactionContextExtension())
/**
 * The same restricted connection with ONLY the transaction-context extension: raw SQL with
 * the tenant context set exactly as the application sets it, but no where-rewriting and no
 * refusal. This is the path the query extension cannot see (a raw statement, a nested write,
 * a code path that forgot the extension), and it is precisely what row-level security exists
 * to confine. The extension stack above refuses raw SQL to a tenant session outright, so the
 * database layer can only be proven from here.
 */
const raw = appBase.$extends(tenantTransactionContextExtension())

type TenantFixture = { readonly tenantId: string; readonly venueId: string }

/** A client with the same extension stack, used only to create fixtures in the platform scope. */
function platformClient(base: PrismaClient) {
  return base.$extends(tenantIsolationExtension(base)).$extends(tenantTransactionContextExtension())
}
const admin = platformClient(adminBase)

/**
 * Runs `work` as the platform administrator: every table, every tenant.
 *
 * `work` is awaited INSIDE the scope. A Prisma promise handed straight back out would only
 * start once the scope had ended, and would then be refused as unscoped.
 */
function asPlatform<T>(work: () => Promise<T>): Promise<T> {
  return runWithTenantScope({ kind: 'platform' }, async () => work())
}

/** Runs `work` inside the tenant scope `tenantId`, awaited inside the scope (see asPlatform). */
function asTenant<T>(tenantId: string, work: () => Promise<T>): Promise<T> {
  return runWithTenantScope({ kind: 'tenant', tenantId }, async () => work())
}

/** One tenant with one venue, created through the admin connection in the platform scope. */
async function createTenant(): Promise<TenantFixture> {
  const key = randomUUID()
  const tenantId = `t-${key.slice(0, 8)}`
  return asPlatform(async () => {
    await admin.tenant.create({ data: { id: tenantId, name: `Tenant ${key}`, slug: tenantId, domain: tenantId, branding: {} } })
    const venue = await admin.venue.create({
      data: { id: `v-${key.slice(0, 8)}`, name: `Venue ${key}`, shortName: 'V', city: 'C', state: 'S', tenantId },
    })
    return { tenantId, venueId: venue.id }
  })
}

/** What the database stores for a venue, read regardless of tenant (platform context, admin role). */
async function storedVenue(venueId: string): Promise<{ exists: boolean; city: string | null }> {
  return asPlatform(async () => {
    const venue = await admin.venue.findUnique({ where: { id: venueId } })
    return { exists: venue !== null, city: venue?.city ?? null }
  })
}

/** Prisma wraps the database error; the SQLSTATE is on `meta` or is the cause's `code`. */
function sqlStateOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  const candidate = error as { code?: unknown; meta?: { code?: unknown }; cause?: { code?: unknown } }
  for (const value of [candidate.code, candidate.meta?.code, candidate.cause?.code]) {
    if (typeof value === 'string' && /^\d{5}$/.test(value)) return value
  }
  return undefined
}

/** Removes the fixtures of a test. Children first (RESTRICT), then the tenant. */
async function removeTenant(tenantId: string): Promise<void> {
  await asPlatform(async () => {
    await admin.match.deleteMany({ where: { tenantId } })
    await admin.venue.deleteMany({ where: { tenantId } })
    await admin.tenant.deleteMany({ where: { id: tenantId } })
  })
}

afterAll(async () => {
  if (!enabled) return
  await adminBase.$disconnect()
  await appBase.$disconnect()
})

// Bound first: a `(` directly after the call above would be parsed as a call on its result.
const rlsSuite = enabled ? describe : describe.skip

rlsSuite('row-level security with the restricted role', () => {
  let a: TenantFixture
  let b: TenantFixture

  beforeEach(async () => {
    a = await createTenant()
    b = await createTenant()
  })

  afterEach(async () => {
    await removeTenant(a.tenantId)
    await removeTenant(b.tenantId)
  })

  test('1. a tenant reads its own rows and nothing of another tenant', async () => {
    const visible = await asTenant(a.tenantId, async () => {
      const all = await app.venue.findMany()
      const other = await app.venue.findUnique({ where: { id: b.venueId } })
      return { all: all.map((v) => v.id), other }
    })
    expect(visible.all).toEqual([a.venueId])
    expect(visible.other).toBeNull()
  })

  test('2. a cross-tenant insert is refused by the database (42501) and nothing is stored', async () => {
    // The query extension refuses raw SQL to a tenant session outright (asserted below), so
    // the database layer is proven from the context-only client: tenant A's context is set
    // exactly as the application sets it, and a raw insert then names tenant B directly.
    const viaExtension = asTenant(a.tenantId, () =>
      app.$transaction((tx) => tx.$executeRawUnsafe(`SELECT 1`)),
    )
    await expect(viaExtension).rejects.toMatchObject({ code: 'P2010', message: expect.stringContaining('not reachable from a tenant session') })

    const intruderId = `x-${randomUUID().slice(0, 8)}`
    const attempt = asTenant(a.tenantId, () =>
      raw.$transaction((tx) =>
        tx.$executeRawUnsafe(
          `INSERT INTO "Venue" (id, name, "shortName", city, state, "tenantId", "updatedAt") VALUES ($1, 'intruder', 'x', 'c', 's', $2, now())`,
          intruderId, b.tenantId,
        ),
      ),
    )
    // Prisma wraps a raw failure as P2010 "raw query failed"; the database's SQLSTATE is on meta.
    const state = await attempt.then(() => undefined, sqlStateOf)
    expect(state).toBe(INSUFFICIENT_PRIVILEGE)
    expect((await storedVenue(intruderId)).exists).toBe(false)
    // And through the extension's own path: a create stamped for tenant A lands in A.
    const written = await asTenant(a.tenantId, () => app.venue.create({ data: venueData() }))
    expect(written.tenantId).toBe(a.tenantId)
    expect((await storedVenue(written.id)).exists).toBe(true)
  })

  test('3. a cross-tenant update affects 0 rows', async () => {
    // $executeRawUnsafe returns the number of rows affected: the database itself reports 0.
    const affected = await asTenant(a.tenantId, () =>
      raw.$transaction((tx) => tx.$executeRawUnsafe(`UPDATE "Venue" SET city = 'hacked' WHERE id = $1`, b.venueId)),
    )
    expect(affected).toBe(0)
    expect((await storedVenue(b.venueId)).city).toBe('C')
  })

  test('4. a cross-tenant delete affects 0 rows', async () => {
    const affected = await asTenant(a.tenantId, () =>
      raw.$transaction((tx) => tx.$executeRawUnsafe(`DELETE FROM "Venue" WHERE id = $1`, b.venueId)),
    )
    expect(affected).toBe(0)
    expect((await storedVenue(b.venueId)).exists).toBe(true)
  })

  test('5. a nested create stays in the tenant; one pointing at another tenant is refused', async () => {
    // Nested under a venue of tenant A: the child row inherits A through the relation and the
    // composite FK (tenantId, venueId) ties it there. RLS keeps it in A even though the
    // extension never sees the nested write.
    const created = await asTenant(a.tenantId, () =>
      app.venue.create({
        data: {
          ...venueData(),
          matches: { create: [{ title: 'nested', format: 'T20', matchDate: new Date(), startTime: '10:00' }] },
        },
        include: { matches: true },
      }),
    )
    expect(created.matches).toHaveLength(1)
    const stored = await asPlatform(() => admin.match.count({ where: { id: created.matches[0].id, tenantId: a.tenantId } }))
    expect(stored).toBe(1)

    // A nested match under A's venue that tries to connect itself to tenant B. The nested
    // row's tenant is decided by its parent relation, so it can only be stored as A's; verified
    // by reading the stored row, never by trusting what the client was asked for.
    const askedForB = await asTenant(a.tenantId, () =>
      app.venue.create({
        data: {
          ...venueData(),
          matches: { create: [{ title: 'asked-for-b', format: 'T20', matchDate: new Date(), startTime: '10:00', tenant: { connect: { id: b.tenantId } } }] },
        },
      }),
    )
    const storedChild = await asPlatform(() => admin.match.findFirst({ where: { venueId: askedForB.id } }))
    expect(storedChild?.tenantId).toBe(a.tenantId)
    // And with no extension involved at all, the database refuses a child row for tenant A
    // that points at tenant B's venue: the composite foreign key (tenantId, venueId).
    const rawAttempt = asTenant(a.tenantId, () =>
      raw.$transaction((tx) =>
        tx.$executeRawUnsafe(
          `INSERT INTO "Match" (id, title, format, "matchDate", "startTime", "venueId", "updatedAt", "tenantId") VALUES ($1, 'raw-intruder', 'T20', now(), '10:00', $2, now(), $3)`,
          `mi-${randomUUID().slice(0, 8)}`, b.venueId, a.tenantId,
        ),
      ),
    )
    const rawState = await rawAttempt.then(() => undefined, sqlStateOf)
    expect(rawState).toMatch(/^[0-9]{5}$/)
    expect(rawState).not.toBe(undefined)
  })

  test('6. twenty concurrent requests from two tenants never leak', async () => {
    const runs = Array.from({ length: 20 }, (_, i) => {
      const tenant = i % 2 === 0 ? a : b
      return asTenant(tenant.tenantId, async () => {
        const rows = await app.venue.findMany()
        return { tenantId: tenant.tenantId, ids: rows.map((v) => v.id) }
      })
    })
    const results = await Promise.all(runs)
    for (const result of results) {
      const expected = result.tenantId === a.tenantId ? a.venueId : b.venueId
      expect(result.ids).toEqual([expected])
    }
  })

  test('7. with a single pooled connection, a tenant-A request leaves no stale context for tenant B', async () => {
    const separator = appUrl?.includes('?') ? '&' : '?'
    const single = new PrismaClient({ datasourceUrl: `${appUrl}${separator}connection_limit=1` })
    const singleApp = single.$extends(tenantIsolationExtension(single)).$extends(tenantTransactionContextExtension())
    try {
      await single.$connect()
      const first = await asTenant(a.tenantId, () => singleApp.venue.findMany())
      expect(first.map((v) => v.id)).toEqual([a.venueId])
      // Same one connection, now tenant B, three times: must never see A's row.
      for (let i = 0; i < 3; i += 1) {
        const rows = await asTenant(b.tenantId, () => singleApp.venue.findMany())
        expect(rows.map((v) => v.id)).toEqual([b.venueId])
      }
      // And back to A again, to show the setting is replaced, not merely cleared.
      const back = await asTenant(a.tenantId, () => singleApp.venue.findMany())
      expect(back.map((v) => v.id)).toEqual([a.venueId])
    } finally {
      await single.$disconnect()
    }
  })

  test('8. a rolled-back transaction leaves no context behind on its connection', async () => {
    // One pooled connection, so "the same connection" is a fact rather than a likelihood.
    const separator = appUrl?.includes('?') ? '&' : '?'
    const single = new PrismaClient({ datasourceUrl: `${appUrl}${separator}connection_limit=1` })
    const singleApp = single.$extends(tenantIsolationExtension(single)).$extends(tenantTransactionContextExtension())
    const singleRaw = single.$extends(tenantTransactionContextExtension())
    try {
      await single.$connect()
      // The transaction reads, WRITES, and then fails on purpose. Every step is asserted, and
      // the one expected error is asserted too: nothing here is swallowed, so an unrelated
      // failure cannot pass for the deliberate one.
      class RollbackOnPurpose extends Error {
        constructor() { super('rollback on purpose') }
      }
      const written: string[] = []
      let raised: unknown = null
      let seenInside: string[] = []
      await asTenant(a.tenantId, async () => {
        await singleApp.$transaction(async (tx) => {
          // 1. the tenant's own rows are visible under its context, and only those
          seenInside = (await tx.venue.findMany({ select: { id: true } })).map((row) => row.id)
          // 2. a tenant-owned write really happens inside this transaction
          const row = await tx.venue.create({ data: { name: `rolled-back-${a.tenantId}`, shortName: 'rb', city: 'c', state: 's', tenantId: a.tenantId } })
          written.push(row.id)
          // The write is visible on this transaction: a fact checked here with a plain throw, because
          // a failed matcher would not be the deliberate error this test asserts.
          if (await tx.venue.count({ where: { id: row.id } }) !== 1) throw new Error('the write is not visible inside its own transaction')
          // 3. the deliberate failure
          throw new RollbackOnPurpose()
        }).catch((error: unknown) => { raised = error })
      })
      expect(seenInside).toEqual([a.venueId])
      expect(written).toHaveLength(1)
      expect(raised).toBeInstanceOf(RollbackOnPurpose)
      // 4. the write was rolled back: the row does not exist, read with no tenant filter at all
      // Read as the platform does, explicitly in the platform scope and with no tenant filter.
      expect(await runWithTenantScope({ kind: 'platform' }, async () => admin.venue.count({ where: { id: { in: written } } }))).toBe(0)
      // With no scope the context extension sets nothing, so this reads the connection as it
      // was left: any leaked setting from the rolled-back transaction would make A's row visible.
      const afterRollback = await runWithTenantScope({ kind: 'none' }, async () =>
        singleRaw.$transaction((tx) => tx.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*)::bigint AS n FROM "Venue"`)),
      )
      expect(Number(afterRollback[0]?.n)).toBe(0)
      // 5. no context leaked: inside a fresh tenant-B transaction on that SAME single connection
      //    the setting is exactly B, never A and never the platform flag.
      const context = await asTenant(b.tenantId, async () => singleRaw.$transaction((tx) => readTenantContext(tx)))
      expect(context.tenantId).toBe(b.tenantId)
      expect(context.isPlatform).not.toBe('true')
    } finally {
      await single.$disconnect()
    }
  })

  test('9. a connection with no tenant context sees nothing and can write nothing', async () => {
    // Outside every scope (`none`): the extension refuses tenant models outright ...
    await expect(runWithTenantScope({ kind: 'none' }, () => app.venue.findMany())).rejects.toMatchObject({ code: 'P2010', message: expect.stringContaining('no authenticated tenant scope') })
    // ... and even a raw statement, which no query extension touches, is confined by the
    // database: 0 rows visible, every write refused. Nothing sets a context in the `none` scope.
    const unscoped = await runWithTenantScope({ kind: 'none' }, () =>
      raw.$transaction(async (tx) => {
        const visible = await tx.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*)::bigint AS n FROM "Venue"`)
        await expect(tx.$executeRawUnsafe(
          `INSERT INTO "Venue" (id, name, "shortName", city, state, "tenantId", "updatedAt") VALUES ($1, 'x', 'x', 'c', 's', $2, now())`,
          `z-${randomUUID().slice(0, 8)}`, a.tenantId,
        )).rejects.toMatchObject({ code: 'P2010' })
        return Number(visible[0]?.n)
      }),
    )
    expect(unscoped).toBe(0)
  })

  test('10. the platform scope sees every tenant; a tenant scope cannot obtain the platform flag', async () => {
    const platformCount = await asPlatform(() => app.venue.count({ where: { id: { in: [a.venueId, b.venueId] } } }))
    expect(platformCount).toBe(2)

    // In a tenant scope the context carries the tenant and NO platform flag. (An unset custom
    // setting reads as NULL, or as '' once the connection has defined it; neither is 'true'.)
    const tenantContext = await asTenant(a.tenantId, () => raw.$transaction((tx) => readTenantContext(tx)))
    expect(tenantContext.tenantId).toBe(a.tenantId)
    expect(tenantContext.isPlatform).not.toBe('true')
    // ... and in the platform scope it carries the flag and NO tenant: the platform never
    // "is" a tenant, so it cannot be mistaken for one.
    const platformContext = await asPlatform(() => raw.$transaction((tx) => readTenantContext(tx)))
    expect(platformContext.isPlatform).toBe('true')
    expect(platformContext.tenantId === null || platformContext.tenantId === '').toBe(true)

    // So a raw statement in a tenant transaction sees only A's row, never B's ...
    const tenantRaw = await asTenant(a.tenantId, () =>
      raw.$transaction((tx) => tx.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*)::bigint AS n FROM "Venue" WHERE id = $1`, b.venueId)),
    )
    expect(Number(tenantRaw[0]?.n)).toBe(0)
    // ... while the platform sees both. Platform-level audit rows (tenantId NULL) are reachable
    // only through this path: a tenant transaction cannot write one.
    const platformAudit = await asPlatform(() => admin.auditEvent.create({ data: { entityType: 'Tenant', entityId: a.tenantId, action: 'TEST', changedFields: [], tenantId: null } }))
    expect(platformAudit.tenantId).toBeNull()
    const tenantAuditAttempt = asTenant(a.tenantId, () =>
      raw.$transaction((tx) =>
        tx.$executeRawUnsafe(
          `INSERT INTO "AuditEvent" (id, "entityType", "entityId", action, "changedFields", "tenantId") VALUES ($1, 'Tenant', $2, 'FORGED', '{}', NULL)`,
          `ae-${randomUUID().slice(0, 8)}`, a.tenantId,
        ),
      ),
    )
    const auditState = await tenantAuditAttempt.then(() => undefined, sqlStateOf)
    expect(auditState).toBe(INSUFFICIENT_PRIVILEGE)
  })

  test('the extension, not only raw SQL, is confined: a write naming another tenant is refused before the database', async () => {
    // A read whose where names the other tenant is simply ANDed with the session tenant, so
    // it returns nothing (the extension's documented behaviour); a write naming another
    // tenant is refused outright.
    const readOther = await asTenant(a.tenantId, () => app.venue.findMany({ where: { tenantId: b.tenantId } }))
    expect(readOther).toEqual([])
    await expect(
      asTenant(a.tenantId, () => app.venue.create({ data: { ...venueData(), tenantId: b.tenantId } })),
    ).rejects.toMatchObject({ code: 'P2010', message: expect.stringContaining('other than the session tenant') })
    const written = await asTenant(a.tenantId, () => app.venue.create({ data: venueData() }))
    expect(written.tenantId).toBe(a.tenantId)
  })
})
