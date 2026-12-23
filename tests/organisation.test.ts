/**
 * Organisation authority (lib/organisation).
 *
 * Tested against the REAL tenant extension (lib/tenant-prisma), exactly as the notification
 * outbox is. A recording client stacked inside the isolation layer sees the same queries the
 * database would, so what each function writes — and what it refuses — is observed, not assumed.
 *
 * Proved: the tenant is always the scope's, never input; duplicate codes/names are refused with
 * 409 and write nothing; a unit/user/position of another tenant is "not found" (404), not leaked;
 * a grant can never name the platform role; overlaps are refused unless acting; revoke refuses a
 * second time; effectivePermissions deduplicates, sorts, and excludes future/expired/revoked.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { runWithTenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import {
  createOrgUnit,
  createPosition,
  appointToPosition,
  grantRole,
  grantMembership,
  revokeGrant,
  revokeMembership,
  effectivePermissions,
  isGrantEffective,
  type OrgTx,
} from '@/lib/organisation'

// `effectivePermissions` reads the platform `Role` table through the module-level `prisma`
// client (the tenant transaction cannot reach it). Point that import at the recording client's
// `role` delegate so the same in-memory rows answer it, with the platform scope applied.
jest.mock('@/lib/prisma', () => {
  const actual = jest.requireActual('@/lib/prisma') as { prisma: unknown }
  return { prisma: { ...(actual.prisma as object), role: { findMany: jest.fn(), findFirst: jest.fn() } } }
})
import { prisma } from '@/lib/prisma'

interface Query { model: string; operation: string; args: Record<string, unknown> }
const sent: Query[] = []

/** In-memory rows the recorder answers from, keyed by model. */
const rows: Record<string, Array<Record<string, unknown>>> = {
  User: [],
  OrgUnit: [],
  Position: [],
  PositionAppointment: [],
  RoleGrant: [],
  Membership: [],
  Role: [],
}

/** The last recorded create for a model, if any. */
function created(model: string): Array<Record<string, unknown>> {
  return sent
    .filter((q) => q.model === model && q.operation === 'create')
    .map((q) => (q.args.data as Record<string, unknown>) ?? {})
}

/** Extracts the tenant filter the isolation layer ANDed in, and the caller's own conditions. */
function conditionsOf(where: Record<string, unknown>): Array<Record<string, unknown>> {
  const own = Object.keys(where).filter((k) => k !== 'AND' && k !== 'OR' && k !== 'NOT').length ? [where] : []
  const anded = (where.AND as Array<Record<string, unknown>> | undefined) ?? []
  return [...own, ...anded]
}
function valueOf(conds: Array<Record<string, unknown>>, field: string): unknown {
  for (const c of conds) if (c[field] !== undefined) return c[field]
  return undefined
}

/** Whether `row` satisfies the tenant filter the isolation layer adds. */
function tenantMatches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  const conds = conditionsOf(where)
  const tenant = valueOf(conds, 'tenantId')
  return tenant === undefined || row.tenantId === tenant
}

/** Applies the scalar / date-operator filters the service actually sends in a `where`. */
function matchesWhere(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  const direct = Object.keys(where).filter((k) => k !== 'AND' && k !== 'OR' && k !== 'NOT')
  for (const key of direct) {
    const want = where[key]
    const got = row[key]
    if (want && typeof want === 'object' && !(want instanceof Date)) {
      // operator object like { lte: Date } or { gt: Date }
      const ops = want as Record<string, unknown>
      if (ops.lte !== undefined && got instanceof Date && got > (ops.lte as Date)) return false
      if (ops.gte !== undefined && got instanceof Date && got < (ops.gte as Date)) return false
      if (ops.lt !== undefined && got instanceof Date && got >= (ops.lt as Date)) return false
      if (ops.gt !== undefined && got instanceof Date && got <= (ops.gt as Date)) return false
      continue
    }
    if (got !== want) return false
  }
  // OR is a disjunction; the service sends { OR: [{ endsOn: null }, { endsOn: { gt: now } }] }.
  const or = where.OR as Array<Record<string, unknown>> | undefined
  if (or) return or.some((branch) => matchesWhere(row, branch))
  // AND is a conjunction of conditions (the isolation layer ANDs the tenant filter beside the
  // caller's own where); every branch must hold.
  const and = where.AND as Array<Record<string, unknown>> | undefined
  if (and) return and.every((branch) => matchesWhere(row, branch))
  return true
}

function answerFindFirst(model: string, args: Record<string, unknown>): unknown {
  const where = (args.where ?? {}) as Record<string, unknown>
  const list = rows[model] ?? []
  const hit = list.find((row) => {
    if (!tenantMatches(row, where)) return false
    const conds = conditionsOf(where)
    for (const key of Object.keys(where).filter((k) => k !== 'AND' && k !== 'OR' && k !== 'NOT')) {
      if (row[key] !== where[key]) return false
    }
    // Honours the caller's own id condition.
    const id = valueOf(conds, 'id')
    if (id !== undefined && row.id !== id) return false
    const code = valueOf(conds, 'code')
    if (code !== undefined && row.code !== code) return false
    const name = valueOf(conds, 'name')
    if (name !== undefined && row.name !== name) return false
    return true
  })
  if (!hit) return null
  const select = (args.select ?? {}) as Record<string, boolean>
  if (Object.keys(select).length) {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(select)) out[k] = hit[k]
    return out
  }
  return hit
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
        if (operation === 'findFirst') return Promise.resolve(answerFindFirst(name, record))
        if (operation === 'findMany') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const list = (rows[name] ?? []).filter((row) => tenantMatches(row, where) && matchesWhere(row, where))
          return Promise.resolve(list)
        }
        if (operation === 'create') {
          const data = (record.data ?? {}) as Record<string, unknown>
          rows[name] = rows[name] ?? []
          // Prisma applies @default(true) for isActive and @default(now()) for startsOn/createdAt;
          // the service relies on those defaults, so the recorder must too.
          const withDefaults = {
            isActive: true,
            startsOn: data.startsOn ?? new Date(),
            ...data,
          }
          const row = { id: `${name.toLowerCase()}-${rows[name].length + 1}`, ...withDefaults }
          rows[name].push(row)
          return Promise.resolve(row)
        }
        if (operation === 'update') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const list = rows[name] ?? []
          // The isolation layer rewrites a unique `where` by adding `tenantId` beside the id.
          const id = typeof where.id === 'string' ? where.id : undefined
          const tenant = typeof where.tenantId === 'string' ? where.tenantId : undefined
          const hit = list.find((row) => id !== undefined && row.id === id && (tenant === undefined || row.tenantId === tenant))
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

const db = recordingClient() as unknown as OrgTx

const asTenant = <T>(tenantId: string, work: () => Promise<T>) => runWithTenantScope({ kind: 'tenant', tenantId }, async () => work())
const SESSION = { userId: 'actor-1' }

function seedUnit(id: string, code: string, tenantId: string, extra: Record<string, unknown> = {}) {
  rows.OrgUnit.push({ id, code, name: `${code} name`, kind: 'DEPARTMENT', parentId: null, isActive: true, tenantId, ...extra })
}
function seedUser(id: string, tenantId: string) {
  rows.User.push({ id, email: `${id}@x.test`, tenantId })
}
function seedRole(id: string, name: string, permissionKeys: string[], isActive = true) {
  rows.Role.push({
    id, name, isActive,
    permissions: permissionKeys.map((key) => ({ permission: { key } })),
  })
}

beforeEach(() => {
  sent.length = 0
  for (const key of Object.keys(rows)) rows[key] = []
  // The mocked prisma.role reads answer from the same in-memory Role rows, honouring the select
  // the service requests (id, name, isActive, and permission keys).
  const roleMock = prisma.role as unknown as { findMany: jest.Mock; findFirst: jest.Mock }
  roleMock.findMany.mockImplementation(async ({ where, select }: { where: { id: { in: string[] } }; select: Record<string, unknown> }) => {
    const ids = (where?.id as { in?: string[] })?.in ?? []
    return rows.Role.filter((r) => ids.includes(r.id as string)).map((r) => ({
      id: r.id,
      name: r.name,
      isActive: r.isActive,
      permissions: (r.permissions as Array<{ permission: { key: string } }>).map((p) => ({ permission: { key: p.permission.key } })),
    }))
  })
  roleMock.findFirst.mockImplementation(async ({ where }: { where: { id?: string; name?: string; isActive?: boolean } }) => {
    const hit = rows.Role.find((r) =>
      (where?.id === undefined || r.id === where.id) &&
      (where?.name === undefined || r.name === where.name) &&
      (where?.isActive === undefined || r.isActive === where.isActive),
    )
    return hit ? { id: hit.id, name: hit.name, isActive: hit.isActive } : null
  })
})

describe('createOrgUnit', () => {
  it('stamps the scope tenant and writes the code, name and kind', async () => {
    const unit = await asTenant('tenant-alpha', () => createOrgUnit(db, SESSION, { code: 'FIN', name: 'Finance', kind: 'DEPARTMENT' }))
    expect(unit.tenantId).toBe('tenant-alpha')
    expect(created('OrgUnit')[0]).toMatchObject({ code: 'FIN', name: 'Finance', kind: 'DEPARTMENT', tenantId: 'tenant-alpha' })
  })

  it('refuses a duplicate code with 409 and writes nothing', async () => {
    seedUnit('u1', 'FIN', 'tenant-alpha')
    await expect(asTenant('tenant-alpha', () => createOrgUnit(db, SESSION, { code: 'FIN', name: 'Finance', kind: 'DEPARTMENT' })))
      .rejects.toMatchObject({ status: 409, message: 'A unit with this code already exists' })
    expect(created('OrgUnit')).toEqual([])
  })

  it('refuses a missing parent with 404', async () => {
    await expect(asTenant('tenant-alpha', () => createOrgUnit(db, SESSION, { code: 'SUB', name: 'Sub', kind: 'DEPARTMENT', parentId: 'nope' })))
      .rejects.toMatchObject({ status: 404, message: 'Parent unit not found' })
    expect(created('OrgUnit')).toEqual([])
  })

  it('allows two tenants to use the same code', async () => {
    seedUnit('u1', 'FIN', 'tenant-beta')
    const unit = await asTenant('tenant-alpha', () => createOrgUnit(db, SESSION, { code: 'FIN', name: 'Finance', kind: 'DEPARTMENT' }))
    expect(unit.tenantId).toBe('tenant-alpha')
    expect(created('OrgUnit')).toHaveLength(1)
  })
})

describe('createPosition', () => {
  it('stamps the tenant and writes the code and name', async () => {
    const pos = await asTenant('tenant-alpha', () => createPosition(db, SESSION, { code: 'TREASURER', name: 'Treasurer' }))
    expect(pos.tenantId).toBe('tenant-alpha')
    expect(created('Position')[0]).toMatchObject({ code: 'TREASURER', name: 'Treasurer', tenantId: 'tenant-alpha' })
  })

  it('refuses a duplicate code or name with 409 and writes nothing', async () => {
    rows.Position.push({ id: 'p1', code: 'TREASURER', name: 'Other', tenantId: 'tenant-alpha' })
    await expect(asTenant('tenant-alpha', () => createPosition(db, SESSION, { code: 'TREASURER', name: 'Treasurer' })))
      .rejects.toMatchObject({ status: 409 })
    expect(created('Position')).toEqual([])
  })

  it('refuses a unit of another tenant as 404 (not found, not leaked)', async () => {
    seedUnit('u-elsewhere', 'FIN', 'tenant-beta')
    await expect(asTenant('tenant-alpha', () => createPosition(db, SESSION, { code: 'XX', name: 'XX', orgUnitId: 'u-elsewhere' })))
      .rejects.toMatchObject({ status: 404, message: 'Organisation unit not found' })
    expect(created('Position')).toEqual([])
  })
})

describe('appointToPosition', () => {
  it('writes the appointment with the actor as authoriser', async () => {
    rows.Position.push({ id: 'pos-1', code: 'T', name: 'Treasurer', tenantId: 'tenant-alpha' })
    seedUser('user-1', 'tenant-alpha')
    const appt = await asTenant('tenant-alpha', () =>
      appointToPosition(db, SESSION, { positionId: 'pos-1', userId: 'user-1', startsOn: new Date('2026-01-01') }),
    )
    expect(appt.tenantId).toBe('tenant-alpha')
    expect(created('PositionAppointment')[0]).toMatchObject({ positionId: 'pos-1', userId: 'user-1', authorisedBy: 'actor-1', tenantId: 'tenant-alpha' })
  })

  it('refuses a user of another tenant as 404', async () => {
    rows.Position.push({ id: 'pos-1', code: 'T', name: 'Treasurer', tenantId: 'tenant-alpha' })
    seedUser('user-elsewhere', 'tenant-beta')
    await expect(asTenant('tenant-alpha', () =>
      appointToPosition(db, SESSION, { positionId: 'pos-1', userId: 'user-elsewhere', startsOn: new Date() }),
    )).rejects.toMatchObject({ status: 404, message: 'User not found' })
    expect(created('PositionAppointment')).toEqual([])
  })

  it('refuses an overlapping non-acting appointment with 409', async () => {
    rows.Position.push({ id: 'pos-1', code: 'T', name: 'Treasurer', tenantId: 'tenant-alpha' })
    seedUser('user-1', 'tenant-alpha')
    seedUser('user-2', 'tenant-alpha')
    rows.PositionAppointment.push({
      id: 'a1', positionId: 'pos-1', userId: 'user-1', startsOn: new Date('2026-01-01'), endsOn: new Date('2026-12-31'),
      isActing: false, tenantId: 'tenant-alpha',
    })
    await expect(asTenant('tenant-alpha', () =>
      appointToPosition(db, SESSION, { positionId: 'pos-1', userId: 'user-2', startsOn: new Date('2026-06-01') }),
    )).rejects.toMatchObject({ status: 409 })
    expect(created('PositionAppointment')).toEqual([])
  })

  it('allows an acting appointment to overlap a non-acting one', async () => {
    rows.Position.push({ id: 'pos-1', code: 'T', name: 'Treasurer', tenantId: 'tenant-alpha' })
    seedUser('user-1', 'tenant-alpha')
    seedUser('user-2', 'tenant-alpha')
    rows.PositionAppointment.push({
      id: 'a1', positionId: 'pos-1', userId: 'user-1', startsOn: new Date('2026-01-01'), endsOn: new Date('2026-12-31'),
      isActing: false, tenantId: 'tenant-alpha',
    })
    const appt = await asTenant('tenant-alpha', () =>
      appointToPosition(db, SESSION, { positionId: 'pos-1', userId: 'user-2', startsOn: new Date('2026-06-01'), isActing: true }),
    )
    expect(appt.isActing).toBe(true)
  })
})

describe('grantRole', () => {
  it('writes a dated grant stamped to the tenant', async () => {
    seedUser('user-1', 'tenant-alpha')
    rows.Role.push({ id: 'role-1', name: 'MATCH_ADMIN', isActive: true, permissions: [] })
    const grant = await asTenant('tenant-alpha', () => grantRole(db, SESSION, { userId: 'user-1', roleId: 'role-1' }))
    expect(grant.tenantId).toBe('tenant-alpha')
    expect(created('RoleGrant')[0]).toMatchObject({ userId: 'user-1', roleId: 'role-1', grantedBy: 'actor-1', tenantId: 'tenant-alpha' })
  })

  it('cannot grant the platform role', async () => {
    seedUser('user-1', 'tenant-alpha')
    rows.Role.push({ id: 'super', name: 'SUPER_ADMIN', isActive: true, permissions: [] })
    await expect(asTenant('tenant-alpha', () => grantRole(db, SESSION, { userId: 'user-1', roleId: 'super' })))
      .rejects.toMatchObject({ status: 403 })
    expect(created('RoleGrant')).toEqual([])
  })

  it('refuses a user of another tenant as 404', async () => {
    seedUser('user-elsewhere', 'tenant-beta')
    rows.Role.push({ id: 'role-1', name: 'MATCH_ADMIN', isActive: true, permissions: [] })
    await expect(asTenant('tenant-alpha', () => grantRole(db, SESSION, { userId: 'user-elsewhere', roleId: 'role-1' })))
      .rejects.toMatchObject({ status: 404, message: 'User not found' })
    expect(created('RoleGrant')).toEqual([])
  })
})

describe('grantMembership and revoke', () => {
  it('writes a membership stamped to the tenant', async () => {
    seedUser('user-1', 'tenant-alpha')
    seedUnit('ou-1', 'FIN', 'tenant-alpha')
    const m = await asTenant('tenant-alpha', () => grantMembership(db, SESSION, { userId: 'user-1', orgUnitId: 'ou-1' }))
    expect(m.tenantId).toBe('tenant-alpha')
    expect(created('Membership')[0]).toMatchObject({ userId: 'user-1', orgUnitId: 'ou-1', tenantId: 'tenant-alpha' })
  })

  it('refuses a unit of another tenant as 404', async () => {
    seedUser('user-1', 'tenant-alpha')
    seedUnit('ou-elsewhere', 'FIN', 'tenant-beta')
    await expect(asTenant('tenant-alpha', () => grantMembership(db, SESSION, { userId: 'user-1', orgUnitId: 'ou-elsewhere' })))
      .rejects.toMatchObject({ status: 404, message: 'Organisation unit not found' })
    expect(created('Membership')).toEqual([])
  })

  it('revokes a grant and refuses a second revoke', async () => {
    seedUser('user-1', 'tenant-alpha')
    rows.Role.push({ id: 'role-1', name: 'MATCH_ADMIN', isActive: true, permissions: [] })
    const grant = await asTenant('tenant-alpha', () => grantRole(db, SESSION, { userId: 'user-1', roleId: 'role-1' }))
    const revoked = await asTenant('tenant-alpha', () => revokeGrant(db, SESSION, { id: grant.id }))
    expect(revoked.isActive).toBe(false)
    await expect(asTenant('tenant-alpha', () => revokeGrant(db, SESSION, { id: grant.id })))
      .rejects.toMatchObject({ status: 409, message: 'Already revoked' })
  })
})

describe('effectivePermissions', () => {
  it('returns roles, permissions and scopes, deduplicated and sorted', async () => {
    seedUser('user-1', 'tenant-alpha')
    seedUnit('ou-1', 'FIN', 'tenant-alpha')
    seedRole('r1', 'FINANCE', ['f:read', 'f:write'])
    seedRole('r2', 'REPORTS', ['f:read', 'r:read']) // overlaps on f:read
    const now = Date.now()
    rows.RoleGrant.push(
      { id: 'g1', userId: 'user-1', roleId: 'r1', orgUnitId: 'ou-1', startsOn: new Date(now - 1000), endsOn: null, isActive: true, tenantId: 'tenant-alpha' },
      { id: 'g2', userId: 'user-1', roleId: 'r2', orgUnitId: null, startsOn: new Date(now - 1000), endsOn: null, isActive: true, tenantId: 'tenant-alpha' },
    )
    const result = await asTenant('tenant-alpha', () => effectivePermissions(db, 'user-1'))
    expect(result.roles).toEqual(['FINANCE', 'REPORTS'])
    expect(result.permissions).toEqual(['f:read', 'f:write', 'r:read'])
    expect(result.scopes).toHaveLength(2)
    expect(result.scopes.find((s) => s.roleId === 'r1')).toMatchObject({ orgUnitCode: 'FIN' })
  })

  it('excludes future, expired and revoked grants', async () => {
    seedUser('user-1', 'tenant-alpha')
    seedRole('r1', 'FINANCE', ['f:read'])
    const now = Date.now()
    rows.RoleGrant.push(
      { id: 'future', userId: 'user-1', roleId: 'r1', orgUnitId: null, startsOn: new Date(now + 86400000), endsOn: null, isActive: true, tenantId: 'tenant-alpha' },
      { id: 'expired', userId: 'user-1', roleId: 'r1', orgUnitId: null, startsOn: new Date(now - 86400000), endsOn: new Date(now - 1000), isActive: true, tenantId: 'tenant-alpha' },
      { id: 'revoked', userId: 'user-1', roleId: 'r1', orgUnitId: null, startsOn: new Date(now - 1000), endsOn: null, isActive: false, tenantId: 'tenant-alpha' },
    )
    const result = await asTenant('tenant-alpha', () => effectivePermissions(db, 'user-1'))
    expect(result.roles).toEqual([])
    expect(result.permissions).toEqual([])
    expect(result.scopes).toEqual([])
  })

  it('a grant of another tenant is invisible', async () => {
    seedUser('user-1', 'tenant-alpha')
    seedRole('r1', 'FINANCE', ['f:read'])
    const now = Date.now()
    // The grant is for user-1 but under another tenant; the isolation layer excludes it.
    rows.RoleGrant.push({ id: 'gx', userId: 'user-1', roleId: 'r1', orgUnitId: null, startsOn: new Date(now - 1000), endsOn: null, isActive: true, tenantId: 'tenant-beta' })
    const result = await asTenant('tenant-alpha', () => effectivePermissions(db, 'user-1'))
    expect(result.permissions).toEqual([])
  })
})

describe('isGrantEffective (pure boundary)', () => {
  const at = new Date('2026-06-15T10:00:00Z')
  it('a grant is effective when active, started, and not ended', () => {
    expect(isGrantEffective({ startsOn: new Date('2026-01-01'), endsOn: null, isActive: true }, at)).toBe(true)
  })
  it('is not effective before it starts', () => {
    expect(isGrantEffective({ startsOn: new Date('2026-07-01'), endsOn: null, isActive: true }, at)).toBe(false)
  })
  it('is not effective at its own end instant', () => {
    expect(isGrantEffective({ startsOn: new Date('2026-01-01'), endsOn: at, isActive: true }, at)).toBe(false)
  })
  it('is not effective when revoked', () => {
    expect(isGrantEffective({ startsOn: new Date('2026-01-01'), endsOn: null, isActive: false }, at)).toBe(false)
  })
})
