/**
 * Scorecards and performance evidence (lib/scorecards), against the REAL tenant extension.
 * Same recording-client harness as the organisation, selection and competition suites.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { runWithTenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import { createScorecard, signOffScorecard, playerPerformance, type ScorecardsTx } from '@/lib/scorecards'

interface Query { model: string; operation: string; args: Record<string, unknown> }
const sent: Query[] = []
const rows: Record<string, Array<Record<string, unknown>>> = {
  Scorecard: [], BattingLine: [], BowlingLine: [], FieldingLine: [], Fixture: [], Team: [], Person: [],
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
/** Relations whose nested filter resolves through a foreign key on the row, to another table. */
const RELATIONS: Record<string, string> = { scorecard: 'scorecardId' }
function resolveRelation(row: Record<string, unknown>, key: string, nested: Record<string, unknown>): boolean {
  const fk = RELATIONS[key]
  if (!fk) return false
  const target = (rows[key.charAt(0).toUpperCase() + key.slice(1)] ?? []).find((r) => r.id === row[fk])
  return target !== undefined && scalarMatch(target, nested)
}
function scalarMatch(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  for (const key of Object.keys(where)) {
    if (key === 'AND' || key === 'OR' || key === 'NOT') continue
    const expected = where[key]
    if (expected !== null && typeof expected === 'object' && !Array.isArray(expected)) {
      if ('in' in expected) {
        const list = (expected as { in: unknown[] }).in
        if (!list.includes(row[key])) return false
        continue
      }
      // A nested relation filter, e.g. scorecard: { status: 'SIGNED_OFF' }.
      if (!resolveRelation(row, key, expected as Record<string, unknown>)) return false
      continue
    }
    if (row[key] !== expected) return false
  }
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
          if (!hit) return Promise.resolve(null)
          const select = (record.select ?? {}) as Record<string, boolean>
          if (Object.keys(select).length) {
            const out: Record<string, unknown> = {}
            for (const k of Object.keys(select)) out[k] = hit[k]
            return Promise.resolve(out)
          }
          return Promise.resolve({ ...hit })
        }
        if (operation === 'count') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const list = (rows[name] ?? []).filter((row) => tenantMatches(row, where) && scalarMatch(row, where))
          return Promise.resolve(list.length)
        }
        if (operation === 'findMany') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const select = (record.select ?? {}) as Record<string, unknown>
          const hits = (rows[name] ?? []).filter((row) => tenantMatches(row, where) && scalarMatch(row, where))
          return Promise.resolve(hits.map((row) => {
            const out: Record<string, unknown> = {}
            for (const k of Object.keys(select)) {
              const sel = select[k]
              if (sel !== null && typeof sel === 'object' && !Array.isArray(sel) && 'select' in sel) {
                // A relation select, e.g. scorecard: { select: { format: true } }.
                const fk = RELATIONS[k]
                const target = fk ? (rows[k.charAt(0).toUpperCase() + k.slice(1)] ?? []).find((r) => r.id === row[fk]) : undefined
                out[k] = target ? (Object.keys((sel as { select: Record<string, unknown> }).select).reduce<Record<string, unknown>>((acc, key) => { acc[key] = target[key]; return acc }, {})) : null
              } else {
                out[k] = row[k]
              }
            }
            return Object.keys(select).length ? out : { ...row }
          }))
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
          const hit = (rows[name] ?? []).find((row) => tenantMatches(row, where) && scalarMatch(row, where))
          if (!hit) return Promise.resolve(null)
          Object.assign(hit, data)
          return Promise.resolve(hit)
        }
        return Promise.resolve({ count: 0 })
      },
    },
  })
  return base.$extends(tenantIsolationExtension()).$extends(recorder)
}

const db = recordingClient() as unknown as ScorecardsTx
const asTenant = <T>(tenantId: string, work: () => Promise<T>) => runWithTenantScope({ kind: 'tenant', tenantId }, async () => work())
const SESSION = { userId: 'actor-1' }

function seedPerson(id: string, tenantId: string) { rows.Person.push({ id, fullName: `Player ${id}`, isActive: true, tenantId }) }
function seedFixture(id: string, tenantId: string) { rows.Fixture.push({ id, isActive: true, tenantId }) }
function seedTeam(id: string, tenantId: string) { rows.Team.push({ id, code: id.toUpperCase(), name: `Team ${id}`, isActive: true, tenantId }) }

beforeEach(() => {
  sent.length = 0
  for (const k of Object.keys(rows)) rows[k] = []
})

describe('scorecards', () => {
  it('creates a scorecard with batting, bowling and fielding lines stamped to the tenant', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedPerson('p2', 'tenant-alpha')
    const sc = await asTenant('tenant-alpha', () => createScorecard(db, SESSION, {
      format: 'ONE_DAY', playedOn: '2026-11-15',
      batting: [{ personId: 'p1', runs: 84, ballsFaced: 91, battingStatus: 'NOT_OUT' }],
      bowling: [{ personId: 'p2', legalBalls: 60, runsConceded: 42, wickets: 3 }],
      fielding: [{ personId: 'p1', catches: 1 }],
    }))
    expect(sc.tenantId).toBe('tenant-alpha')
    expect(created('Scorecard')[0]).toMatchObject({ format: 'ONE_DAY', tenantId: 'tenant-alpha' })
    // Nested creates travel inside the Scorecard create's own data, stamped with the tenant.
    const scorecardData = created('Scorecard')[0] as Record<string, unknown> & {
      battingLines: { create: Array<Record<string, unknown>> }
      bowlingLines: { create: Array<Record<string, unknown>> }
    }
    expect(scorecardData.battingLines.create[0]).toMatchObject({ personId: 'p1', runs: 84, tenantId: 'tenant-alpha' })
    expect(scorecardData.bowlingLines.create[0]).toMatchObject({ personId: 'p2', wickets: 3, tenantId: 'tenant-alpha' })
  })

  it('refuses a scorecard whose player is not registered (404)', async () => {
    await expect(asTenant('tenant-alpha', () => createScorecard(db, SESSION, {
      format: 'T20', playedOn: '2026-11-15',
      batting: [{ personId: 'ghost', runs: 1, ballsFaced: 1 }],
    }))).rejects.toMatchObject({ status: 404 })
    expect(created('Scorecard')).toEqual([])
  })

  it('refuses a scorecard for a fixture of another tenant (404)', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedFixture('f1', 'tenant-beta')
    await expect(asTenant('tenant-alpha', () => createScorecard(db, SESSION, {
      fixtureId: 'f1', format: 'ONE_DAY', playedOn: '2026-11-15',
      batting: [{ personId: 'p1', runs: 1, ballsFaced: 1 }],
    }))).rejects.toMatchObject({ status: 404 })
  })

  it('refuses a duplicate import by source and external identifier (409)', async () => {
    seedPerson('p1', 'tenant-alpha')
    rows.Scorecard.push({ id: 's1', source: 'CSV', externalId: 'ext-1', tenantId: 'tenant-alpha' })
    await expect(asTenant('tenant-alpha', () => createScorecard(db, SESSION, {
      source: 'CSV', externalId: 'ext-1', format: 'ONE_DAY', playedOn: '2026-11-15',
      batting: [{ personId: 'p1', runs: 1, ballsFaced: 1 }],
    }))).rejects.toMatchObject({ status: 409 })
  })

  it('signs a scorecard off, stamping the signer', async () => {
    rows.Scorecard.push({ id: 's1', status: 'SUBMITTED', tenantId: 'tenant-alpha' })
    const signed = await asTenant('tenant-alpha', () => signOffScorecard(db, SESSION, { scorecardId: 's1' }))
    expect(signed.status).toBe('SIGNED_OFF')
  })

  it('refuses to sign off a scorecard already signed (409)', async () => {
    rows.Scorecard.push({ id: 's1', status: 'SIGNED_OFF', tenantId: 'tenant-alpha' })
    await expect(asTenant('tenant-alpha', () => signOffScorecard(db, SESSION, { scorecardId: 's1' })))
      .rejects.toMatchObject({ status: 409 })
  })

  it('aggregates a player\'s performance only from signed-off scorecards, split by format', async () => {
    seedPerson('p1', 'tenant-alpha')
    // Two signed-off scorecards with batting lines, one draft that must be ignored.
    rows.Scorecard.push({ id: 's1', status: 'SIGNED_OFF', format: 'ONE_DAY', tenantId: 'tenant-alpha' })
    rows.Scorecard.push({ id: 's2', status: 'SIGNED_OFF', format: 'ONE_DAY', tenantId: 'tenant-alpha' })
    rows.Scorecard.push({ id: 's3', status: 'DRAFT', format: 'ONE_DAY', tenantId: 'tenant-alpha' })
    rows.Scorecard.push({ id: 's4', status: 'SIGNED_OFF', format: 'T20', tenantId: 'tenant-alpha' })
    rows.BattingLine.push({ scorecardId: 's1', personId: 'p1', runs: 50, ballsFaced: 60, battingStatus: 'OUT', tenantId: 'tenant-alpha' })
    rows.BattingLine.push({ scorecardId: 's2', personId: 'p1', runs: 30, ballsFaced: 40, battingStatus: 'OUT', tenantId: 'tenant-alpha' })
    rows.BattingLine.push({ scorecardId: 's3', personId: 'p1', runs: 99, ballsFaced: 50, battingStatus: 'NOT_OUT', tenantId: 'tenant-alpha' })
    rows.BattingLine.push({ scorecardId: 's4', personId: 'p1', runs: 25, ballsFaced: 12, battingStatus: 'OUT', tenantId: 'tenant-alpha' })

    const perf = await asTenant('tenant-alpha', () => playerPerformance(db, 'p1'))
    // Overall: 50 + 30 + 25 = 105 across 3 dismissals (draft ignored). Average 35.
    expect(perf.batting.runs).toBe(105)
    expect(perf.batting.average.value).toBe(35)
    // One-day only: 80 runs, 2 dismissals, average 40. The T20 line is kept separate.
    expect(perf.byFormat.ONE_DAY.batting.runs).toBe(80)
    expect(perf.byFormat.ONE_DAY.batting.average.value).toBe(40)
    expect(perf.byFormat.T20.batting.runs).toBe(25)
  })
})
