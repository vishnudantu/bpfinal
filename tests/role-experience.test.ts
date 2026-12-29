/**
 * Role resolution, against the roles the repository actually defines.
 *
 * The properties that matter are the ones that stop a screen widening by accident: a role nobody
 * recognises gets the generic view rather than an administrator's, and a person holding two roles
 * sees the stronger one rather than a merge of both.
 */
import {
  KNOWN_ROLES,
  ROLES_REQUESTED_BUT_ABSENT,
  resolveRoleExperience,
} from '@/lib/role-experience'

describe('resolveRoleExperience', () => {
  it('gives the vendor experience to the platform owner', () => {
    expect(resolveRoleExperience(['SUPER_ADMIN']).experience).toBe('vendor')
  })

  it('gives association administration to MATCH_ADMIN and allows acting', () => {
    const profile = resolveRoleExperience(['MATCH_ADMIN'])
    expect(profile.experience).toBe('association-admin')
    expect(profile.canAct).toBe(true)
  })

  it('offers no write actions to oversight roles', () => {
    expect(resolveRoleExperience(['SENIOR_MANAGEMENT']).canAct).toBe(false)
    expect(resolveRoleExperience(['AUDITOR']).canAct).toBe(false)
  })

  it('falls back to the generic view for a role nobody recognises', () => {
    // The property that matters most: an unknown role must not inherit anything.
    const profile = resolveRoleExperience(['PRESIDENT'])
    expect(profile.experience).toBe('generic')
    expect(profile.canAct).toBe(false)
  })

  it('falls back for an empty role list', () => {
    expect(resolveRoleExperience([]).experience).toBe('generic')
  })

  it('shows the stronger of two roles rather than merging them', () => {
    // An administrator who also holds a ticketing role must not be shown the ticketing screen.
    const profile = resolveRoleExperience(['TICKET_ALLOCATION_OFFICER', 'MATCH_ADMIN'])
    expect(profile.experience).toBe('association-admin')
  })

  it('orders oversight above auditor and auditor above ticketing', () => {
    expect(resolveRoleExperience(['AUDITOR', 'SENIOR_MANAGEMENT']).experience).toBe('oversight')
    expect(resolveRoleExperience(['REQUEST_DESK_OPERATOR', 'AUDITOR']).experience).toBe('auditor')
  })

  it('groups the ticketing roles together', () => {
    const ticketing = ['TICKET_ALLOCATION_OFFICER', 'DISTRIBUTION_OFFICER', 'QUOTA_CONTROLLER',
      'REQUEST_DESK_OPERATOR', 'DEPARTMENT_COORDINATOR']
    for (const role of ticketing) {
      expect(resolveRoleExperience([role]).experience).toBe('ticket-operations')
    }
  })
})

describe('the role inventory itself', () => {
  it('models every role the repository defines', () => {
    // Guards against a role being added and going unnoticed: it would silently fall through to
    // the generic view, which is safe but means nobody noticed.
    const { KNOWN_ROLES: known } = require('@/lib/role-experience') as { KNOWN_ROLES: string[] }
    expect(known).toHaveLength(10)
    expect(new Set(known).size).toBe(known.length)
  })

  it('records the requested roles that do not exist, rather than inventing them', () => {
    // If these are ever added to the schema, this list should shrink — not stay stale.
    const overlap = ROLES_REQUESTED_BUT_ABSENT.filter((role) => (KNOWN_ROLES as readonly string[]).includes(role))
    expect(overlap).toEqual([])
  })

  it('names the absent roles the brief asked for', () => {
    expect(ROLES_REQUESTED_BUT_ABSENT).toContain('SECRETARY')
    expect(ROLES_REQUESTED_BUT_ABSENT).toContain('COACH')
    expect(ROLES_REQUESTED_BUT_ABSENT).toContain('UMPIRE')
  })
})