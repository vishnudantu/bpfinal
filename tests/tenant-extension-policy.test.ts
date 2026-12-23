import { decideTenantQuery, TenantAccessError, scopeAccountQuery, scopeOwnAccountQuery } from '../src/lib/tenant-prisma'
import type { TenantScope } from '../src/lib/tenant-context'

const TENANT_A: TenantScope = { kind: 'tenant', tenantId: 'tenant-a' }
const PLATFORM: TenantScope = { kind: 'platform' }
const NONE: TenantScope = { kind: 'none' }
const USER: TenantScope = { kind: 'user', userId: 'user-1' }

/** Tables that define the platform itself rather than one tenant's data. */
const PLATFORM_TABLES = ['Role', 'Permission', 'RolePermission', 'PlatformSetting', 'Tenant']
/** Sample of tables whose rows belong to exactly one tenant. */
const SAMPLE_TENANT_TABLES = ['Request', 'Match', 'AuditEvent', 'SystemSetting', 'Venue', 'Organisation']
const ALL_OPS = ['findMany', 'findFirst', 'findUnique', 'count', 'aggregate', 'create', 'createMany', 'update', 'updateMany', 'delete', 'deleteMany', 'upsert']

describe('decideTenantQuery: tenant-owned tables', () => {
  it.each(SAMPLE_TENANT_TABLES)('restricts %s to the tenant for a tenant session', (model) => {
    for (const operation of ALL_OPS) {
      expect(decideTenantQuery(TENANT_A, model, operation, { where: { id: 'x' }, data: {} })).toEqual({ action: 'scoped' })
    }
  })

  it.each(SAMPLE_TENANT_TABLES)('refuses %s when there is no scope', (model) => {
    for (const operation of ALL_OPS) {
      expect(() => decideTenantQuery(NONE, model, operation, {})).toThrow(TenantAccessError)
      expect(() => decideTenantQuery(NONE, model, operation, {})).toThrow(/no authenticated tenant scope/)
    }
  })

  it('refuses an operation it does not know how to scope', () => {
    for (const operation of ['queryRaw', 'executeRaw', 'findRaw', 'aggregateRaw', 'createManyAndReturn', '$queryRaw']) {
      expect(() => decideTenantQuery(TENANT_A, 'Request', operation, {})).toThrow(/Unsupported operation/)
    }
  })

  it('leaves tenant-owned tables unrestricted for the platform administrator', () => {
    expect(decideTenantQuery(PLATFORM, 'Request', 'findMany', {})).toEqual({ action: 'unrestricted' })
    expect(decideTenantQuery(PLATFORM, 'Request', 'create', { data: {} })).toEqual({ action: 'unrestricted' })
  })
})

describe('decideTenantQuery: platform tables are closed to tenants', () => {
  it.each(PLATFORM_TABLES)('refuses EVERY operation on %s from a tenant session', (model) => {
    for (const operation of ALL_OPS) {
      expect(() => decideTenantQuery(TENANT_A, model, operation, {})).toThrow(TenantAccessError)
      expect(() => decideTenantQuery(TENANT_A, model, operation, {})).toThrow(/platform administrator/)
    }
  })

  it.each(PLATFORM_TABLES)('refuses %s when there is no scope', (model) => {
    expect(() => decideTenantQuery(NONE, model, 'findMany', {})).toThrow(TenantAccessError)
    expect(() => decideTenantQuery(NONE, model, 'create', { data: {} })).toThrow(TenantAccessError)
  })

  it.each(PLATFORM_TABLES)('leaves %s unrestricted for the platform administrator', (model) => {
    expect(decideTenantQuery(PLATFORM, model, 'findMany', {})).toEqual({ action: 'unrestricted' })
    expect(decideTenantQuery(PLATFORM, model, 'upsert', { where: {}, create: {}, update: {} })).toEqual({ action: 'unrestricted' })
  })
})

describe('decideTenantQuery: account tables', () => {
  it.each(['User', 'RoleAssignment'])('scopes every operation on %s through the tenant for a tenant session', (model) => {
    for (const operation of ALL_OPS) {
      expect(decideTenantQuery(TENANT_A, model, operation, { where: { id: 'x' } })).toEqual({ action: 'scoped-through-user' })
    }
  })

  it.each(['User', 'RoleAssignment'])('refuses %s when there is no scope', (model) => {
    expect(() => decideTenantQuery(NONE, model, 'findMany', {})).toThrow(TenantAccessError)
    expect(() => decideTenantQuery(NONE, model, 'update', { where: {} })).toThrow(TenantAccessError)
  })

  it.each(['User', 'RoleAssignment'])('leaves %s unrestricted for the platform administrator', (model) => {
    expect(decideTenantQuery(PLATFORM, model, 'findMany', {})).toEqual({ action: 'unrestricted' })
    expect(decideTenantQuery(PLATFORM, model, 'update', { where: {} })).toEqual({ action: 'unrestricted' })
  })
})

describe('decideTenantQuery: a proven identity without a session', () => {
  it('is restricted to its own account row', () => {
    expect(decideTenantQuery(USER, 'User', 'update', { where: { id: 'user-1' } })).toEqual({ action: 'own-account', userId: 'user-1' })
    expect(decideTenantQuery(USER, 'User', 'findUnique', { where: { id: 'user-1' } })).toEqual({ action: 'own-account', userId: 'user-1' })
  })

  it('may manage session tokens (sign-in creates them before a session exists)', () => {
    expect(decideTenantQuery(USER, 'SessionToken', 'create', { data: {} })).toEqual({ action: 'unrestricted' })
    expect(decideTenantQuery(USER, 'SessionToken', 'deleteMany', { where: {} })).toEqual({ action: 'unrestricted' })
  })

  it.each([...SAMPLE_TENANT_TABLES, ...PLATFORM_TABLES, 'RoleAssignment'])('cannot reach %s', (model) => {
    for (const operation of ['findMany', 'create', 'update', 'delete']) {
      expect(() => decideTenantQuery(USER, model, operation, {})).toThrow(TenantAccessError)
      expect(() => decideTenantQuery(USER, model, operation, {})).toThrow(/unproven identity/)
    }
  })
})

describe('decideTenantQuery: unclassified tables are closed by default', () => {
  it('refuses a model it has not classified rather than passing it through', () => {
    for (const operation of ['findMany', 'create']) {
      expect(() => decideTenantQuery(TENANT_A, 'SomethingNew', operation, {})).toThrow(/not reachable from a tenant session/)
      expect(() => decideTenantQuery(NONE, 'SomethingNew', operation, {})).toThrow(/no authenticated tenant scope/)
    }
  })
})

describe('decideTenantQuery: cross-tenant relationships', () => {
  it('refuses a nested connect to a record of another tenant', () => {
    const args = { where: { id: 'own' }, data: { requester: { connect: { id: 'x', tenantId: 'tenant-b' } } } }
    expect(() => decideTenantQuery(TENANT_A, 'Request', 'update', args)).toThrow(/tenant other than the session tenant/)
  })

  it('refuses a nested set, connectOrCreate, update, updateMany and deleteMany that name another tenant', () => {
    const nested = [
      { items: { set: [{ id: 'x', tenantId: 'tenant-b' }] } },
      { items: { connectOrCreate: [{ where: { id: 'x', tenantId: 'tenant-b' }, create: {} }] } },
      { items: { update: [{ where: { id: 'x', tenantId: 'tenant-b' }, data: {} }] } },
      { items: { updateMany: [{ where: { id: 'x', tenantId: 'tenant-b' }, data: {} }] } },
      { items: { deleteMany: [{ id: 'x', tenantId: 'tenant-b' }] } },
      { items: { create: [{ note: 'a', tenantId: 'tenant-b' }] } },
    ]
    for (const data of nested) {
      expect(() => decideTenantQuery(TENANT_A, 'Request', 'update', { where: { id: 'own' }, data })).toThrow(/tenant other than the session tenant/)
    }
  })

  it('refuses a nested write on a create that names another tenant', () => {
    // A create carries its nested writes on the argument itself, not under `data`.
    const nested = [
      { items: { create: [{ note: 'a', tenantId: 'tenant-b' }] } },
      { items: { create: { note: 'a', tenantId: 'tenant-b' } } },
      { requester: { connect: { id: 'x', tenantId: 'tenant-b' } } },
      { venue: { connectOrCreate: { where: { tenantId_name: { tenantId: 'tenant-b', name: 'v' } }, create: {} } } },
      { items: { create: [{ note: 'a', requester: { connect: { id: 'x', tenantId: 'tenant-b' } } }] } },
      { items: { update: [{ where: { id: 'x', tenantId: 'tenant-b' }, data: {} }] } },
      { items: { deleteMany: [{ id: 'x', tenantId: 'tenant-b' }] } },
    ]
    for (const args of nested) {
      expect(() => decideTenantQuery(TENANT_A, 'Request', 'create', args)).toThrow(/tenant other than the session tenant/)
      // An upsert's create branch has exactly the same shape as a create argument.
      expect(() => decideTenantQuery(TENANT_A, 'Request', 'upsert', { where: { id: 'own' }, update: {}, create: args })).toThrow(/tenant other than the session tenant/)
    }
  })

  it('refuses a write that is nested too deeply to be checked, rather than letting it through', () => {
    let payload: Record<string, unknown> = { note: 'x' }
    for (let level = 0; level < 40; level += 1) payload = { items: { create: [payload] } }
    expect(() => decideTenantQuery(TENANT_A, 'Request', 'create', payload)).toThrow(/nested too deeply/)
    // A create that is merely well nested is unaffected.
    let normal: Record<string, unknown> = { note: 'x' }
    for (let level = 0; level < 5; level += 1) normal = { items: { create: [normal] } }
    expect(decideTenantQuery(TENANT_A, 'Request', 'create', normal)).toEqual({ action: 'scoped' })
  })

  it('does not reject a write that names only the session tenant at any depth', () => {
    const args = {
      note: 'a', tenantId: 'tenant-a', include: { items: { where: { note: 'a' } } },
      items: { create: [{ note: 'b', tenantId: 'tenant-a', requester: { connect: { id: 'x', tenantId: 'tenant-a' } } }] },
    }
    expect(decideTenantQuery(TENANT_A, 'Request', 'create', args)).toEqual({ action: 'scoped' })
    expect(decideTenantQuery(TENANT_A, 'Request', 'createMany', { data: [{ note: 'b', tenantId: 'tenant-a' }] })).toEqual({ action: 'scoped' })
  })

  it('accepts a nested write that names only the session tenant', () => {
    const args = { where: { id: 'own' }, data: { items: { connect: { id: 'x', tenantId: 'tenant-a' } } } }
    expect(decideTenantQuery(TENANT_A, 'Request', 'update', args)).toEqual({ action: 'scoped' })
    expect(decideTenantQuery(TENANT_A, 'Request', 'create', { items: { create: [{ note: 'a', tenantId: 'tenant-a' }] } })).toEqual({ action: 'scoped' })
  })

  it('leaves the platform administrator unrestricted', () => {
    const args = { where: { id: 'x' }, data: { requester: { connect: { id: 'y', tenantId: 'tenant-b' } } } }
    expect(decideTenantQuery(PLATFORM, 'Request', 'update', args)).toEqual({ action: 'unrestricted' })
  })
})

describe('scopeOwnAccountQuery', () => {
  it('constrains a read and an update to the one account', () => {
    // A WhereUniqueInput rejects a bare AND, so the account id replaces whatever id the caller
    // named: a read of someone else's account becomes a read of the proven account only.
    expect(scopeOwnAccountQuery('findUnique', { where: { id: 'someone-else' }, select: { id: true } }, 'user-1')).toEqual({
      where: { id: 'user-1' }, select: { id: true },
    })
    expect(scopeOwnAccountQuery('update', { where: { id: 'user-1' }, data: { lastLoginAt: 1 } }, 'user-1')).toEqual({
      where: { id: 'user-1' }, data: { lastLoginAt: 1 },
    })
    // A selector other than id is kept, with the account added beside it.
    expect(scopeOwnAccountQuery('findUnique', { where: { email: 'a@b.c' } }, 'user-1')).toEqual({ where: { email: 'a@b.c', id: 'user-1' } })
  })

  it('refuses to create accounts', () => {
    expect(() => scopeOwnAccountQuery('create', { data: {} }, 'user-1')).toThrow(/cannot create accounts/)
    expect(() => scopeOwnAccountQuery('upsert', { where: {}, create: {}, update: {} }, 'user-1')).toThrow(/cannot create accounts/)
  })
})

describe('scopeAccountQuery', () => {
  it('restricts User through its own tenant column and keeps the caller conditions', () => {
    expect(scopeAccountQuery('updateMany', { where: { isActive: true }, data: { isActive: false } }, 'User', 'tenant-a')).toEqual({
      where: { AND: [{ tenantId: 'tenant-a' }, { isActive: true }] }, data: { tenantId: 'tenant-a', isActive: false },
    })
  })

  it('restricts RoleAssignment through the user it is granted to', () => {
    expect(scopeAccountQuery('updateMany', { where: { userId: 'u', scope: 'GLOBAL' }, data: { isActive: false } }, 'RoleAssignment', 'tenant-a')).toEqual({
      where: { AND: [{ user: { tenantId: 'tenant-a' } }, { userId: 'u', scope: 'GLOBAL' }] }, data: { isActive: false },
    })
    expect(scopeAccountQuery('deleteMany', {}, 'RoleAssignment', 'tenant-a')).toEqual({ where: { user: { tenantId: 'tenant-a' } } })
  })

  it('passes a role-grant create to the route, which verifies the user and the role', () => {
    const create = { data: { userId: 'u', roleId: 'r' } }
    expect(scopeAccountQuery('create', create, 'RoleAssignment', 'tenant-a')).toEqual(create)
  })
})
