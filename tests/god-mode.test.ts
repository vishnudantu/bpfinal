import type { Prisma, SystemSetting } from '@prisma/client'
import { ApiError } from '@/lib/api-core'
import { godModeUser, setGodMode, type SettingStore } from '@/lib/god-mode'
import { runWithTenantScope } from '@/lib/tenant-context'

const KEY = 'approvals.god_mode_user_id'
const A = { kind: 'tenant', tenantId: 'tenant-a' } as const
const B = { kind: 'tenant', tenantId: 'tenant-b' } as const
const PLATFORM = { kind: 'platform' } as const
const NONE = { kind: 'none' } as const

/** The tenant-keyed selector every read and write must use, read from real Prisma arguments. */
function keyOf(where: Prisma.SystemSettingWhereInput | undefined): { tenantId: string; key: string } {
  const compound = (where as { tenantId_key?: { tenantId: string; key: string } } | undefined)?.tenantId_key
  if (!compound) throw new Error('query was not keyed by (tenantId, key)')
  return compound
}

/** An in-memory SystemSetting table keyed by (tenantId, key), as the real one is unique. */
function fakeSettings() {
  const rows = new Map<string, string>()
  const store = (key: { tenantId: string; key: string }) => `${key.tenantId}|${key.key}`
  const db: SettingStore = {
    systemSetting: {
      findUnique: async ({ where }: Prisma.SystemSettingFindUniqueArgs) => {
        const id = store(keyOf(where))
        const value = rows.get(id)
        return value === undefined ? null : { value }
      },
      upsert: async ({ where, create }: Prisma.SystemSettingUpsertArgs) => {
        const id = store(keyOf(where))
        const value = (create as { value: string }).value
        rows.set(id, value)
        return { id, tenantId: create.tenantId ?? '', key: create.key, value } as SystemSetting
      },
      deleteMany: async ({ where }: Prisma.SystemSettingDeleteManyArgs) => {
        const id = store(keyOf(where))
        const value = (where as { value?: string }).value
        if (rows.get(id) !== value) return { count: 0 }
        rows.delete(id)
        return { count: 1 }
      },
    },
  }
  return { db, rows }
}

describe('GOD Mode', () => {
  it('has no designated account outside a tenant scope', async () => {
    const { db } = fakeSettings()
    expect(await godModeUser(db)).toBeUndefined()
    await runWithTenantScope(PLATFORM, () => godModeUser(db)).then((v) => expect(v).toBeUndefined())
    await runWithTenantScope(NONE, () => godModeUser(db)).then((v) => expect(v).toBeUndefined())
  })

  it('refuses to designate an account outside a tenant scope', async () => {
    const { db } = fakeSettings()
    // No identity at all.
    await expect(setGodMode(db, 'a', true)).rejects.toThrow(ApiError)
    await expect(setGodMode(db, 'a', true)).rejects.toMatchObject({ status: 403 })
    // The platform administrator has no tenant of its own and did not name one.
    await runWithTenantScope(PLATFORM, () => expect(setGodMode(db, 'a', true)).rejects.toMatchObject({ status: 400 }))
    expect(await runWithTenantScope(B, () => godModeUser(db))).toBeUndefined()
  })

  it('grants one account and requires revocation before granting another', async () => {
    const { db } = fakeSettings()
    await runWithTenantScope(A, async () => {
      expect(await godModeUser(db)).toBeUndefined()
      await setGodMode(db, 'a', true)
      await setGodMode(db, 'b', false)
      await expect(setGodMode(db, 'b', true)).rejects.toThrow(/Disable GOD Mode/)
      expect(await godModeUser(db)).toBe('a')
      await setGodMode(db, 'a', false)
      expect(await godModeUser(db)).toBeUndefined()
      await setGodMode(db, 'b', true)
      expect(await godModeUser(db)).toBe('b')
    })
  })

  it('is isolated per tenant: a designation in one tenant is invisible and unchangeable from another', async () => {
    const { db } = fakeSettings()
    await runWithTenantScope(A, () => setGodMode(db, 'a-user', true))
    await runWithTenantScope(B, async () => {
      expect(await godModeUser(db)).toBeUndefined()
      // Revoking the other tenant's account from here must affect nothing.
      await setGodMode(db, 'a-user', false)
    })
    expect(await runWithTenantScope(A, () => godModeUser(db))).toBe('a-user')
    await runWithTenantScope(B, () => setGodMode(db, 'b-user', true))
    expect(await runWithTenantScope(A, () => godModeUser(db))).toBe('a-user')
  })

  it('keys every read and write by the session tenant and the setting key', async () => {
    // Record exactly what arrived, including a missing where clause (which must then fail keyOf).
    const seen: Array<Prisma.SystemSettingWhereInput | undefined> = []
    const spy: SettingStore = {
      systemSetting: {
        findUnique: async ({ where }: Prisma.SystemSettingFindUniqueArgs) => { seen.push(where); return null },
        upsert: async ({ where }: Prisma.SystemSettingUpsertArgs) => { seen.push(where); return {} as SystemSetting },
        deleteMany: async ({ where }: Prisma.SystemSettingDeleteManyArgs) => { seen.push(where); return { count: 0 } },
      },
    }
    await runWithTenantScope(A, async () => { await setGodMode(spy, 'a', true); await godModeUser(spy); await setGodMode(spy, 'a', false) })
    expect(seen.length).toBeGreaterThan(0)
    for (const where of seen) {
      expect(keyOf(where)).toEqual({ tenantId: 'tenant-a', key: KEY })
    }
  })
})

describe('GOD Mode: the platform administrator acts on a tenant through the user it manages', () => {
  it('has no designation of its own, so it must name the tenant of the user being managed', async () => {
    const { db } = fakeSettings()
    await expect(runWithTenantScope(PLATFORM, () => setGodMode(db, 'a', true))).rejects.toMatchObject({ status: 400 })
    expect(await runWithTenantScope(PLATFORM, () => godModeUser(db))).toBeUndefined()
  })

  it('reads and writes the managed user\'s tenant when that tenant is supplied', async () => {
    const { db } = fakeSettings()
    await runWithTenantScope(PLATFORM, () => setGodMode(db, 'a-user', true, 'tenant-a'))
    expect(await runWithTenantScope(PLATFORM, () => godModeUser(db, 'tenant-a'))).toBe('a-user')
    expect(await runWithTenantScope(A, () => godModeUser(db))).toBe('a-user')
    // The other tenant is untouched.
    expect(await runWithTenantScope(PLATFORM, () => godModeUser(db, 'tenant-b'))).toBeUndefined()
    await runWithTenantScope(PLATFORM, () => setGodMode(db, 'a-user', false, 'tenant-a'))
    expect(await runWithTenantScope(A, () => godModeUser(db))).toBeUndefined()
  })

  it('never lets a tenant session choose the tenant by supplying it', async () => {
    const { db } = fakeSettings()
    // Tenant A passes tenant B explicitly. The session tenant always wins, so this designates
    // in tenant A — and therefore conflicts with A's existing designation.
    await runWithTenantScope(A, () => setGodMode(db, 'a-user', true))
    await runWithTenantScope(A, () => expect(setGodMode(db, 'spy-user', true, 'tenant-b')).rejects.toMatchObject({ status: 409 }))
    expect(await runWithTenantScope(B, () => godModeUser(db))).toBeUndefined()
    expect(await runWithTenantScope(A, () => godModeUser(db))).toBe('a-user')
  })
})
