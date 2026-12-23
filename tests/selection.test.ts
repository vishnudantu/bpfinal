/**
 * The U19 selection pilot (lib/selection).
 *
 * Tested against the REAL tenant extension, like the organisation suite. A recording client
 * stacked inside the isolation layer sees the queries the database would, so each write and
 * refusal is observed, not assumed. In-memory rows answer findFirst/findMany and honour the
 * tenant filter and the service's date/status filters.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { runWithTenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import {
  registerPerson,
  createSeason,
  submitNomination,
  recordEligibility,
  recordAssessment,
  declareRecusal,
  signSelection,
  receiveSquad,
  publishedSquad,
  type SelectionTx,
} from '@/lib/selection'

interface Query { model: string; operation: string; args: Record<string, unknown> }
const sent: Query[] = []
const rows: Record<string, Array<Record<string, unknown>>> = {
  Person: [], Season: [], Nomination: [], EligibilityCheck: [], Assessment: [], Recusal: [],
  Selection: [], Squad: [], SquadMember: [], SquadHandover: [], User: [],
}

function created(model: string): Array<Record<string, unknown>> {
  return sent.filter((q) => q.model === model && q.operation === 'create').map((q) => (q.args.data as Record<string, unknown>) ?? {})
}

function conditionsOf(where: Record<string, unknown>): Array<Record<string, unknown>> {
  const own = Object.keys(where).filter((k) => k !== 'AND' && k !== 'OR' && k !== 'NOT').length ? [where] : []
  const anded = (where.AND as Array<Record<string, unknown>> | undefined) ?? []
  return [...own, ...anded]
}
function valueOf(conds: Array<Record<string, unknown>>, field: string): unknown {
  for (const c of conds) if (c[field] !== undefined) return c[field]
  return undefined
}
function tenantMatches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  const tenant = valueOf(conditionsOf(where), 'tenantId')
  return tenant === undefined || row.tenantId === tenant
}
function scalarMatch(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  for (const key of Object.keys(where)) {
    if (key === 'AND' || key === 'OR' || key === 'NOT') continue
    const want = where[key]
    const got = row[key]
    if (want && typeof want === 'object' && !(want instanceof Date)) {
      if ((want as Record<string, unknown>).in !== undefined) {
        if (!((want as Record<string, unknown>).in as string[]).includes(got as string)) return false
        continue
      }
      continue
    }
    if (got !== want) return false
  }
  const or = where.OR as Array<Record<string, unknown>> | undefined
  if (or) return or.some((b) => scalarMatch(row, b))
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
          const include = (record.include ?? {}) as Record<string, unknown>
          const out: Record<string, unknown> = { ...hit }
          for (const k of Object.keys(include)) {
            const spec = include[k] as Record<string, unknown> | boolean
            if (k === 'season') out[k] = (rows.Season ?? []).find((r) => r.id === hit.seasonId) ?? null
            else if (k === 'members') {
              const memberRows = (rows.SquadMember ?? []).filter((r) => r.squadId === hit.id)
              out[k] = memberRows.map((m) => {
                const innerSelect = (spec as { select?: Record<string, boolean> }).select ?? {}
                const mapped: Record<string, unknown> = { ...m }
                if (innerSelect.person !== undefined || (spec as Record<string, unknown>).include) {
                  mapped.person = (rows.Person ?? []).find((r) => r.id === m.personId) ?? null
                }
                return mapped
              })
            } else out[k] = hit[k]
          }
          return Promise.resolve(out)
        }
        if (operation === 'findMany') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const list = (rows[name] ?? []).filter((row) => tenantMatches(row, where) && scalarMatch(row, where))
          return Promise.resolve(list)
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
          const hit = (rows[name] ?? []).find((row) => row.id === where.id)
          if (!hit) return Promise.reject(new Error('update: not found'))
          Object.assign(hit, record.data as Record<string, unknown>)
          return Promise.resolve(hit)
        }
        return Promise.resolve({ count: 0 })
      },
    },
  })
  return base.$extends(tenantIsolationExtension()).$extends(recorder)
}

const db = recordingClient() as unknown as SelectionTx
const asTenant = <T>(tenantId: string, work: () => Promise<T>) => runWithTenantScope({ kind: 'tenant', tenantId }, async () => work())
const SESSION = { userId: 'actor-1' }

function seedPerson(id: string, tenantId: string, extra: Record<string, unknown> = {}) {
  rows.Person.push({ id, fullName: `${id} person`, nameVariants: [], playingRoles: [], tenantId, ...extra })
}
function seedSeason(id: string, tenantId: string, extra: Record<string, unknown> = {}) {
  rows.Season.push({ id, code: `S-${id}`, name: 'Season', category: 'U19', seasonYear: 2026, isActive: true, tenantId, ...extra })
}
function seedEligible(id: string, seasonId: string, personId: string, tenantId: string) {
  rows.Nomination.push({ id, personId, seasonId, district: 'D', status: 'ELIGIBLE', tenantId })
}

beforeEach(() => {
  sent.length = 0
  for (const k of Object.keys(rows)) rows[k] = []
})

describe('registerPerson', () => {
  it('stamps the tenant and stores the person', async () => {
    const p = await asTenant('tenant-alpha', () => registerPerson(db, SESSION, { fullName: 'A Player', homeDistrict: 'Visakhapatnam' }))
    expect(p.tenantId).toBe('tenant-alpha')
    expect(created('Person')[0]).toMatchObject({ fullName: 'A Player', tenantId: 'tenant-alpha' })
  })

  it('does not require a login', async () => {
    const p = await asTenant('tenant-alpha', () => registerPerson(db, SESSION, { fullName: 'No Login' }))
    expect(p.userId).toBeUndefined()
  })
})

describe('submitNomination', () => {
  it('writes a nomination stamped to the tenant', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedSeason('s1', 'tenant-alpha')
    const n = await asTenant('tenant-alpha', () => submitNomination(db, SESSION, { personId: 'p1', seasonId: 's1', district: 'D1' }))
    expect(n.tenantId).toBe('tenant-alpha')
    expect(created('Nomination')[0]).toMatchObject({ personId: 'p1', seasonId: 's1', district: 'D1', status: 'SUBMITTED', tenantId: 'tenant-alpha' })
  })

  it('refuses a person of another tenant as 404 (not leaked)', async () => {
    seedPerson('p-elsewhere', 'tenant-beta')
    seedSeason('s1', 'tenant-alpha')
    await expect(asTenant('tenant-alpha', () => submitNomination(db, SESSION, { personId: 'p-elsewhere', seasonId: 's1', district: 'D1' })))
      .rejects.toMatchObject({ status: 404, message: 'Person not found' })
    expect(created('Nomination')).toEqual([])
  })

  it('refuses a duplicate nomination from the same district', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedSeason('s1', 'tenant-alpha')
    rows.Nomination.push({ id: 'n1', personId: 'p1', seasonId: 's1', district: 'D1', status: 'SUBMITTED', tenantId: 'tenant-alpha' })
    await expect(asTenant('tenant-alpha', () => submitNomination(db, SESSION, { personId: 'p1', seasonId: 's1', district: 'D1' })))
      .rejects.toMatchObject({ status: 409 })
    expect(created('Nomination')).toEqual([])
  })
})

describe('recordEligibility', () => {
  it('records a check and marks the nomination eligible', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedSeason('s1', 'tenant-alpha')
    rows.Nomination.push({ id: 'n1', personId: 'p1', seasonId: 's1', district: 'D1', status: 'SUBMITTED', tenantId: 'tenant-alpha' })
    const check = await asTenant('tenant-alpha', () => recordEligibility(db, SESSION, { nominationId: 'n1', outcome: 'VERIFIED_ELIGIBLE' }))
    expect(check.tenantId).toBe('tenant-alpha')
    expect(created('EligibilityCheck')[0]).toMatchObject({ nominationId: 'n1', outcome: 'VERIFIED_ELIGIBLE', tenantId: 'tenant-alpha' })
    expect(rows.Nomination[0].status).toBe('ELIGIBLE')
  })

  it('an unreadable proof keeps the nomination under review', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedSeason('s1', 'tenant-alpha')
    rows.Nomination.push({ id: 'n1', personId: 'p1', seasonId: 's1', district: 'D1', status: 'SUBMITTED', tenantId: 'tenant-alpha' })
    await asTenant('tenant-alpha', () => recordEligibility(db, SESSION, { nominationId: 'n1', outcome: 'PROOF_UNREADABLE' }))
    expect(rows.Nomination[0].status).toBe('UNDER_REVIEW')
  })

  it('a prior decision stays: a new check is a new row', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedSeason('s1', 'tenant-alpha')
    rows.Nomination.push({ id: 'n1', personId: 'p1', seasonId: 's1', district: 'D1', status: 'SUBMITTED', tenantId: 'tenant-alpha' })
    await asTenant('tenant-alpha', () => recordEligibility(db, SESSION, { nominationId: 'n1', outcome: 'PROOF_UNREADABLE' }))
    await asTenant('tenant-alpha', () => recordEligibility(db, SESSION, { nominationId: 'n1', outcome: 'VERIFIED_ELIGIBLE' }))
    expect(created('EligibilityCheck')).toHaveLength(2)
    expect(created('EligibilityCheck')[0].outcome).toBe('PROOF_UNREADABLE')
  })
})

describe('recordAssessment', () => {
  it('writes an independent assessment', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedSeason('s1', 'tenant-alpha')
    rows.Nomination.push({ id: 'n1', personId: 'p1', seasonId: 's1', district: 'D1', status: 'ELIGIBLE', tenantId: 'tenant-alpha' })
    const a = await asTenant('tenant-alpha', () => recordAssessment(db, SESSION, { nominationId: 'n1', assessorId: 'actor-2' }))
    expect(a.tenantId).toBe('tenant-alpha')
    expect(created('Assessment')[0]).toMatchObject({ nominationId: 'n1', tenantId: 'tenant-alpha' })
  })
})

describe('declareRecusal', () => {
  it('records a conflict', async () => {
    seedPerson('p1', 'tenant-alpha')
    const r = await asTenant('tenant-alpha', () => declareRecusal(db, SESSION, { personId: 'p1', reason: 'Relative' }))
    expect(r.tenantId).toBe('tenant-alpha')
    expect(created('Recusal')[0]).toMatchObject({ personId: 'p1', selectorId: 'actor-1', tenantId: 'tenant-alpha' })
  })
})

describe('signSelection', () => {
  it('signs a selection and publishes a squad revision', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedPerson('p2', 'tenant-alpha')
    seedSeason('s1', 'tenant-alpha')
    seedEligible('n1', 's1', 'p1', 'tenant-alpha')
    seedEligible('n2', 's1', 'p2', 'tenant-alpha')
    const { selection, squad } = await asTenant('tenant-alpha', () =>
      signSelection(db, SESSION, { seasonId: 's1', members: [{ personId: 'p1', role: 'SELECTED' }, { personId: 'p2', role: 'RESERVE' }] }),
    )
    expect(selection.tenantId).toBe('tenant-alpha')
    expect(squad.revision).toBe(1)
    expect(created('SquadMember')).toHaveLength(2)
  })

  it('refuses a selector who recused themselves for a player', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedPerson('p2', 'tenant-alpha')
    seedSeason('s1', 'tenant-alpha')
    seedEligible('n1', 's1', 'p1', 'tenant-alpha')
    seedEligible('n2', 's1', 'p2', 'tenant-alpha')
    rows.Recusal.push({ id: 'r1', personId: 'p1', selectorId: 'actor-1', tenantId: 'tenant-alpha' })
    await expect(asTenant('tenant-alpha', () =>
      signSelection(db, SESSION, { seasonId: 's1', members: [{ personId: 'p1', role: 'SELECTED' }] }),
    )).rejects.toMatchObject({ status: 403 })
    expect(created('Selection')).toEqual([])
  })

  it('refuses a selection that includes an ineligible player', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedPerson('p2', 'tenant-alpha')
    seedSeason('s1', 'tenant-alpha')
    seedEligible('n1', 's1', 'p1', 'tenant-alpha')
    // p2 has no eligible nomination
    await expect(asTenant('tenant-alpha', () =>
      signSelection(db, SESSION, { seasonId: 's1', members: [{ personId: 'p1', role: 'SELECTED' }, { personId: 'p2', role: 'SELECTED' }] }),
    )).rejects.toMatchObject({ status: 409 })
    expect(created('Selection')).toEqual([])
  })

  it('a second sign creates revision 2, not an overwrite', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedSeason('s1', 'tenant-alpha')
    seedEligible('n1', 's1', 'p1', 'tenant-alpha')
    await asTenant('tenant-alpha', () => signSelection(db, SESSION, { seasonId: 's1', members: [{ personId: 'p1', role: 'SELECTED' }] }))
    const { squad } = await asTenant('tenant-alpha', () => signSelection(db, SESSION, { seasonId: 's1', members: [{ personId: 'p1', role: 'SELECTED' }] }))
    expect(squad.revision).toBe(2)
    expect(created('Squad')).toHaveLength(2)
  })
})

describe('receiveSquad and publishedSquad', () => {
  it('records handover and projects only approved fields', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedSeason('s1', 'tenant-alpha')
    seedEligible('n1', 's1', 'p1', 'tenant-alpha')
    const { squad } = await asTenant('tenant-alpha', () => signSelection(db, SESSION, { seasonId: 's1', members: [{ personId: 'p1', role: 'SELECTED' }] }))

    const handover = await asTenant('tenant-alpha', () => receiveSquad(db, SESSION, { squadId: squad.id }))
    expect(handover.tenantId).toBe('tenant-alpha')
    expect(created('SquadHandover')[0]).toMatchObject({ squadId: squad.id, managerId: 'actor-1' })

    const projection = await asTenant('tenant-alpha', () => publishedSquad(db, squad.id))
    expect(projection.members).toHaveLength(1)
    const personJson = JSON.stringify(projection.members[0].person)
    expect(personJson).not.toContain('dateOfBirth')
    expect(personJson).not.toContain('contactPermissions')
    expect(projection.seasonCode).toBe('S-s1')
  })
})
