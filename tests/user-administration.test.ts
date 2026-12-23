import { mayGrantRole, mayManageUser, requireMayManageUser, UserAdministrationError } from '@/lib/user-administration'
import { runWithTenantScope } from '@/lib/tenant-context'

const A = { kind: 'tenant', tenantId: 'tenant-a' } as const
const B = { kind: 'tenant', tenantId: 'tenant-b' } as const
const PLATFORM = { kind: 'platform' } as const
const NONE = { kind: 'none' } as const
const USER = { kind: 'user', userId: 'u' } as const

const inA = { id: 'user-a1', tenantId: 'tenant-a' }
const inB = { id: 'user-b1', tenantId: 'tenant-b' }
const platformAdmin = { id: 'root', tenantId: null }

describe('mayManageUser', () => {
  it('lets a tenant session manage only accounts of its own tenant', () => {
    expect(runWithTenantScope(A, () => mayManageUser(inA))).toBe(true)
    expect(runWithTenantScope(A, () => mayManageUser(inB))).toBe(false)
    expect(runWithTenantScope(A, () => mayManageUser(platformAdmin))).toBe(false)
    expect(runWithTenantScope(B, () => mayManageUser(inB))).toBe(true)
    expect(runWithTenantScope(B, () => mayManageUser(inA))).toBe(false)
  })

  it('lets the platform administrator manage any account, including another platform administrator', () => {
    expect(runWithTenantScope(PLATFORM, () => mayManageUser(inA))).toBe(true)
    expect(runWithTenantScope(PLATFORM, () => mayManageUser(inB))).toBe(true)
    expect(runWithTenantScope(PLATFORM, () => mayManageUser(platformAdmin))).toBe(true)
  })

  it.each([['no scope', NONE], ['an unproven identity', USER]] as const)('lets %s manage nobody', (_label, scope) => {
    expect(runWithTenantScope(scope, () => mayManageUser(inA))).toBe(false)
    expect(runWithTenantScope(scope, () => mayManageUser(platformAdmin))).toBe(false)
  })

  it('lets nobody manage anything when no scope has been established at all', () => {
    expect(mayManageUser(inA)).toBe(false)
    expect(mayManageUser(platformAdmin)).toBe(false)
  })
})

describe('requireMayManageUser', () => {
  it('passes for an account of the session tenant', () => {
    expect(() => runWithTenantScope(A, () => requireMayManageUser(inA))).not.toThrow()
  })

  it('answers "not found" when a tenant session asks for an account of another tenant', () => {
    // Not "forbidden": that another tenant's account exists must not be revealed.
    const attempt = () => runWithTenantScope(A, () => requireMayManageUser(inB))
    expect(attempt).toThrow(UserAdministrationError)
    expect(attempt).toThrow(/User not found/)
    expect(() => attempt()).toThrow(expect.objectContaining({ status: 404 }))
  })

  it('answers "not found" when a tenant session asks for a platform administrator', () => {
    const attempt = () => runWithTenantScope(A, () => requireMayManageUser(platformAdmin))
    expect(attempt).toThrow(expect.objectContaining({ status: 404 }))
  })

  it('refuses outright when there is no scope', () => {
    const attempt = () => runWithTenantScope(NONE, () => requireMayManageUser(inA))
    expect(attempt).toThrow(expect.objectContaining({ status: 403 }))
    expect(() => requireMayManageUser(inA)).toThrow(expect.objectContaining({ status: 403 }))
  })
})

describe('mayGrantRole', () => {
  it('never lets a tenant session grant the platform administrator role', () => {
    expect(runWithTenantScope(A, () => mayGrantRole('SUPER_ADMIN'))).toBe(false)
    expect(runWithTenantScope(B, () => mayGrantRole('SUPER_ADMIN'))).toBe(false)
  })

  it('lets a tenant session grant an ordinary role', () => {
    expect(runWithTenantScope(A, () => mayGrantRole('MATCH_ADMIN'))).toBe(true)
    expect(runWithTenantScope(A, () => mayGrantRole('OPERATOR'))).toBe(true)
  })

  it('lets the platform administrator grant any role', () => {
    expect(runWithTenantScope(PLATFORM, () => mayGrantRole('SUPER_ADMIN'))).toBe(true)
    expect(runWithTenantScope(PLATFORM, () => mayGrantRole('OPERATOR'))).toBe(true)
  })

  it.each([['no scope', NONE], ['an unproven identity', USER]] as const)('lets %s grant nothing', (_label, scope) => {
    expect(runWithTenantScope(scope, () => mayGrantRole('SUPER_ADMIN'))).toBe(false)
    expect(runWithTenantScope(scope, () => mayGrantRole('OPERATOR'))).toBe(false)
  })
})
