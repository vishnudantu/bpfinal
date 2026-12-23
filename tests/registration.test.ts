/**
 * Player registration and affiliation (lib/registration), against the REAL tenant extension.
 * Same recording-client harness as the scorecard and review suites.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { runWithTenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import { registerPlayer, approveRegistration, affiliate, transferPlayer, decideRegistrationEligibility, recordRegistrationAction, type RegistrationTx } from '@/lib/registration'

interface Query { model: string; operation: string; args: Record<string, unknown> }
const sent: Query[] = []
const rows: Record<string, Array<Record<string, unknown>>> = {
  PlayerRegistration: [], Affiliation: [], Person: [], Season: [], OrgUnit: [], RegistrationAction: [],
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
          return Promise.resolve(hit ? { ...hit } : null)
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

const db = recordingClient() as unknown as RegistrationTx
const asTenant = <T>(tenantId: string, work: () => Promise<T>) => runWithTenantScope({ kind: 'tenant', tenantId }, async () => work())
const SESSION = { userId: 'actor-1' }

function seedPerson(id: string, tenantId: string) { rows.Person.push({ id, fullName: `Player ${id}`, tenantId }) }
function seedSeason(id: string, tenantId: string) { rows.Season.push({ id, code: 'S', name: 'Season', category: 'U19', seasonYear: 2026, tenantId }) }
function seedUnit(id: string, tenantId: string, kind = 'CLUB') { rows.OrgUnit.push({ id, name: `Unit ${id}`, code: id.toUpperCase(), kind, tenantId }) }

beforeEach(() => {
  sent.length = 0
  for (const k of Object.keys(rows)) rows[k] = []
})

describe('player registration', () => {
  it('registers a person into a season under a club, stamped to the tenant', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedSeason('s1', 'tenant-alpha')
    seedUnit('u1', 'tenant-alpha')
    const r = await asTenant('tenant-alpha', () => registerPlayer(db, SESSION, {
      personId: 'p1', seasonId: 's1', orgUnitId: 'u1', district: 'Visakhapatnam', category: 'U19', priorRegistrationIds: ['OLD-1'],
    }))
    expect(r.tenantId).toBe('tenant-alpha')
    expect(created('PlayerRegistration')[0]).toMatchObject({ personId: 'p1', seasonId: 's1', orgUnitId: 'u1', status: 'SUBMITTED', tenantId: 'tenant-alpha' })
  })

  it('refuses a registration for a season of another tenant (404)', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedSeason('s1', 'tenant-beta')
    await expect(asTenant('tenant-alpha', () => registerPlayer(db, SESSION, { personId: 'p1', seasonId: 's1' })))
      .rejects.toMatchObject({ status: 404 })
    expect(created('PlayerRegistration')).toEqual([])
  })

  it('issues a registration number on approval', async () => {
    rows.PlayerRegistration.push({ id: 'r1', status: 'SUBMITTED', tenantId: 'tenant-alpha' })
    const approved = await asTenant('tenant-alpha', () => approveRegistration(db, SESSION, { registrationId: 'r1' }))
    expect(approved.status).toBe('APPROVED')
    expect(approved.registrationNumber).toMatch(/^REG-/)
  })

  it('refuses to approve a registration already approved (409)', async () => {
    rows.PlayerRegistration.push({ id: 'r1', status: 'APPROVED', tenantId: 'tenant-alpha' })
    await expect(asTenant('tenant-alpha', () => approveRegistration(db, SESSION, { registrationId: 'r1' })))
      .rejects.toMatchObject({ status: 409 })
  })
})

describe('affiliations', () => {
  it('records a dated affiliation between two units, stamped to the tenant', async () => {
    seedUnit('parent', 'tenant-alpha', 'DISTRICT')
    seedUnit('child', 'tenant-alpha', 'CLUB')
    const a = await asTenant('tenant-alpha', () => affiliate(db, SESSION, { parentOrgUnitId: 'parent', childOrgUnitId: 'child', applicationReference: 'APP-1' }))
    expect(a.tenantId).toBe('tenant-alpha')
    expect(created('Affiliation')[0]).toMatchObject({ parentOrgUnitId: 'parent', childOrgUnitId: 'child', status: 'PENDING', tenantId: 'tenant-alpha' })
  })

  it('refuses a unit affiliating to itself (400)', async () => {
    seedUnit('u1', 'tenant-alpha')
    await expect(asTenant('tenant-alpha', () => affiliate(db, SESSION, { parentOrgUnitId: 'u1', childOrgUnitId: 'u1' })))
      .rejects.toMatchObject({ status: 400 })
  })

  it('refuses an affiliation to a unit of another tenant (404)', async () => {
    seedUnit('parent', 'tenant-alpha')
    seedUnit('child', 'tenant-beta')
    await expect(asTenant('tenant-alpha', () => affiliate(db, SESSION, { parentOrgUnitId: 'parent', childOrgUnitId: 'child' })))
      .rejects.toMatchObject({ status: 404 })
  })
})

describe('transfers and registration eligibility', () => {
  it('records a transfer between two units, stamped to the tenant', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedUnit('from', 'tenant-alpha')
    seedUnit('to', 'tenant-alpha')
    const t = await asTenant('tenant-alpha', () => transferPlayer(db, SESSION, { personId: 'p1', fromOrgUnitId: 'from', toOrgUnitId: 'to' }))
    expect(t.tenantId).toBe('tenant-alpha')
    expect(created('PlayerTransfer')[0]).toMatchObject({ personId: 'p1', fromOrgUnitId: 'from', toOrgUnitId: 'to', status: 'PENDING', tenantId: 'tenant-alpha' })
  })

  it('refuses a transfer to the same unit (400)', async () => {
    seedPerson('p1', 'tenant-alpha')
    seedUnit('u1', 'tenant-alpha')
    await expect(asTenant('tenant-alpha', () => transferPlayer(db, SESSION, { personId: 'p1', fromOrgUnitId: 'u1', toOrgUnitId: 'u1' })))
      .rejects.toMatchObject({ status: 400 })
  })

  it('records a registration eligibility decision, stamped to the tenant and signer', async () => {
    rows.PlayerRegistration.push({ id: 'r1', tenantId: 'tenant-alpha' })
    const e = await asTenant('tenant-alpha', () => decideRegistrationEligibility(db, SESSION, { registrationId: 'r1', outcome: 'VERIFIED_ELIGIBLE' }))
    expect(e.tenantId).toBe('tenant-alpha')
    expect(created('RegistrationEligibility')[0]).toMatchObject({ registrationId: 'r1', outcome: 'VERIFIED_ELIGIBLE', checkedById: 'actor-1', tenantId: 'tenant-alpha' })
  })

  it('refuses an eligibility decision for a registration of another tenant (404)', async () => {
    rows.PlayerRegistration.push({ id: 'r1', tenantId: 'tenant-beta' })
    await expect(asTenant('tenant-alpha', () => decideRegistrationEligibility(db, SESSION, { registrationId: 'r1', outcome: 'INELIGIBLE' })))
      .rejects.toMatchObject({ status: 404 })
  })
})

describe('registration lifecycle actions', () => {
  it('records a renewal action, stamped to the tenant and actor', async () => {
    rows.PlayerRegistration.push({ id: 'r1', tenantId: 'tenant-alpha' })
    const a = await asTenant('tenant-alpha', () => recordRegistrationAction(db, SESSION, { registrationId: 'r1', action: 'RENEW', disposition: 'GRANTED' }))
    expect(a.tenantId).toBe('tenant-alpha')
    expect(created('RegistrationAction')[0]).toMatchObject({ registrationId: 'r1', action: 'RENEW', disposition: 'GRANTED', actedById: 'actor-1', tenantId: 'tenant-alpha' })
  })

  it('records an appeal with a pending disposition', async () => {
    rows.PlayerRegistration.push({ id: 'r1', tenantId: 'tenant-alpha' })
    const a = await asTenant('tenant-alpha', () => recordRegistrationAction(db, SESSION, { registrationId: 'r1', action: 'APPEAL', disposition: 'PENDING', reason: 'Disputes the rejection' }))
    expect(created('RegistrationAction')[0]).toMatchObject({ action: 'APPEAL', disposition: 'PENDING' })
    expect(a.tenantId).toBe('tenant-alpha')
  })

  it('refuses an action for a registration of another tenant (404)', async () => {
    rows.PlayerRegistration.push({ id: 'r1', tenantId: 'tenant-beta' })
    await expect(asTenant('tenant-alpha', () => recordRegistrationAction(db, SESSION, { registrationId: 'r1', action: 'SUSPEND' })))
      .rejects.toMatchObject({ status: 404 })
    expect(created('RegistrationAction')).toEqual([])
  })
})
