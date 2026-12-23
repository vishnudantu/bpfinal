import { scopeOwnAccountQuery, scopeTenantQuery, TenantAccessError } from '../src/lib/tenant-prisma'

const T = 'tenant-a'

describe('scopeOwnAccountQuery: sign-in and MFA act on one account', () => {
  const U = 'user-1'

  it('keeps the unique selector of a findUnique, update or delete and adds the account beside it', () => {
    // Same rule as for tenant-owned models: a bare AND is not a valid unique where clause.
    expect(scopeOwnAccountQuery('findUnique', { where: { id: U }, select: { tenantId: true } }, U)).toEqual({ where: { id: U }, select: { tenantId: true } })
    expect(scopeOwnAccountQuery('findUnique', { where: { email: 'a@b.c' } }, U)).toEqual({ where: { email: 'a@b.c', id: U } })
    expect(scopeOwnAccountQuery('update', { where: { id: U }, data: { lastLoginAt: 1 } }, U)).toEqual({ where: { id: U }, data: { lastLoginAt: 1 } })
    expect(scopeOwnAccountQuery('delete', { where: { id: U } }, U)).toEqual({ where: { id: U } })
  })

  it('filters a list read to that one account', () => {
    expect(scopeOwnAccountQuery('findMany', { where: { isActive: true } }, U)).toEqual({ where: { AND: [{ id: U }, { isActive: true }] } })
    expect(scopeOwnAccountQuery('count', undefined, U)).toEqual({ where: { id: U } })
  })

  it('refuses a unique read or write without a where clause, and never creates accounts', () => {
    expect(() => scopeOwnAccountQuery('findUnique', {}, U)).toThrow(/Missing where clause/)
    for (const operation of ['create', 'createMany', 'upsert']) {
      expect(() => scopeOwnAccountQuery(operation, { data: { email: 'a@b.c' } }, U)).toThrow(TenantAccessError)
    }
  })
})

describe('scopeTenantQuery: reads', () => {
  it.each(['findMany', 'findFirst', 'findFirstOrThrow', 'count', 'aggregate', 'groupBy'])(
    'adds the tenant filter to %s and keeps existing conditions',
    (operation) => {
      expect(scopeTenantQuery(operation, { where: { status: 'OPEN' } }, T)).toEqual({
        where: { AND: [{ tenantId: T }, { status: 'OPEN' }] },
      })
    },
  )

  it('filters an unconditioned read', () => {
    expect(scopeTenantQuery('findMany', {}, T)).toEqual({ where: { tenantId: T } })
    // A bare call such as count() arrives with no arguments at all.
    expect(scopeTenantQuery('count', undefined, T)).toEqual({ where: { tenantId: T } })
    expect(scopeTenantQuery('count', null, T)).toEqual({ where: { tenantId: T } })
  })

  it('keeps the unique selector of a findUnique and adds the tenant beside it', () => {
    // Prisma validates a findUnique/update/delete where as a WhereUniqueInput, which rejects a
    // bare AND: the caller's selector must stay at the top level, with the tenant ANDed in.
    expect(scopeTenantQuery('findUnique', { where: { id: 'x' } }, T)).toEqual({ where: { id: 'x', tenantId: T } })
    expect(scopeTenantQuery('findUniqueOrThrow', { where: { id: 'x' } }, T)).toEqual({ where: { id: 'x', tenantId: T } })
    const compound = { matchId_name: { matchId: 'm', name: 'n' } }
    expect(scopeTenantQuery('findUnique', { where: compound }, T)).toEqual({ where: { ...compound, tenantId: T } })
  })

  it('does not widen a where clause that already names the tenant', () => {
    const scoped = scopeTenantQuery('findUnique', { where: { id: 'x', tenantId: T } }, T)
    expect(scoped).toEqual({ where: { id: 'x', tenantId: T } })
  })

  it('refuses a unique read or write without a where clause', () => {
    for (const operation of ['findUnique', 'findUniqueOrThrow', 'update', 'delete', 'upsert']) {
      expect(() => scopeTenantQuery(operation, { data: { name: 'y' } }, T)).toThrow(/Missing where clause/)
      expect(() => scopeTenantQuery(operation, { where: 'bad' }, T)).toThrow(/Malformed where clause/)
    }
  })

  it('keeps non-where arguments (select, include, take) intact', () => {
    const scoped = scopeTenantQuery('findMany', { take: 5, select: { id: true } }, T) as Record<string, unknown>
    expect(scoped.take).toBe(5)
    expect(scoped.select).toEqual({ id: true })
  })
})

describe('scopeTenantQuery: creates', () => {
  it('stamps the tenant on create', () => {
    expect(scopeTenantQuery('create', { data: { name: 'x' } }, T)).toEqual({ data: { tenantId: T, name: 'x' } })
  })

  it('stamps every row of createMany (array form)', () => {
    const scoped = scopeTenantQuery('createMany', { data: [{ a: 1 }, { b: 2 }] }, T) as { data: Array<Record<string, unknown>> }
    expect(scoped.data).toEqual([{ tenantId: T, a: 1 }, { tenantId: T, b: 2 }])
  })

  it('stamps every row of createMany (rows form)', () => {
    const scoped = scopeTenantQuery('createMany', { data: { skipDuplicates: true, rows: [{ a: 1 }] } }, T) as { data: { rows: unknown[]; skipDuplicates: boolean } }
    expect(scoped.data.rows).toEqual([{ tenantId: T, a: 1 }])
    expect(scoped.data.skipDuplicates).toBe(true)
  })

  it('keeps a tenantId the caller set to the session tenant', () => {
    expect(scopeTenantQuery('create', { data: { tenantId: T, name: 'x' } }, T)).toEqual({ data: { tenantId: T, name: 'x' } })
  })

  it('rejects a create that names another tenant', () => {
    expect(() => scopeTenantQuery('create', { data: { tenantId: 'tenant-b' } }, T)).toThrow(TenantAccessError)
    expect(() => scopeTenantQuery('createMany', { data: [{ tenantId: 'tenant-b' }] }, T)).toThrow(TenantAccessError)
    expect(() => scopeTenantQuery('createMany', { data: { rows: [{ tenantId: 'tenant-b' }] } }, T)).toThrow(TenantAccessError)
    expect(() => scopeTenantQuery('upsert', { where: { id: 'x' }, create: { tenantId: 'tenant-b' }, update: {} }, T)).toThrow(TenantAccessError)
    expect(() => scopeTenantQuery('upsert', { where: { id: 'x' }, create: {}, update: { tenantId: 'tenant-b' } }, T)).toThrow(TenantAccessError)
  })

  it('rejects a create without data', () => {
    expect(() => scopeTenantQuery('create', {}, T)).toThrow(TenantAccessError)
  })
})

describe('scopeTenantQuery: updates and deletes', () => {
  it.each(['update', 'delete'])('constrains %s to the tenant, keeping its unique selector', (operation) => {
    // A WhereUniqueInput rejects a bare AND, so the tenant is added beside the caller's selector.
    expect(scopeTenantQuery(operation, { where: { id: 'x' }, data: { name: 'y' } }, T)).toEqual({
      where: { id: 'x', tenantId: T }, data: { name: 'y' },
    })
  })

  it('constrains an upsert to the tenant and stamps both its branches', () => {
    expect(scopeTenantQuery('upsert', { where: { id: 'x' }, create: { name: 'n' }, update: { name: 'm' } }, T)).toEqual({
      where: { id: 'x', tenantId: T }, create: { name: 'n', tenantId: T }, update: { name: 'm', tenantId: T },
    })
    // A composite selector the caller names is kept as it is, with the tenant beside it.
    const where = { tenantId_name: { tenantId: T, name: 'n' } }
    expect(scopeTenantQuery('upsert', { where, create: {}, update: {} }, T)).toEqual({
      where: { ...where, tenantId: T }, create: { tenantId: T }, update: { tenantId: T },
    })
  })

  it('constrains updateMany and stamps the tenant on the new values', () => {
    expect(scopeTenantQuery('updateMany', { where: { id: 'x' }, data: { status: 'y' } }, T)).toEqual({
      where: { AND: [{ tenantId: T }, { id: 'x' }] }, data: { tenantId: T, status: 'y' },
    })
  })

  it('constrains deleteMany without requiring data', () => {
    expect(scopeTenantQuery('deleteMany', { where: { id: 'x' } }, T)).toEqual({ where: { AND: [{ tenantId: T }, { id: 'x' }] } })
  })

  it('rejects an update whose data names another tenant', () => {
    expect(() => scopeTenantQuery('updateMany', { where: {}, data: { tenantId: 'tenant-b' } }, T)).toThrow(TenantAccessError)
  })
})

describe('scopeTenantQuery: refusal', () => {
  it('refuses an operation it does not know how to scope', () => {
    for (const operation of ['queryRaw', 'executeRaw', 'findRaw', 'aggregateRaw', 'createManyAndReturn', 'updateOne', '$queryRaw']) {
      expect(() => scopeTenantQuery(operation, {}, T)).toThrow(/Unsupported operation/)
    }
  })

  it('refuses malformed arguments', () => {
    expect(() => scopeTenantQuery('findMany', 'not-an-object', T)).toThrow(TenantAccessError)
    expect(() => scopeTenantQuery('findMany', [1, 2], T)).toThrow(TenantAccessError)
    expect(() => scopeTenantQuery('findMany', { where: 'bad' }, T)).toThrow(TenantAccessError)
  })

  it('never mutates the caller\'s arguments', () => {
    const original = { where: { id: 'x' }, data: { name: 'y' } }
    const snapshot = JSON.stringify(original)
    scopeTenantQuery('update', original, T)
    expect(JSON.stringify(original)).toBe(snapshot)
  })
})
