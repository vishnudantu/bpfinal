/**
 * Competitions and fixtures (lib/competitions), against the REAL tenant extension.
 * Same recording-client harness as the organisation and selection suites.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { runWithTenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import {
  createCompetition,
  createEdition,
  createTeam,
  enterTeam,
  scheduleFixture,
  type CompetitionsTx,
} from '@/lib/competitions'

interface Query { model: string; operation: string; args: Record<string, unknown> }
const sent: Query[] = []
const rows: Record<string, Array<Record<string, unknown>>> = {
  Competition: [], Edition: [], Team: [], TeamEntry: [], Fixture: [], Season: [], Match: [],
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
    if (row[key] !== where[key]) return false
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

const db = recordingClient() as unknown as CompetitionsTx
const asTenant = <T>(tenantId: string, work: () => Promise<T>) => runWithTenantScope({ kind: 'tenant', tenantId }, async () => work())
const SESSION = { userId: 'actor-1' }

function seedSeason(id: string, tenantId: string) { rows.Season.push({ id, code: 'S', name: 'Season', category: 'U19', seasonYear: 2026, isActive: true, tenantId }) }
function seedTeam(id: string, tenantId: string) { rows.Team.push({ id, code: id.toUpperCase(), name: `Team ${id}`, isActive: true, tenantId }) }
function seedComp(id: string, tenantId: string) { rows.Competition.push({ id, code: id.toUpperCase(), name: `Comp ${id}`, isActive: true, tenantId }) }

beforeEach(() => {
  sent.length = 0
  for (const k of Object.keys(rows)) rows[k] = []
})

describe('competitions', () => {
  it('creates a competition stamped to the tenant', async () => {
    const c = await asTenant('tenant-alpha', () => createCompetition(db, SESSION, { code: 'U19-INTER', name: 'U19 Inter-District', gender: 'MEN', category: 'U19' }))
    expect(c.tenantId).toBe('tenant-alpha')
    expect(created('Competition')[0]).toMatchObject({ code: 'U19-INTER', tenantId: 'tenant-alpha' })
  })

  it('refuses a duplicate competition code with 409', async () => {
    seedComp('c1', 'tenant-alpha')
    await expect(asTenant('tenant-alpha', () => createCompetition(db, SESSION, { code: 'C1', name: 'Dup' })))
      .rejects.toMatchObject({ status: 409 })
    expect(created('Competition')).toEqual([])
  })

  it('creates an edition bound to a season', async () => {
    seedComp('c1', 'tenant-alpha')
    seedSeason('s1', 'tenant-alpha')
    const e = await asTenant('tenant-alpha', () => createEdition(db, SESSION, { competitionId: 'c1', seasonId: 's1', label: '2026-27' }))
    expect(e.tenantId).toBe('tenant-alpha')
    expect(created('Edition')[0]).toMatchObject({ competitionId: 'c1', seasonId: 's1', label: '2026-27', tenantId: 'tenant-alpha' })
  })

  it('refuses an edition for a competition or season of another tenant (404)', async () => {
    seedComp('c1', 'tenant-beta')
    seedSeason('s1', 'tenant-alpha')
    await expect(asTenant('tenant-alpha', () => createEdition(db, SESSION, { competitionId: 'c1', seasonId: 's1', label: '2026-27' })))
      .rejects.toMatchObject({ status: 404 })
    expect(created('Edition')).toEqual([])
  })

  it('creates a team and enters it into an edition', async () => {
    seedComp('c1', 'tenant-alpha')
    seedSeason('s1', 'tenant-alpha')
    const edition = await asTenant('tenant-alpha', () => createEdition(db, SESSION, { competitionId: 'c1', seasonId: 's1', label: '2026-27' }))
    seedTeam('t1', 'tenant-alpha')
    const entry = await asTenant('tenant-alpha', () => enterTeam(db, SESSION, { editionId: edition.id, teamId: 't1' }))
    expect(entry.tenantId).toBe('tenant-alpha')
    expect(created('TeamEntry')[0]).toMatchObject({ editionId: edition.id, teamId: 't1', tenantId: 'tenant-alpha' })
  })

  it('refuses a duplicate team entry with 409', async () => {
    seedComp('c1', 'tenant-alpha')
    seedSeason('s1', 'tenant-alpha')
    const edition = await asTenant('tenant-alpha', () => createEdition(db, SESSION, { competitionId: 'c1', seasonId: 's1', label: '2026-27' }))
    seedTeam('t1', 'tenant-alpha')
    rows.TeamEntry.push({ id: 'e1', editionId: edition.id, teamId: 't1', tenantId: 'tenant-alpha' })
    await expect(asTenant('tenant-alpha', () => enterTeam(db, SESSION, { editionId: edition.id, teamId: 't1' })))
      .rejects.toMatchObject({ status: 409 })
  })

  it('schedules a fixture linking two teams', async () => {
    seedComp('c1', 'tenant-alpha')
    seedSeason('s1', 'tenant-alpha')
    const edition = await asTenant('tenant-alpha', () => createEdition(db, SESSION, { competitionId: 'c1', seasonId: 's1', label: '2026-27' }))
    seedTeam('t1', 'tenant-alpha')
    seedTeam('t2', 'tenant-alpha')
    const f = await asTenant('tenant-alpha', () => scheduleFixture(db, SESSION, { editionId: edition.id, homeTeamId: 't1', awayTeamId: 't2', round: 'Group A' }))
    expect(f.tenantId).toBe('tenant-alpha')
    expect(created('Fixture')[0]).toMatchObject({ editionId: edition.id, homeTeamId: 't1', awayTeamId: 't2', status: 'SCHEDULED', tenantId: 'tenant-alpha' })
  })
})
