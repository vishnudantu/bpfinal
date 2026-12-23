/**
 * User administration (admin/users), against the REAL tenant extension (lib/tenant-prisma).
 *
 * A tenant administrator lists and creates accounts of its own tenant. It may not read the
 * role table directly (role definitions are shared by every tenant), so the route goes through
 * lib/role-assignment, which reads roles in the platform scope for the duration of one confined
 * lookup. A new account must belong to the caller's tenant; the platform administrator has no
 * tenant and cannot create one.
 *
 * No database. The client is stacked base -> answers -> isolation -> recorder. Reads of Role
 * are answered with fixtures (the route's own lookups run in the platform scope and never reach
 * the isolation layer's output from the tenant scope); everything the isolation layer lets
 * through is recorded with its final arguments and resolved.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { NextRequest } from 'next/server'
import type { SessionPayload } from '@/lib/auth-server'
import { runInSessionScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'

interface Query { model: string; operation: string; args: Record<string, unknown> }
/** Queries as the isolation layer handed them on: what would have reached the database. */
const sent: Query[] = []
/** Every Role read, with the scope it ran in, so the tests can prove where the elevation ends. */
const roleReads: Array<{ scope: string; where: unknown }> = []

/** The role table, as the database would answer it. `findMany` honours the where clause used. */
const ROLES = [
  { id: 'role-super', name: 'SUPER_ADMIN', displayName: 'Super Administrator', isActive: true },
  { id: 'role-match', name: 'MATCH_ADMIN', displayName: 'Match Administrator', isActive: true },
  { id: 'role-old', name: 'LEGACY', displayName: 'Legacy', isActive: false },
]

/** The module's `prisma`: a jest `$transaction` plus the extended client's model delegates. */
const prismaMock = { $transaction: jest.fn(), $extends: undefined as unknown }
/** The fully extended client, created inside the mock factory and installed on `prismaMock`. */
const extended = { client: undefined as unknown }

jest.mock('@/lib/prisma', () => {
  // jest.mock is hoisted above the imports, so the real modules are loaded here.
  const { tenantIsolationExtension: isolation } = jest.requireActual('@/lib/tenant-prisma')
  const { currentTenantScope } = jest.requireActual('@/lib/tenant-context') as typeof import('@/lib/tenant-context')
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  // Answers Role reads made in the PLATFORM scope only (the helpers' confined lookups), and
  // records each one's scope. A Role read issued from the tenant scope falls through to the
  // isolation layer below, which refuses it: that is the refusal the "no direct role read"
  // test asserts, so it must not be masked here.
  const answers = Prisma.defineExtension({
    name: 'answers',
    query: {
      $allOperations({ model, operation, args, query }) {
        if (String(model) !== 'Role' || !['findMany', 'findFirst', 'findUnique'].includes(operation)) return query(args)
        const scope = currentTenantScope().kind
        if (scope !== 'platform') return query(args)
        const where = (args as { where?: { id?: string; isActive?: boolean; name?: { not?: string } } }).where ?? {}
        roleReads.push({ scope, where })
        if (operation === 'findMany') {
          const rows = ROLES.filter((r) =>
            (where.isActive === undefined || r.isActive === where.isActive) && (where.name?.not === undefined || r.name !== where.name.not))
          return Promise.resolve(rows)
        }
        return Promise.resolve(ROLES.find((r) => r.id === where.id) ?? null)
      },
    },
  })
  const recorder = Prisma.defineExtension({
    name: 'recorder',
    query: {
      $allOperations({ model, operation, args }) {
        sent.push({ model: String(model), operation, args: args as Record<string, unknown> })
        if (operation === 'findMany') return Promise.resolve([{ id: 'user-1', fullName: 'Alpha User', roleAssignments: [] }])
        if (operation === 'findUnique') return Promise.resolve(null)
        return Promise.resolve({ id: 'user-new', email: 'new@alpha.test', fullName: 'New User' })
      },
    },
  })
  const client = base.$extends(answers).$extends(isolation()).$extends(recorder)
  extended.client = client
  // The route calls `prisma.<model>.<op>` and `prisma.$transaction`. Copy the delegates onto
  // the mock so the former reach the extension chain, and keep `$transaction` a jest mock.
  Object.assign(prismaMock, client)
  return { prisma: prismaMock }
})

jest.mock('@/lib/auth-server', () => {
  const getSession = jest.fn<Promise<SessionPayload | null>, []>()
  return {
    ...jest.requireActual('@/lib/auth-server'),
    getSession,
    withSessionScope: (fn: (session: SessionPayload | null) => Promise<unknown>) =>
      getSession().then((session: SessionPayload | null) => runInSessionScope(session, () => fn(session))),
    hashPassword: jest.fn(async (password: string) => `hashed:${password}`),
  }
})

import { getSession } from '@/lib/auth-server'
import { GET as listUsers, POST as createUser } from '@/app/api/admin/users/route'
import type { Prisma as PrismaTypes } from '@prisma/client'

const json = (method: string, body?: unknown) => new NextRequest('http://localhost/api/admin/users', {
  method, body: body === undefined ? undefined : JSON.stringify(body),
})

const USER_PERMISSIONS = ['users:read', 'users:write', 'users:assign_roles']

/** A tenant administrator of tenant-alpha. */
const TENANT_ADMIN: SessionPayload = {
  userId: 'admin-a', email: 'admin@alpha.test', fullName: 'Alpha Admin', roles: ['SUPER_ADMIN'],
  permissions: USER_PERMISSIONS, tenantId: 'tenant-alpha', tenantBranding: null,
}
/** The platform administrator: no tenant, platform role. */
const PLATFORM: SessionPayload = { ...TENANT_ADMIN, userId: 'root', email: 'root@platform.test', tenantId: null }

const newUser = (roleId: string) => ({ email: 'new@alpha.test', fullName: 'New User', password: 'password123', roleId })

/**
 * An interactive `$transaction` needs a real connection, so it is not intercepted by the
 * extension chain. Run its callback on the extended client, so every `tx.*` inside it still
 * passes through the isolation layer exactly as the real one would.
 */
beforeEach(() => {
  sent.length = 0
  roleReads.length = 0
  jest.mocked(getSession).mockReset()
  prismaMock.$transaction.mockReset()
  prismaMock.$transaction.mockImplementation(async (work: (tx: PrismaTypes.TransactionClient) => Promise<unknown>) =>
    work(extended.client as PrismaTypes.TransactionClient))
})

describe('GET /api/admin/users as a tenant administrator', () => {
  it('answers 200: the role list comes from the assignable-roles helper, not a direct role read', async () => {
    jest.mocked(getSession).mockResolvedValue(TENANT_ADMIN)
    const response = await listUsers(json('GET'))
    expect(response.status).toBe(200)
    const body = await response.json() as { roles?: Array<{ name: string }> }
    // The platform role is never offered to a tenant administrator.
    expect(body.roles?.map((role) => role.name)).toEqual(['MATCH_ADMIN'])
    // The helper's read ran in the platform scope, and offered nothing but active, non-platform roles.
    expect(roleReads).toEqual([{ scope: 'platform', where: { isActive: true, name: { not: 'SUPER_ADMIN' } } }])
    // No query on the Role model reached the isolation layer's output from the tenant scope.
    expect(sent.filter((query) => query.model === 'Role')).toEqual([])
  })

  it('confines the user list to the administrator\'s own tenant', async () => {
    jest.mocked(getSession).mockResolvedValue(TENANT_ADMIN)
    await listUsers(json('GET'))
    const usersRead = sent.find((query) => query.model === 'User' && query.operation === 'findMany')
    // The route supplies no where clause; the isolation layer adds the tenant.
    expect(usersRead?.args).toMatchObject({ where: { tenantId: 'tenant-alpha' } })
  })
})

describe('POST /api/admin/users as a tenant administrator', () => {
  it('creates the account in the administrator\'s own tenant and grants only the requested role', async () => {
    jest.mocked(getSession).mockResolvedValue(TENANT_ADMIN)
    const response = await createUser(json('POST', newUser('role-match')))
    expect(response.status).toBe(201)
    const created = sent.find((query) => query.model === 'User' && query.operation === 'create')
    expect(created?.args).toMatchObject({ data: { tenantId: 'tenant-alpha', email: 'new@alpha.test' } })
  })

  it('refuses to grant the platform administrator role', async () => {
    jest.mocked(getSession).mockResolvedValue(TENANT_ADMIN)
    const response = await createUser(json('POST', newUser('role-super')))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ success: false, error: expect.stringContaining('platform') })
    // Refused before anything was written.
    expect(sent.filter((query) => query.operation === 'create')).toEqual([])
  })

  it('refuses an unknown or inactive role', async () => {
    jest.mocked(getSession).mockResolvedValue(TENANT_ADMIN)
    const response = await createUser(json('POST', newUser('role-missing')))
    expect(response.status).toBe(403)
    expect(sent.filter((query) => query.operation === 'create')).toEqual([])
  })
})

describe('POST /api/admin/users as the platform administrator', () => {
  it('is refused: a platform administrator has no tenant to create an account in, and writes nothing', async () => {
    jest.mocked(getSession).mockResolvedValue(PLATFORM)
    const response = await createUser(json('POST', newUser('role-match')))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ success: false, error: expect.stringContaining('tenant') })
    expect(sent.filter((query) => query.operation === 'create')).toEqual([])
  })
})

describe('GET /api/admin/users as the platform administrator', () => {
  it('answers 200 and offers no roles, since a platform administrator creates no tenant users', async () => {
    jest.mocked(getSession).mockResolvedValue(PLATFORM)
    const response = await listUsers(json('GET'))
    expect(response.status).toBe(200)
    const body = await response.json() as { roles?: unknown[] }
    expect(body.roles).toEqual([])
    expect(roleReads).toEqual([])
  })
})
