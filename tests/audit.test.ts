import type { AuditEvent, Prisma } from '@prisma/client'
import { auditTenant, AuditScopeError, recordAudit, type AuditStore } from '@/lib/audit'
import { runWithTenantScope, type TenantScope } from '@/lib/tenant-context'

const A: TenantScope = { kind: 'tenant', tenantId: 'tenant-a' }
const B: TenantScope = { kind: 'tenant', tenantId: 'tenant-b' }
const PLATFORM: TenantScope = { kind: 'platform' }
const NONE: TenantScope = { kind: 'none' }

const EVENT = { userId: 'user-1', entityType: 'REQUEST', entityId: 'req-1', action: 'CREATE', changedFields: ['status'] }

/** An in-memory AuditEvent table that records what it was asked to write. */
function fakeStore() {
  const rows: Array<Prisma.AuditEventCreateArgs['data']> = []
  const create = async ({ data }: Prisma.AuditEventCreateArgs) => {
    rows.push(data)
    return { id: `audit-${rows.length}`, ...data } as AuditEvent
  }
  const store: AuditStore = { auditEvent: { create } as unknown as AuditStore['auditEvent'] }
  return { store, rows }
}

describe('auditTenant', () => {
  it('is the session tenant for a tenant session', () => {
    expect(runWithTenantScope(A, () => auditTenant())).toBe('tenant-a')
    expect(runWithTenantScope(B, () => auditTenant())).toBe('tenant-b')
  })

  it('ignores a tenant passed by a tenant session', () => {
    // A tenant user cannot file an event under another tenant, however it is asked for.
    expect(runWithTenantScope(A, () => auditTenant('tenant-b'))).toBe('tenant-a')
    expect(runWithTenantScope(A, () => auditTenant('tenant-a'))).toBe('tenant-a')
  })

  it('is the named subject tenant for the platform administrator, or null for the platform itself', () => {
    expect(runWithTenantScope(PLATFORM, () => auditTenant('tenant-b'))).toBe('tenant-b')
    expect(runWithTenantScope(PLATFORM, () => auditTenant())).toBeNull()
    expect(runWithTenantScope(PLATFORM, () => auditTenant(null))).toBeNull()
  })

  it('refuses with no scope rather than writing an event nobody can be attributed to', () => {
    expect(() => auditTenant()).toThrow(AuditScopeError)
    expect(() => runWithTenantScope(NONE, () => auditTenant())).toThrow(AuditScopeError)
    expect(() => runWithTenantScope(NONE, () => auditTenant('tenant-a'))).toThrow(AuditScopeError)
    expect(() => auditTenant()).toThrow(expect.objectContaining({ status: 403 }))
  })
})

describe('recordAudit', () => {
  it('writes the event with the session tenant', async () => {
    const { store, rows } = fakeStore()
    await runWithTenantScope(A, () => recordAudit(store, { ...EVENT, newValues: '{"status":"OPEN"}', reason: 'needed' }))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ ...EVENT, tenantId: 'tenant-a', newValues: '{"status":"OPEN"}', reason: 'needed', severity: 'INFO' })
  })

  it('files a tenant user\'s event under its own tenant even when another is named', async () => {
    const { store, rows } = fakeStore()
    await runWithTenantScope(A, () => recordAudit(store, EVENT, 'tenant-b'))
    expect(rows[0].tenantId).toBe('tenant-a')
  })

  it('lets the platform administrator attribute an event to the tenant of the record it changed', async () => {
    const { store, rows } = fakeStore()
    await runWithTenantScope(PLATFORM, () => recordAudit(store, EVENT, 'tenant-b'))
    expect(rows[0].tenantId).toBe('tenant-b')
  })

  it('records a platform action with no tenant', async () => {
    const { store, rows } = fakeStore()
    await runWithTenantScope(PLATFORM, () => recordAudit(store, EVENT))
    expect(rows[0].tenantId).toBeNull()
  })

  it('writes nothing at all without an authenticated scope', async () => {
    const { store, rows } = fakeStore()
    await expect(recordAudit(store, EVENT)).rejects.toThrow(AuditScopeError)
    await expect(runWithTenantScope(NONE, () => recordAudit(store, EVENT))).rejects.toThrow(AuditScopeError)
    expect(rows).toEqual([])
  })

  it('fills optional fields with null rather than leaving them undefined', async () => {
    const { store, rows } = fakeStore()
    await runWithTenantScope(A, () => recordAudit(store, { entityType: 'ROLE', entityId: 'r1', action: 'UPDATE', changedFields: [] }))
    expect(rows[0]).toMatchObject({ userId: null, matchId: null, oldValues: null, newValues: null, reason: null, correlationId: null, severity: 'INFO' })
  })

  it('copies changedFields so a later change to the caller\'s array cannot alter the record', async () => {
    const { store, rows } = fakeStore()
    const fields = ['a']
    await runWithTenantScope(A, () => recordAudit(store, { ...EVENT, changedFields: fields }))
    fields.push('b')
    expect(rows[0].changedFields).toEqual(['a'])
  })
})
