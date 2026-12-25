/**
 * The people register (lib/people): apex and district membership, against the REAL tenant
 * extension over a recording client. Same shape as the officials suite.
 *
 * What matters here is that membership is a dated record with tenant isolation actually enforced,
 * so "who represented what, when" stays answerable and stays inside one tenant.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { runWithTenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import { addMembership, endMembership, listMemberships, PeopleError, type PeopleTx } from '@/lib/people'

interface Row { id: string; tenantId: string; [key: string]: unknown }

const rows: Record<string, Row[]> = {
  PersonMembership: [], Person: [], OrgUnit: [],
}
const SESSION = { userId: 'u1' }

function seed(model: string, row: Row): void {
  rows[model].push(row)
}

/** A client whose isolation layer judges the scope, and whose recorder answers what got through. */
function buildClient(): PeopleTx {
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  let sequence = 0

  // The isolation layer rewrites the where clause, so a plain `{ id }` arrives as `{ AND: [...] }`.
  // Matching without flattening it finds nothing and every lookup reports "not found".
  const matches = (row: Record<string, unknown>, where: Record<string, unknown>): boolean => {
    for (const [key, expected] of Object.entries(where)) {
      if (expected === undefined) continue
      if (key === 'AND') {
        if (!(expected as Array<Record<string, unknown>>).every((clause) => matches(row, clause))) return false
        continue
      }
      if (key === 'OR') {
        if (!(expected as Array<Record<string, unknown>>).some((clause) => matches(row, clause))) return false
        continue
      }
      if (key === 'NOT') {
        if (matches(row, expected as Record<string, unknown>)) return false
        continue
      }
      const actual = row[key]
      if (expected !== null && typeof expected === 'object' && !(expected instanceof Date)) {
        const op = expected as Record<string, unknown>
        if ('not' in op) { if (actual === op.not) return false; continue }
        if ('in' in op) { if (!(op.in as unknown[]).includes(actual)) return false; continue }
      }
      if (actual instanceof Date && expected instanceof Date) {
        if (actual.getTime() !== expected.getTime()) return false
        continue
      }
      if (actual !== expected) return false
    }
    return true
  }

  const recorder = Prisma.defineExtension({
    name: 'recorder',
    query: {
      async $allOperations({ model, operation, args, query }) {
        const name = String(model)
        const store = ((rows[name] ??= []) as Array<Record<string, unknown>>)
        const where = ((args as { where?: Record<string, unknown> }).where ?? {}) as Record<string, unknown>

        if (operation === 'findFirst') {
          return Promise.resolve(store.find((row) => matches(row, where)) ?? null)
        }
        if (operation === 'create') {
          const data = (args as { data: Record<string, unknown> }).data
          const row: Record<string, unknown> = { id: `pm-${++sequence}`, ...data }
          store.push(row)
          return Promise.resolve(row)
        }
        if (operation === 'update') {
          const target = store.find((row) => matches(row, where))
          if (!target) return Promise.resolve(null)
          Object.assign(target, (args as { data: Record<string, unknown> }).data)
          return Promise.resolve(target)
        }
        if (operation === 'findMany') return Promise.resolve(store.filter((row) => matches(row, where)))
        return query(args)
      },
    },
  })
  return base.$extends(tenantIsolationExtension()).$extends(recorder) as unknown as PeopleTx
}

let db: PeopleTx

const asTenant = <T,>(tenantId: string, fn: () => Promise<T>): Promise<T> =>
  runWithTenantScope({ kind: 'tenant', tenantId }, fn)

const ALICE = {
  personId: 'p1',
  orgUnitId: 'district-south',
  role: 'DISTRICT_MEMBER' as const,
  startsOn: new Date('2026-01-01'),
}

function seedStandardTenants(): void {
  seed('Person', { id: 'p1', tenantId: 'tenant-alpha', fullName: 'Alice' })
  seed('Person', { id: 'p2', tenantId: 'tenant-beta', fullName: 'Bob' })
  seed('OrgUnit', { id: 'district-south', tenantId: 'tenant-alpha', name: 'South District', kind: 'DISTRICT', isActive: true })
  seed('OrgUnit', { id: 'association', tenantId: 'tenant-alpha', name: 'State Association', kind: 'ASSOCIATION', isActive: true })
  seed('OrgUnit', { id: 'dormant', tenantId: 'tenant-alpha', name: 'Closed District', kind: 'DISTRICT', isActive: false })
}

beforeEach(() => {
  rows.PersonMembership = []
  rows.Person = []
  rows.OrgUnit = []
  seedStandardTenants()
  db = buildClient()
})

describe('recording a membership', () => {
  it('stores it against the session tenant', async () => {
    const row = await asTenant('tenant-alpha', () => addMembership(db, SESSION, ALICE))
    expect(row.tenantId).toBe('tenant-alpha')
    expect(rows.PersonMembership).toHaveLength(1)
  })

  it('records an apex member of the association', async () => {
    const row = await asTenant('tenant-alpha', () =>
      addMembership(db, SESSION, { ...ALICE, orgUnitId: 'association', role: 'APEX_MEMBER', position: 'Treasurer' }),
    )
    expect(row).toMatchObject({ role: 'APEX_MEMBER', position: 'Treasurer', status: 'ACTIVE' })
  })

  it('refuses a person who belongs to another tenant', async () => {
    await expect(
      asTenant('tenant-alpha', () => addMembership(db, SESSION, { ...ALICE, personId: 'p2' })),
    ).rejects.toThrow(/Person not found/)
  })

  it('refuses a unit from another tenant', async () => {
    await expect(
      asTenant('tenant-alpha', () => addMembership(db, SESSION, { ...ALICE, orgUnitId: 'other-unit' })),
    ).rejects.toThrow(/Organisational unit not found/)
  })

  it('refuses a unit that is no longer active', async () => {
    await expect(
      asTenant('tenant-alpha', () => addMembership(db, SESSION, { ...ALICE, orgUnitId: 'dormant' })),
    ).rejects.toThrow(/not an active unit/)
  })

  it('refuses a term that ends before it starts', async () => {
    await expect(
      asTenant('tenant-alpha', () =>
        addMembership(db, SESSION, { ...ALICE, endsOn: new Date('2025-12-01') }),
      ),
    ).rejects.toThrow()
  })

  it('refuses a second open membership of the same role in the same unit', async () => {
    await asTenant('tenant-alpha', () => addMembership(db, SESSION, ALICE))
    await expect(asTenant('tenant-alpha', () => addMembership(db, SESSION, ALICE)))
      .rejects.toThrow(/already holds an open district member membership/)
  })

  it('allows the same unit again under a different role', async () => {
    await asTenant('tenant-alpha', () => addMembership(db, SESSION, ALICE))
    const second = await asTenant('tenant-alpha', () =>
      addMembership(db, SESSION, { ...ALICE, role: 'APEX_MEMBER' }),
    )
    expect(second).toBeTruthy()
    expect(rows.PersonMembership).toHaveLength(2)
  })

  it('allows a person to serve two districts', async () => {
    seed('OrgUnit', { id: 'district-north', tenantId: 'tenant-alpha', name: 'North District', kind: 'DISTRICT', isActive: true })
    await asTenant('tenant-alpha', () => addMembership(db, SESSION, ALICE))
    await asTenant('tenant-alpha', () => addMembership(db, SESSION, { ...ALICE, orgUnitId: 'district-north' }))
    expect(rows.PersonMembership).toHaveLength(2)
  })
})

describe('ending a membership', () => {
  async function open(): Promise<Row> {
    return (await asTenant('tenant-alpha', () => addMembership(db, SESSION, ALICE))) as unknown as Row
  }

  it('closes the term but keeps the row, which is the record of who served', async () => {
    const membership = await open()
    const ended = await asTenant('tenant-alpha', () =>
      endMembership(db, SESSION, { membershipId: membership.id as string, endsOn: new Date('2026-12-31'), reason: 'Moved district' }),
    )
    expect(ended.status).toBe('ENDED')
    expect(rows.PersonMembership).toHaveLength(1)
  })

  it('refuses to end the same membership twice', async () => {
    const membership = await open()
    await asTenant('tenant-alpha', () => endMembership(db, SESSION, { membershipId: membership.id as string, endsOn: new Date('2026-12-31') }))
    await expect(
      asTenant('tenant-alpha', () => endMembership(db, SESSION, { membershipId: membership.id as string, endsOn: new Date('2026-12-31') })),
    ).rejects.toThrow(/already ended/)
  })

  it('refuses an end date before the term started', async () => {
    const membership = await open()
    await expect(
      asTenant('tenant-alpha', () => endMembership(db, SESSION, { membershipId: membership.id as string, endsOn: new Date('2025-01-01') })),
    ).rejects.toThrow(PeopleError)
  })

  it('refuses a membership belonging to another tenant', async () => {
    const membership = await open()
    await expect(
      asTenant('tenant-beta', () => endMembership(db, SESSION, { membershipId: membership.id as string, endsOn: new Date('2026-12-31') })),
    ).rejects.toThrow(/Membership not found/)
  })
})

describe('listing', () => {
  it('returns only the session tenant rows', async () => {
    await asTenant('tenant-alpha', () => addMembership(db, SESSION, ALICE))
    seed('PersonMembership', {
      id: 'other', tenantId: 'tenant-beta', personId: 'p2', orgUnitId: 'x', role: 'APEX_MEMBER', status: 'ACTIVE', startsOn: new Date(),
    })
    const visible = await asTenant('tenant-alpha', () => listMemberships(db))
    expect(visible).toHaveLength(1)
  })

  it('filters by role', async () => {
    await asTenant('tenant-alpha', () => addMembership(db, SESSION, ALICE))
    await asTenant('tenant-alpha', () =>
      addMembership(db, SESSION, { ...ALICE, orgUnitId: 'association', role: 'APEX_MEMBER' }),
    )
    const apex = await asTenant('tenant-alpha', () => listMemberships(db, { role: 'APEX_MEMBER' }))
    expect(apex).toHaveLength(1)
  })
})

describe('the extension is engaged', () => {
  it('refuses a write made with no tenant scope', async () => {
    await expect(addMembership(db, SESSION, ALICE)).rejects.toThrow(/no authenticated tenant scope/)
  })
})