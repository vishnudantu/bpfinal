import { ApiError } from './api-core'
import { currentTenantScope, PLATFORM_ADMIN_ROLE } from './tenant-context'

/** What the route knows about the user it has been asked to manage, read from the database. */
export interface ManagedUser {
  readonly id: string
  /** Null only for platform administrators. */
  readonly tenantId: string | null
}

/**
 * Whether the current session may change the account `target`.
 *
 *   tenant session     only accounts of its own tenant. Another tenant's administrator can
 *                      neither see nor change them.
 *   platform admin     any account: it administers every tenant.
 *   anything else      nobody. There is no default.
 *
 * Pure: the decision depends only on the scope and the target's stored tenant.
 */
export function mayManageUser(target: ManagedUser): boolean {
  const scope = currentTenantScope()
  if (scope.kind === 'platform') return true
  if (scope.kind === 'tenant') return target.tenantId === scope.tenantId
  return false
}

/**
 * Whether the current session is allowed to give an account the role named `roleName`.
 *
 * One role turns its holder into a platform administrator with access to every tenant. A tenant
 * administrator must never be able to grant it, whatever account it is granting it to.
 * Permission to assign roles is checked separately by the route.
 */
export function mayGrantRole(roleName: string): boolean {
  const scope = currentTenantScope()
  if (scope.kind === 'platform') return true
  if (scope.kind === 'tenant') return roleName !== PLATFORM_ADMIN_ROLE
  return false
}

/**
 * An authorisation failure. An `ApiError`, so the API wrapper answers with its status and
 * message instead of a generic server error.
 */
export class UserAdministrationError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'UserAdministrationError'
  }
}

/**
 * Throws unless the current session may change `target`. A tenant administrator asking for an
 * account outside its tenant is told "not found", not "forbidden": the existence of another
 * tenant's accounts is itself information that must not leak.
 */
export function requireMayManageUser(target: ManagedUser): void {
  if (!mayManageUser(target)) {
    if (currentTenantScope().kind === 'tenant') {
      throw new UserAdministrationError(404, 'User not found')
    }
    throw new UserAdministrationError(403, 'You cannot manage this account')
  }
}
