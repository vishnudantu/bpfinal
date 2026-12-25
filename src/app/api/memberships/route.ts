import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { addMembership, listMemberships, PERSON_MEMBERSHIP_ROLES, MEMBERSHIP_STATUS } from '@/lib/people'

/**
 * GET /api/memberships — apex and district membership, newest first.
 *
 * Filterable by role, status, unit and person, so the People register can show one view per
 * question: everyone who has ever represented the association, or the current apex only.
 */
export const GET = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'org:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const params = request.nextUrl.searchParams
  const role = params.get('role')
  const status = params.get('status')

  const memberships = await prisma.$transaction((tx) =>
    listMemberships(tx, {
      role: PERSON_MEMBERSHIP_ROLES.includes(role as never) ? (role as never) : undefined,
      status: MEMBERSHIP_STATUS.includes(status as never) ? (status as never) : undefined,
      orgUnitId: params.get('orgUnitId') ?? undefined,
      personId: params.get('personId') ?? undefined,
    }),
  )

  return NextResponse.json({ success: true, memberships })
})

/** POST /api/memberships — record that a person represents a unit. */
export const POST = withPermission('org:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const membership = await prisma.$transaction(async (tx) => {
    const created = await addMembership(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'PERSON_MEMBERSHIP',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({
        personId: created.personId,
        orgUnitId: created.orgUnitId,
        role: created.role,
        startsOn: created.startsOn,
      }),
      changedFields: ['personId', 'orgUnitId', 'role', 'startsOn'],
    })
    return created
  })
  return NextResponse.json({ success: true, membership }, { status: 201 })
})