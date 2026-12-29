/**
 * What each role is shown, derived from the roles that actually exist.
 *
 * The product brief asked for fifteen role-specific home screens. The repository has ten roles,
 * and eight of them are ticketing operations roles — QUOTA_CONTROLLER, DISTRIBUTION_OFFICER,
 * REQUEST_DESK_OPERATOR, TICKET_ALLOCATION_OFFICER, DEPARTMENT_COORDINATOR. There is no
 * President, Secretary, Treasurer, Selector, Coach, Umpire, Player, District administrator or
 * Stadium manager.
 *
 * Building fifteen dashboards against that would mean either inventing roles and permissions or
 * shipping one screen fifteen times under different names. This module is the alternative: it
 * describes the experiences the EXISTING roles genuinely support, and says plainly which are not
 * covered. A role absent from this map gets the generic view rather than an empty page.
 *
 * Nothing here grants anything. It is a presentation decision built on permissions the session
 * already carries — the same permissions that decide whether a route renders at all.
 */

export type RoleExperience =
  /** The SaaS vendor: associations, onboarding, cross-tenant health. */
  | "vendor"
  /** Association administration: the whole of it, for MATCH_ADMIN. */
  | "association-admin"
  /** Read-only oversight with no write actions offered. */
  | "oversight"
  /** History and exceptions only. */
  | "auditor"
  /** Ticketing operations — the eight roles that exist for it. */
  | "ticket-operations"
  /** Fallback for anything unrecognised. */
  | "generic"

interface RoleProfile {
  readonly experience: RoleExperience
  /** What this role comes to find. Drives the heading and the first section. */
  readonly purpose: string
  /** Whether the screen offers write actions at all. */
  readonly canAct: boolean
}

/** Every role the repository defines, so a new one cannot be added and go unnoticed here. */
export const KNOWN_ROLES: readonly string[] = [
  "SUPER_ADMIN",
  "MATCH_ADMIN",
  "SENIOR_MANAGEMENT",
  "AUDITOR",
  "APPROVAL_AUTHORITY",
  "TICKET_ALLOCATION_OFFICER",
  "DISTRIBUTION_OFFICER",
  "QUOTA_CONTROLLER",
  "REQUEST_DESK_OPERATOR",
  "DEPARTMENT_COORDINATOR",
]

/**
 * Roles are matched exactly. A partial match would widen what someone sees — "AUDITOR" is not
 * "AUDITOR_EXTENDED" — so the map is closed and anything else falls through to `generic`.
 */
const PROFILES: Readonly<Record<string, RoleProfile>> = {
  SUPER_ADMIN: { experience: "vendor", purpose: "Associations, onboarding and their health", canAct: false },
  MATCH_ADMIN: { experience: "association-admin", purpose: "What your association is waiting on", canAct: true },
  SENIOR_MANAGEMENT: { experience: "oversight", purpose: "Across districts, without writing", canAct: false },
  AUDITOR: { experience: "auditor", purpose: "What changed, and what is overdue", canAct: false },
  APPROVAL_AUTHORITY: { experience: "oversight", purpose: "Approvals awaiting you", canAct: true },
  TICKET_ALLOCATION_OFFICER: { experience: "ticket-operations", purpose: "Allocation and distribution", canAct: true },
  DISTRIBUTION_OFFICER: { experience: "ticket-operations", purpose: "Distribution and gate scanning", canAct: true },
  QUOTA_CONTROLLER: { experience: "ticket-operations", purpose: "Quotas held and released", canAct: true },
  REQUEST_DESK_OPERATOR: { experience: "ticket-operations", purpose: "Requests to process", canAct: true },
  DEPARTMENT_COORDINATOR: { experience: "ticket-operations", purpose: "Your department's queue", canAct: true },
}

/**
 * The experience for the strongest role a session holds.
 *
 * A person may hold several roles, and the brief asks that this not leak across scopes. The
 * strongest by authority wins, so an administrator who also holds a ticketing role sees the
 * administrator's screen — never the narrower one, and never a merge of the two.
 */
const RANK: readonly RoleExperience[] = [
  "vendor",
  "association-admin",
  "oversight",
  "auditor",
  "ticket-operations",
  "generic",
]

export function resolveRoleExperience(roles: readonly string[]): RoleProfile {
  const matched = roles
    .map((role) => PROFILES[role])
    .filter((profile): profile is RoleProfile => profile !== undefined)

  if (matched.length === 0) {
    return { experience: "generic", purpose: "Your workspace", canAct: false }
  }

  const best = matched.reduce((current, candidate) =>
    RANK.indexOf(candidate.experience) < RANK.indexOf(current.experience) ? candidate : current,
  )
  return best
}

/** Roles this module deliberately does not model yet. Reported, not silently ignored. */
export const UNMODELLED_ROLES: readonly string[] = (() => {
  const known = new Set(Object.keys(PROFILES))
  return KNOWN_ROLES.filter((role) => !known.has(role))
})()


/**
 * Roles the brief asks for that the repository does not define.
 *
 * Listed rather than invented. Creating them is a permission decision — a wrong grant is worse
 * than a missing dashboard — and it is not this module's to make.
 */
export const ROLES_REQUESTED_BUT_ABSENT: readonly string[] = [
  "PRESIDENT",
  "SECRETARY",
  "TREASURER",
  "CEO",
  "DIRECTOR_CRICKET_OPERATIONS",
  "GM_GAME_DEVELOPMENT",
  "SELECTOR",
  "COACH",
  "DISTRICT_ADMINISTRATOR",
  "CLUB_ADMINISTRATOR",
  "UMPIRE",
  "PLAYER",
  "STADIUM_MANAGER",
]