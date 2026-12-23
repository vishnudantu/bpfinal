import type { Prisma } from '@prisma/client'
import { ApiError } from './api-core'
import { currentTenantScope, PLATFORM_ADMIN_ROLE, runWithTenantScope } from './tenant-context'

/** A client of Prisma with access to the role tables. */
export type RoleReader = Pick<Prisma.TransactionClient, 'role'>

/**
 * Role and permission tables are shared by every tenant, so a tenant session cannot query them
 * directly (see lib/tenant-prisma). A tenant administrator still needs to see which roles it
 * may hand out, and to have a role it was handed verified. This module is the one place that
 * does both, and it deliberately knows as little as possible:
 *
 *   - a tenant session may list roles, minus the platform role;
 *   - a tenant session may not grant the platform role, to anyone;
 *   - the platform administrator is unrestricted.
 */

/** The single role that turns an account into a platform administrator. */
const PLATFORM_ROLE = PLATFORM_ADMIN_ROLE

export interface AssignableRole {
  readonly id: string
  readonly name: string
  readonly displayName: string
}

/**
 * The roles the current session may grant. A tenant session gets every active role except the
 * platform role. Any other session gets nothing: the platform administrator reads roles itself.
 */
export async function listAssignableRoles(db: RoleReader): Promise<AssignableRole[]> {
  if (currentTenantScope().kind !== 'tenant') return []
  // Same confined elevation as requireGrantableRole: one read, filtered, three fields.
  // Awaited inside the callback so the lazy query runs while the scope is active.
  const roles = await runWithTenantScope({ kind: 'platform' }, async () => db.role.findMany({
    where: { isActive: true, name: { not: PLATFORM_ROLE } },
    select: { id: true, name: true, displayName: true },
    orderBy: { displayName: 'asc' },
  }))
  return roles
}

/**
 * Throws unless `roleId` is a role the current session is allowed to grant.
 *
 * A tenant administrator may grant any active role but the platform role: granting that one
 * would turn the recipient into a platform administrator with access to every tenant.
 *
 * Role definitions are closed to tenant sessions (lib/tenant-prisma), so the one lookup this
 * needs runs in the platform scope. The elevation is confined to this single expression: it
 * reads three fields of at most one role and returns nothing to the caller but pass or fail.
 */
export async function requireGrantableRole(db: RoleReader, roleId: string): Promise<void> {
  const scope = currentTenantScope()
  if (scope.kind === 'platform') return
  if (scope.kind !== 'tenant') {
    throw new RoleNotGrantableError('Roles can only be granted by an administrator')
  }
  const role = await runWithTenantScope({ kind: 'platform' }, async () => db.role.findFirst({
    where: { id: roleId },
    select: { id: true, name: true, isActive: true },
  }))
  if (!role?.isActive) throw new RoleNotGrantableError('Select an active role')
  if (role.name === PLATFORM_ROLE) {
    throw new RoleNotGrantableError('Only the platform can grant the platform administrator role')
  }
}

/**
 * Raised when a session tries to grant a role it may not. An `ApiError` answering HTTP 403.
 */
export class RoleNotGrantableError extends ApiError {
  constructor(message: string) {
    super(403, message)
    this.name = 'RoleNotGrantableError'
  }
}
