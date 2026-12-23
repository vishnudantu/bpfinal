/**
 * Officials and coaches register (lib/officials), against the REAL tenant extension.
 * Same recording-client harness as the scorecard/review suites.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { runWithTenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import { registerOfficial, appointOfficial, type OfficialsTx } from '@/lib/officials'

interface Query { model: string; operation: string; args: Record<string, unknown> }
const sent: Query[] = []
const rows: Record<string, Array<Record<string, unknown>>> = {
  Official: [], OfficialAppointment: [], Person: [], Fixture: [], OrgUnit: [],
}

function created(model: string): Array<Record<string, unknown>> {
  return sent.filter((q) => q.model === model && q.operation === 'create').map((q) => (q.args.data as Record<string, unknown>) ?? {})
}
function conditionsOf(where: Record<string, unknown>): Array<Record<string, unknown>> {
  const own = Object.keys(where).filter((k) => k !== 'AND' && k !== 'OR' && k !== 'NOT').length ? [where] : []
  return [...own, ...(where.AND as Array<Record<string, unknown>> | undefined ?? [])]
}
function valueOf(conds: Array<Record<string, unknown>>, field: string): unknown {
  for (const c of conds) if (c[field] !== undefined) return c[field]
  return undefined
}
function tenantMatches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  const t = valueOf(conditionsOf(where), 'tenantId')
  return t === undefined || row.tenantId === t
}
function scalarMatch(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  for (const key of Object.keys(where)) {
    if (key === 'AND' || key === 'OR' || key === 'NOT') continue
    const expected = where[key]
    // Date/field operators: { lt, lte, gt, gte } on a date or comparable value.
    if (expected !== null && typeof expected === 'object' && !Array.isArray(expected) && !(expected instanceof Date)) {
      const op = expected as Record<string, unknown>
      if ('lt' in op && !(row[key] as number < (op.lt as number))) return false
      if ('lte' in op && !(row[key] as number <= (op.lte as number))) return false
      if ('gt' in op && !(row[key] as number > (op.gt as number))) return false
      if ('gte' in op && !(row[key] as number >= (op.gte as number))) return false
      continue
    }
    if (row[key] !== expected) return false
  }
  const or = where.OR as Array<Record<string, unknown>> | undefined
  if (or && !or.some((b) => scalarMatch(row, b))) return false
  const and = where.AND as Array<Record<string, unknown>> | undefined
  if (and) return and.every((b) => scalarMatch(row, b))
  return true
}

function recordingClient() {
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  const recorder = Prisma.defineExtension({
    name: 'recorder',
    query: {
      $allOperations({ model, operation, args }) {
        const name = String(model)
        const record = (args ?? {}) as Record<string, unknown>
        sent.push({ model: name, operation, args: record })
        if (operation === 'findFirst') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const hit = (rows[name] ?? []).find((row) => tenantMatches(row, where) && scalarMatch(row, where))
          return Promise.resolve(hit ? { ...hit } : null)
        }
        if (operation === 'findMany') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const select = (record.select ?? {}) as Record<string, boolean>
          const hits = (rows[name] ?? []).filter((row) => tenantMatches(row, where) && scalarMatch(row, where))
          return Promise.resolve(hits.map((row) => Object.keys(select).length ? Object.keys(select).reduce<Record<string, unknown>>((acc, k) => { acc[k] = row[k]; return acc }, {}) : { ...row }))
        }
        if (operation === 'create') {
          const data = (record.data ?? {}) as Record<string, unknown>
          rows[name] = rows[name] ?? []
          const row = { id: `${name.toLowerCase()}-${rows[name].length + 1}`, isActive: true, ...data }
          rows[name].push(row)
          return Promise.resolve(row)
        }
        return Promise.resolve({ count: 0 })
      },
    },
  })
  return base.$extends(tenantIsolationExtension()).$extends(recorder)
}

const db = recordingClient() as unknown as OfficialsTx
const asTenant = <T>(tenantId: string, work: () => Promise<T>) => runWithTenantScope({ kind: 'tenant', tenantId }, async () => work())
const SESSION = { userId: 'actor-1' }

function seedPerson(id: string, tenantId: string) { rows.Person.push({ id, fullName: `Person ${id}`, tenantId }) }
function seedFixture(id: string, tenantId: string) { rows.Fixture.push({ id, tenantId }) }
function seedUnit(id: string, tenantId: string) { rows.OrgUnit.push({ id, name: `Unit ${id}`, code: id.toUpperCase(), kind: 'PROGRAMME', tenantId }) }

beforeEach(() => {
  sent.length = 0
  for (const k of Object.keys(rows)) rows[k] = []
})

describe('officials register', () => {
  it('registers a coach, umpire or referee, stamped to the tenant', async () => {
    seedPerson('p1', 'tenant-alpha')
    const o = await asTenant('tenant-alpha', () => registerOfficial(db, SESSION, { personId: 'p1', kind: 'UMPIRE', grade: 'State Panel', fitnessStatus: 'CLEARED' }))
    expect(o.tenantId).toBe('tenant-alpha')
    expect(created('Official')[0]).toMatchObject({ personId: 'p1', kind: 'UMPIRE', grade: 'State Panel', fitnessStatus: 'CLEARED', tenantId: 'tenant-alpha' })
  })

  it('refuses an official for a person of another tenant (404)', async () => {
    seedPerson('p1', 'tenant-beta')
    await expect(asTenant('tenant-alpha', () => registerOfficial(db, SESSION, { personId: 'p1', kind: 'COACH' })))
      .rejects.toMatchObject({ status: 404 })
    expect(created('Official')).toEqual([])
  })

  it('appoints an official to a fixture, stamped to the tenant', async () => {
    seedPerson('p1', 'tenant-alpha')
    rows.Official.push({ id: 'o1', personId: 'p1', kind: 'UMPIRE', tenantId: 'tenant-alpha' })
    seedFixture('f1', 'tenant-alpha')
    const a = await asTenant('tenant-alpha', () => appointOfficial(db, SESSION, { officialId: 'o1', fixtureId: 'f1', startsOn: '2026-12-01' }))
    expect(a.tenantId).toBe('tenant-alpha')
    expect(created('OfficialAppointment')[0]).toMatchObject({ officialId: 'o1', fixtureId: 'f1', tenantId: 'tenant-alpha' })
  })

  it('refuses an appointment with neither fixture nor unit (400)', async () => {
    rows.Official.push({ id: 'o1', tenantId: 'tenant-alpha' })
    await expect(asTenant('tenant-alpha', () => appointOfficial(db, SESSION, { officialId: 'o1', startsOn: '2026-12-01' })))
      .rejects.toMatchObject({ status: 400 })
  })

  it('refuses an overlapping appointment (409)', async () => {
    rows.Official.push({ id: 'o1', tenantId: 'tenant-alpha' })
    seedFixture('f1', 'tenant-alpha')
    // An existing appointment that overlaps the new one (starts before, no end).
    rows.OfficialAppointment.push({ officialId: 'o1', startsOn: new Date('2026-12-01'), endsOn: null, tenantId: 'tenant-alpha' })
    await expect(asTenant('tenant-alpha', () => appointOfficial(db, SESSION, { officialId: 'o1', fixtureId: 'f1', startsOn: '2026-12-05' })))
      .rejects.toMatchObject({ status: 409 })
  })
})
