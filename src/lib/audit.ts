import type { Prisma, AuditEvent } from '@prisma/client'
import { ApiError } from './api-core'
import { currentTenantScope } from './tenant-context'

/** Exactly the storage this module writes to: the AuditEvent table. */
export type AuditStore = Pick<Prisma.TransactionClient, 'auditEvent'>

/** An audit event. There is deliberately no `tenantId` field: the tenant is decided below. */
export interface AuditEventInput {
  readonly userId?: string | null
  readonly matchId?: string | null
  readonly entityType: string
  readonly entityId: string
  readonly action: string
  readonly oldValues?: string | null
  readonly newValues?: string | null
  readonly changedFields: readonly string[]
  readonly reason?: string | null
  readonly severity?: string
  readonly correlationId?: string | null
}

/**
 * The tenant an audit event belongs to.
 *
 *   tenant session      the session tenant. A value passed by the caller is ignored, so no
 *                       tenant user can file an event under another tenant.
 *   platform admin      the tenant whose record was changed, when the caller says which;
 *                       null for an action of the platform itself.
 *   anything else       refused. An audit trail must never record an event it cannot attribute.
 *
 * Pure.
 */
export function auditTenant(explicitTenantId?: string | null): string | null {
  const scope = currentTenantScope()
  if (scope.kind === 'tenant') return scope.tenantId
  if (scope.kind === 'platform') return explicitTenantId ?? null
  throw new AuditScopeError()
}

/**
 * Writes one audit event.
 *
 * The tenant comes from the authenticated session and is never taken from request data, so an
 * event cannot be filed under a tenant the actor does not belong to. `subjectTenantId` is for
 * the platform administrator only: the tenant of the record it changed, read from that record.
 */
export async function recordAudit(
  db: AuditStore,
  event: AuditEventInput,
  subjectTenantId?: string | null,
): Promise<AuditEvent> {
  const tenantId = auditTenant(subjectTenantId)
  return db.auditEvent.create({
    data: {
      userId: event.userId ?? null,
      matchId: event.matchId ?? null,
      entityType: event.entityType,
      entityId: event.entityId,
      action: event.action,
      oldValues: event.oldValues ?? null,
      newValues: event.newValues ?? null,
      changedFields: [...event.changedFields],
      reason: event.reason ?? null,
      severity: event.severity ?? 'INFO',
      correlationId: event.correlationId ?? null,
      tenantId,
    },
  })
}

/** Raised when an audit event would be written with no authenticated actor scope. */
export class AuditScopeError extends ApiError {
  constructor() {
    super(403, 'An audit event can only be recorded for an authenticated session')
    this.name = 'AuditScopeError'
  }
}
