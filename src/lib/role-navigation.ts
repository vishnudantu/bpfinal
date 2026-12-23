/**
 * Role-specific sidebar priorities (addendum §4 — "Role-specific sidebars").
 *
 * A title alone never confers authority. Each role's sidebar is derived from the modules that
 * role is granted, not from its name. The mapping here is PURE and declarative: it says which
 * modules a role leads with, and the sidebar reorders those modules to the front while still
 * hiding anything the role lacks a permission for.
 *
 * This is a presentation layer over the permission system, not a new authority: the APIs still
 * enforce permissions on every request, so reordering or showing a module here grants nothing.
 */

export type RoleKey =
  | 'SUPER_ADMIN'
  | 'MATCH_ADMIN'
  | 'REQUEST_DESK_OPERATOR'
  | 'DEPARTMENT_COORDINATOR'
  | 'APPROVAL_AUTHORITY'
  | 'QUOTA_CONTROLLER'
  | 'TICKET_ALLOCATION_OFFICER'
  | 'DISTRIBUTION_OFFICER'
  | 'SENIOR_MANAGEMENT'
  | 'AUDITOR'

/** A module the sidebar knows, keyed by its href. */
export type ModuleHref =
  | '/selection/review'
  | '/selection'
  | '/selection/nominations'
  | '/registrations'
  | '/transfers'
  | '/monitoring'
  | '/competitions'
  | '/scorecards'
  | '/officials'
  | '/matches'
  | '/requests'
  | '/approvals'
  | '/allocations'
  | '/distribution'
  | '/inventory'
  | '/quotas'
  | '/requesters'
  | '/gate-scan'
  | '/audit'
  | '/reports'
  | '/reconciliation'

/**
 * The order a role leads with. Modules earlier in the list surface first in the sidebar; the
 * remaining modules follow in their default order. A module the role has no permission for is
 * still hidden by the sidebar's existing permission filter.
 */
const ROLE_PRIORITIES: Record<RoleKey, ModuleHref[]> = {
  SUPER_ADMIN: ['/matches', '/requests', '/approvals'],
  MATCH_ADMIN: ['/selection/review', '/selection', '/matches', '/requests', '/approvals'],
  REQUEST_DESK_OPERATOR: ['/requests', '/requesters', '/matches'],
  DEPARTMENT_COORDINATOR: ['/requests', '/approvals'],
  APPROVAL_AUTHORITY: ['/approvals', '/requests'],
  QUOTA_CONTROLLER: ['/quotas', '/inventory', '/allocations'],
  TICKET_ALLOCATION_OFFICER: ['/allocations', '/inventory', '/quotas'],
  DISTRIBUTION_OFFICER: ['/distribution', '/gate-scan', '/allocations'],
  SENIOR_MANAGEMENT: ['/requests', '/approvals', '/allocations', '/inventory'],
  AUDITOR: ['/audit', '/reports', '/reconciliation'],
}

/** The modules a role leads with, in order, or an empty list for a role without a mapping. */
export function rolePriority(role: string): ModuleHref[] {
  return ROLE_PRIORITIES[role as RoleKey] ?? []
}

/**
 * Reorders a list of hrefs so the role's priority modules surface first, preserving the relative
 * order of the rest. Stable and pure: the input list is never mutated.
 */
export function orderByRole(hrefs: string[], role: string): string[] {
  const priority = rolePriority(role)
  const leading = priority.filter((href) => hrefs.includes(href))
  const rest = hrefs.filter((href) => !(leading as string[]).includes(href))
  return [...leading, ...rest]
}
