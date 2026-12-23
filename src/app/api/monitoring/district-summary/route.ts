import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'

/**
 * GET /api/monitoring/district-summary — the state officer's district scorecard (addendum §6).
 *
 * One row per district OrgUnit: how many clubs are affiliated, how many players are registered
 * by that district, and the pending/overdue registrations. Denominators and windows are explicit;
 * incomplete returns show as gaps, not as zeros that would look like success.
 */
export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'org:read') && !hasPermission(session.permissions, 'person:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const districts = await prisma.orgUnit.findMany({
    where: { kind: 'DISTRICT' },
    orderBy: { name: 'asc' },
    select: { id: true, name: true },
    take: 100,
  })

  const summaries = await Promise.all(districts.map(async (district) => {
    const [clubs, registrations] = await Promise.all([
      prisma.affiliation.count({
        where: { parentOrgUnitId: district.id, status: 'ACTIVE' },
      }),
      prisma.playerRegistration.findMany({
        where: { district: district.name },
        select: { status: true, id: true },
      }),
    ])

    const total = registrations.length
    const approved = registrations.filter((r) => r.status === 'APPROVED').length
    const pending = registrations.filter((r) => r.status === 'SUBMITTED' || r.status === 'VERIFIED').length

    return {
      districtId: district.id,
      districtName: district.name,
      activeClubs: clubs,
      registeredPlayers: total,
      approvedPlayers: approved,
      pendingPlayers: pending,
      // Overdue is derivable only when a correction/due-date is tracked; reported as null until
      // the registration carries a due date. Shown as "not tracked" rather than zero.
      overdueCases: null,
    }
  }))

  return NextResponse.json({ success: true, districts: summaries })
})
