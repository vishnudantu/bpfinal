import { listAssignableRoles, requireGrantableRole, RoleNotGrantableError, type RoleReader } from '@/lib/role-assignment'
import { currentTenantScope, runWithTenantScope } from '@/lib/tenant-context'

type RoleRow = { id: string; name: string; displayName: string; isActive?: boolean }

/** An in-memory Role table. `findMany` honours the where clause this module uses. */
function fakeRoles(initial: RoleRow[]) {
  // Like the real table, a row always carries isActive (default true).
  const rows = initial.map((r) => ({ isActive: true, ...r }))
  const findMany = async ({ where }: { where: { isActive?: boolean; name?: { not?: string } } }) =>
    rows.filter((r) => (where.isActive === undefined || r.isActive === where.isActive) && (where.name?.not === undefined || r.name !== where.name.not))
  const findFirst = async ({ where }: { where: { id?: string } }) => rows.find((r) => r.id === where.id) ?? null
  // Records the scope each read actually ran in, so the tests can prove where the elevation ends.
  const scopes: Array<string> = []
  const scoped = <T extends (...args: never[]) => Promise<unknown>>(read: T) =>
    (...args: Parameters<T>) => { scopes.push(currentTenantScope().kind); return read(...args) }
  const role = { findMany: jest.fn(scoped(findMany)), findFirst: jest.fn(scoped(findFirst)) }
  const db = { role } as unknown as RoleReader
  return { db, role, scopes }
}

const ROLES: RoleRow[] = [
  { id: 'r-super', name: 'SUPER_ADMIN', displayName: 'Super Administrator' },
  { id: 'r-match', name: 'MATCH_ADMIN', displayName: 'Match Administrator' },
  { id: 'r-ops', name: 'OPERATOR', displayName: 'Operator' },
  { id: 'r-old', name: 'LEGACY', displayName: 'Legacy', isActive: false },
]
const A = { kind: 'tenant', tenantId: 'tenant-a' } as const
const PLATFORM = { kind: 'platform' } as const
const NONE = { kind: 'none' } as const

describe('listAssignableRoles', () => {
  it('offers a tenant session every active role except the platform role', async () => {
    const { db } = fakeRoles(ROLES)
    const offered = await runWithTenantScope(A, () => listAssignableRoles(db))
    expect(offered.map((r) => r.name).sort()).toEqual(['MATCH_ADMIN', 'OPERATOR'])
  })

  it('offers nothing outside a tenant session', async () => {
    const { db, role } = fakeRoles(ROLES)
    expect(await runWithTenantScope(PLATFORM, () => listAssignableRoles(db))).toEqual([])
    expect(await runWithTenantScope(NONE, () => listAssignableRoles(db))).toEqual([])
    expect(await listAssignableRoles(db)).toEqual([])
    expect(role.findMany).not.toHaveBeenCalled()
  })
})

describe('requireGrantableRole', () => {
  it('lets a tenant session grant an ordinary active role', async () => {
    const { db } = fakeRoles(ROLES)
    await runWithTenantScope(A, () => expect(requireGrantableRole(db, 'r-match')).resolves.toBeUndefined())
  })

  it('refuses when a tenant session grants the platform administrator role', async () => {
    const { db } = fakeRoles(ROLES)
    const attempt = () => runWithTenantScope(A, () => requireGrantableRole(db, 'r-super'))
    await expect(attempt()).rejects.toBeInstanceOf(RoleNotGrantableError)
    await expect(attempt()).rejects.toMatchObject({ status: 403 })
  })

  it('refuses an inactive or unknown role', async () => {
    const { db } = fakeRoles(ROLES)
    await expect(runWithTenantScope(A, () => requireGrantableRole(db, 'r-old'))).rejects.toMatchObject({ status: 403 })
    await expect(runWithTenantScope(A, () => requireGrantableRole(db, 'missing'))).rejects.toMatchObject({ status: 403 })
  })

  it('refuses without a proven identity', async () => {
    const { db } = fakeRoles(ROLES)
    await expect(runWithTenantScope(NONE, () => requireGrantableRole(db, 'r-match'))).rejects.toMatchObject({ status: 403 })
    await expect(requireGrantableRole(db, 'r-match')).rejects.toBeInstanceOf(RoleNotGrantableError)
  })

  it('leaves the platform administrator unrestricted, even for the platform role', async () => {
    const { db, role } = fakeRoles(ROLES)
    await runWithTenantScope(PLATFORM, async () => {
      await expect(requireGrantableRole(db, `r-super`)).resolves.toBeUndefined()
      await expect(requireGrantableRole(db, 'r-anything')).resolves.toBeUndefined()
    })
    expect(role.findFirst).not.toHaveBeenCalled()
  })
})

describe('where the role read runs', () => {
  it('reads role definitions in the platform scope only for the duration of the one lookup', async () => {
    const { db, scopes } = fakeRoles(ROLES)
    await runWithTenantScope(A, async () => {
      expect(currentTenantScope()).toEqual(A)
      await listAssignableRoles(db)
      expect(currentTenantScope()).toEqual(A)
      await requireGrantableRole(db, 'r-match')
      expect(currentTenantScope()).toEqual(A)
    })
    // Both lookups ran as the platform; the caller's own scope was untouched before and after.
    expect(scopes).toEqual(['platform', 'platform'])
  })

  it('performs no platform read at all when the session is the platform administrator', async () => {
    const { db, role, scopes } = fakeRoles(ROLES)
    await runWithTenantScope(PLATFORM, () => requireGrantableRole(db, 'r-super'))
    expect(role.findFirst).not.toHaveBeenCalled()
    expect(scopes).toEqual([])
  })
})
