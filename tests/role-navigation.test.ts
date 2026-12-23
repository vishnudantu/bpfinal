import { rolePriority, orderByRole } from '@/lib/role-navigation'

describe('rolePriority', () => {
  it('leads with squad review and selection for MATCH_ADMIN', () => {
    expect(rolePriority('MATCH_ADMIN')[0]).toBe('/selection/review')
  })

  it('leads with requests for the request desk operator', () => {
    expect(rolePriority('REQUEST_DESK_OPERATOR')[0]).toBe('/requests')
  })

  it('returns an empty list for an unknown role (a title alone confers nothing)', () => {
    expect(rolePriority('SOME_UNKNOWN_ROLE')).toEqual([])
  })
})

describe('orderByRole', () => {
  it('moves the role priority modules to the front, preserving the rest', () => {
    const hrefs = ['/matches', '/requests', '/approvals', '/inventory', '/quotas']
    expect(orderByRole(hrefs, 'APPROVAL_AUTHORITY')).toEqual(['/approvals', '/requests', '/matches', '/inventory', '/quotas'])
  })

  it('does not mutate the input and returns a new array', () => {
    const hrefs = ['/a', '/b']
    const out = orderByRole(hrefs, 'AUDITOR')
    expect(out).toEqual(['/a', '/b'])
    expect(out).not.toBe(hrefs)
  })

  it('drops priority modules that are not in the list', () => {
    const hrefs = ['/matches', '/inventory']
    expect(orderByRole(hrefs, 'QUOTA_CONTROLLER')).toEqual(['/inventory', '/matches'])
  })
})
