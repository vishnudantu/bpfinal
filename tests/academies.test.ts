/**
 * Academies and development (lib/academies), against the REAL tenant extension.
 * Same recording-client harness as the officials/scorecard/review suites.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { runWithTenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import {
  createCohort, addCohortMember, endCohortMembership, scheduleNetSession, recordAttendance,
  recordBaseline, createDevelopmentPlan, recordReview, type AcademiesTx,
} from '@/lib/academies'

interface Query { model: string; operation: string; args: Record<string, unknown> }
const sent: Query[] = []
const rows: Record<string, Array<Record<string, unknown>>> = {
  AcademyCohort: [], CohortMember: [], NetSession: [], SessionAttendance: [], SkillBaseline: [],
  DevelopmentPlan: [], DevelopmentReview: [], Season: [], OrgUnit: [], Official: [], Person: [],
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
        if (operation === 'update') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const data = (record.data ?? {}) as Record<string, unknown>
          const hit = (rows[name] ?? []).find((row) => scalarMatch(row, where))
          if (!hit) return Promise.resolve(null)
          Object.assign(hit, data)
          return Promise.resolve({ ...hit })
        }
        if (operation === 'upsert') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const create = (record.create ?? {}) as Record<string, unknown>
          const update = (record.update ?? {}) as Record<string, unknown>
          const existing = (rows[name] ?? []).find((row) => tenantMatches(row, where) && scalarMatch(row, where))
          if (existing) {
            Object.assign(existing, update)
            return Promise.resolve({ ...existing })
          }
          rows[name] = rows[name] ?? []
          const row = { id: `${name.toLowerCase()}-${rows[name].length + 1}`, isActive: true, ...create }
          rows[name].push(row)
          return Promise.resolve(row)
        }
        return Promise.resolve({ count: 0 })
      },
    },
  })
  return base.$extends(tenantIsolationExtension()).$extends(recorder)
}

const db = recordingClient() as unknown as AcademiesTx
const asTenant = <T>(tenantId: string, work: () => Promise<T>) => runWithTenantScope({ kind: 'tenant', tenantId }, async () => work())
const SESSION = { userId: 'actor-1' }

function seedSeason(id: string, tenantId: string) { rows.Season.push({ id, name: `Season ${id}`, seasonYear: 2026, tenantId }) }
function seedUnit(id: string, kind: string, tenantId: string) { rows.OrgUnit.push({ id, name: `Unit ${id}`, code: id.toUpperCase(), kind, tenantId }) }
function seedOfficial(id: string, kind: string, tenantId: string) { rows.Official.push({ id, kind, tenantId }) }
function seedPerson(id: string, tenantId: string) { rows.Person.push({ id, fullName: `Person ${id}`, tenantId }) }

beforeEach(() => {
  sent.length = 0
  for (const k of Object.keys(rows)) rows[k] = []
})

describe('academy cohorts', () => {
  it('creates a cohort, stamped to the tenant', async () => {
    seedSeason('s1', 'tenant-alpha')
    const c = await asTenant('tenant-alpha', () => createCohort(db, SESSION, { code: 'U19-2026', name: 'U19 Academy 2026', seasonId: 's1' }))
    expect(c.tenantId).toBe('tenant-alpha')
    expect(created('AcademyCohort')[0]).toMatchObject({ code: 'U19-2026', name: 'U19 Academy 2026', seasonId: 's1', tenantId: 'tenant-alpha' })
  })

  it('refuses a duplicate cohort code (409)', async () => {
    seedSeason('s1', 'tenant-alpha')
    rows.AcademyCohort.push({ id: 'c1', code: 'U19-2026', tenantId: 'tenant-alpha' })
    await expect(asTenant('tenant-alpha', () => createCohort(db, SESSION, { code: 'U19-2026', name: 'Duplicate Test', seasonId: 's1' })))
      .rejects.toMatchObject({ status: 409 })
  })

  it('refuses a unit that is not an academy (400)', async () => {
    seedSeason('s1', 'tenant-alpha')
    seedUnit('u1', 'CLUB', 'tenant-alpha')
    await expect(asTenant('tenant-alpha', () => createCohort(db, SESSION, { code: 'C2', name: 'Unit Test', seasonId: 's1', orgUnitId: 'u1' })))
      .rejects.toMatchObject({ status: 400 })
  })

  it('refuses a head coach who is not a COACH official (400)', async () => {
    seedSeason('s1', 'tenant-alpha')
    seedOfficial('o1', 'UMPIRE', 'tenant-alpha')
    await expect(asTenant('tenant-alpha', () => createCohort(db, SESSION, { code: 'C3', name: 'Coach Test', seasonId: 's1', headCoachId: 'o1' })))
      .rejects.toMatchObject({ status: 400 })
  })
})

describe('cohort membership', () => {
  it('adds an active member, stamped to the tenant', async () => {
    rows.AcademyCohort.push({ id: 'c1', tenantId: 'tenant-alpha' })
    seedPerson('p1', 'tenant-alpha')
    const m = await asTenant('tenant-alpha', () => addCohortMember(db, SESSION, { cohortId: 'c1', personId: 'p1' }))
    expect(m.tenantId).toBe('tenant-alpha')
    expect(created('CohortMember')[0]).toMatchObject({ cohortId: 'c1', personId: 'p1', status: 'ACTIVE', tenantId: 'tenant-alpha' })
  })

  it('refuses a duplicate active member (409)', async () => {
    rows.AcademyCohort.push({ id: 'c1', tenantId: 'tenant-alpha' })
    seedPerson('p1', 'tenant-alpha')
    rows.CohortMember.push({ id: 'm1', cohortId: 'c1', personId: 'p1', status: 'ACTIVE', tenantId: 'tenant-alpha' })
    await expect(asTenant('tenant-alpha', () => addCohortMember(db, SESSION, { cohortId: 'c1', personId: 'p1' })))
      .rejects.toMatchObject({ status: 409 })
  })

  it('ends a membership as progressed with a reason, preserving history', async () => {
    rows.AcademyCohort.push({ id: 'c1', tenantId: 'tenant-alpha' })
    rows.CohortMember.push({ id: 'm1', cohortId: 'c1', personId: 'p1', status: 'ACTIVE', tenantId: 'tenant-alpha' })
    const m = await asTenant('tenant-alpha', () => endCohortMembership(db, SESSION, { cohortId: 'c1', personId: 'p1', status: 'PROGRESSED', reason: 'Moved to U23 squad' }))
    expect(m.status).toBe('PROGRESSED')
    expect(m.releaseReason).toBe('Moved to U23 squad')
    expect(m.endedOn).toBeTruthy()
  })
})

describe('net sessions and attendance', () => {
  it('schedules a net session with a named coach', async () => {
    rows.AcademyCohort.push({ id: 'c1', tenantId: 'tenant-alpha' })
    seedOfficial('o1', 'COACH', 'tenant-alpha')
    const s = await asTenant('tenant-alpha', () => scheduleNetSession(db, SESSION, { cohortId: 'c1', coachId: 'o1', scheduledOn: '2026-12-01' }))
    expect(s.tenantId).toBe('tenant-alpha')
    expect(created('NetSession')[0]).toMatchObject({ cohortId: 'c1', coachId: 'o1', tenantId: 'tenant-alpha' })
  })

  it('records attendance for an active cohort member', async () => {
    rows.NetSession.push({ id: 's1', cohortId: 'c1', tenantId: 'tenant-alpha' })
    rows.CohortMember.push({ id: 'm1', cohortId: 'c1', personId: 'p1', status: 'ACTIVE', tenantId: 'tenant-alpha' })
    const a = await asTenant('tenant-alpha', () => recordAttendance(db, SESSION, { sessionId: 's1', personId: 'p1', status: 'PRESENT' }))
    expect(a.tenantId).toBe('tenant-alpha')
    expect(rows.SessionAttendance[0]).toMatchObject({ sessionId: 's1', personId: 'p1', status: 'PRESENT', tenantId: 'tenant-alpha' })
  })

  it('refuses attendance for a non-member (404)', async () => {
    rows.NetSession.push({ id: 's1', cohortId: 'c1', tenantId: 'tenant-alpha' })
    await expect(asTenant('tenant-alpha', () => recordAttendance(db, SESSION, { sessionId: 's1', personId: 'p9', status: 'PRESENT' })))
      .rejects.toMatchObject({ status: 404 })
    expect(created('SessionAttendance')).toEqual([])
  })
})

describe('baselines, plans and reviews', () => {
  it('records a skills baseline as a NEW row for the recorder', async () => {
    rows.AcademyCohort.push({ id: 'c1', tenantId: 'tenant-alpha' })
    seedPerson('p1', 'tenant-alpha')
    const b = await asTenant('tenant-alpha', () => recordBaseline(db, SESSION, { cohortId: 'c1', personId: 'p1', baseline: { batting: 3 } }))
    expect(b.tenantId).toBe('tenant-alpha')
    expect(b.recordedById).toBe('actor-1')
    expect(created('SkillBaseline')[0]).toMatchObject({ cohortId: 'c1', personId: 'p1', recordedById: 'actor-1', tenantId: 'tenant-alpha' })
  })

  it('creates a development plan', async () => {
    rows.AcademyCohort.push({ id: 'c1', tenantId: 'tenant-alpha' })
    seedPerson('p1', 'tenant-alpha')
    const p = await asTenant('tenant-alpha', () => createDevelopmentPlan(db, SESSION, { cohortId: 'c1', personId: 'p1', goals: { batting: 'reach 50 SR' } }))
    expect(p.createdById).toBe('actor-1')
    expect(created('DevelopmentPlan')[0]).toMatchObject({ cohortId: 'c1', personId: 'p1', createdById: 'actor-1', tenantId: 'tenant-alpha' })
  })

  it('records a review of a plan with a disposition', async () => {
    rows.DevelopmentPlan.push({ id: 'p1', tenantId: 'tenant-alpha' })
    const r = await asTenant('tenant-alpha', () => recordReview(db, SESSION, { planId: 'p1', disposition: 'PROGRESSED', reason: 'Strong net form' }))
    expect(r.reviewedById).toBe('actor-1')
    expect(created('DevelopmentReview')[0]).toMatchObject({ planId: 'p1', disposition: 'PROGRESSED', reviewedById: 'actor-1', tenantId: 'tenant-alpha' })
  })
})
