import { ApiError } from '@/lib/api-core'
import { inTenantScope, requireTenantScope, requireTenantId, runAsVerifiedUser, runWithTenantScope, type TenantScope } from '@/lib/tenant-context'

const A: TenantScope = { kind: 'tenant', tenantId: 'tenant-a' }
const PLATFORM: TenantScope = { kind: 'platform' }
const USER: TenantScope = { kind: 'user', userId: 'user-1' }
const NONE: TenantScope = { kind: 'none' }

describe('inTenantScope', () => {
  it('is true only inside a tenant scope', () => {
    expect(runWithTenantScope(A, () => inTenantScope())).toBe(true)
    expect(runWithTenantScope(PLATFORM, () => inTenantScope())).toBe(false)
    expect(runWithTenantScope(USER, () => inTenantScope())).toBe(false)
    expect(runWithTenantScope(NONE, () => inTenantScope())).toBe(false)
    expect(inTenantScope()).toBe(false)
  })
})

describe('requireTenantScope', () => {
  it('passes inside a tenant scope', () => {
    expect(() => runWithTenantScope(A, () => requireTenantScope())).not.toThrow()
  })

  it.each([
    ['the platform administrator', PLATFORM],
    ['a verified identity without a session', USER],
    ['no scope at all', NONE],
  ] as const)('refuses %s with 403', (_label, scope) => {
    const attempt = () => runWithTenantScope(scope, () => requireTenantScope())
    expect(attempt).toThrow(ApiError)
    expect(attempt).toThrow(expect.objectContaining({ status: 403 }))
  })

  it('refuses when no scope has been established', () => {
    expect(() => requireTenantScope()).toThrow(expect.objectContaining({ status: 403 }))
  })
})

describe('requireTenantId', () => {
  it('gives the session tenant inside a tenant scope', () => {
    expect(runWithTenantScope(A, () => requireTenantId())).toBe('tenant-a')
  })

  it('tells a platform administrator that tenant records are not created from the platform', () => {
    const attempt = () => runWithTenantScope(PLATFORM, () => requireTenantId())
    expect(attempt).toThrow(ApiError)
    expect(attempt).toThrow(expect.objectContaining({ status: 403 }))
    expect(attempt).toThrow(/platform administrator cannot create tenant records/)
  })

  it.each([
    ['a verified identity without a session', USER],
    ['no scope at all', NONE],
  ] as const)('refuses %s with 403', (_label, scope) => {
    const attempt = () => runWithTenantScope(scope, () => requireTenantId())
    expect(attempt).toThrow(expect.objectContaining({ status: 403 }))
    expect(attempt).toThrow(/requires a tenant scope/)
  })
})
