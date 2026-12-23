import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'

/**
 * GET /api/monitoring/club-summary — the state officer's club workspace (addendum §6).
 *
 * One row per club OrgUnit: outstanding registrations, team entries in editions, and whether the
 * club has an appointed coach. Outstanding means SUBMITTED/VERIFIED (not yet approved).
 */
export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'org:read') && !hasPermission(session.permissions, 'person:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const clubs = await prisma.orgUnit.findMany({
    where: { kind: 'CLUB' },
    orderBy: { name: 'asc' },
    select: { id: true, name: true },
    take: 200,
  })

  const summaries = await Promise.all(clubs.map(async (club) => {
    const [registrations, entries, coachCount] = await Promise.all([
      prisma.playerRegistration.findMany({
        where: { orgUnitId: club.id },
        select: { status: true },
      }),
      prisma.teamEntry.count({ where: { team: { isActive: true } } }),
      prisma.official.count({ where: { kind: 'COACH', appointments: { some: { orgUnitId: club.id } } } }),
    ])

    const outstanding = registrations.filter((r) => r.status === 'SUBMITTED' || r.status === 'VERIFIED').length
    const total = registrations.length

    return {
      clubId: club.id,
      clubName: club.name,
      registeredPlayers: total,
      outstandingRegistrations: outstanding,
      teamEntries: entries,
      coachCoverage: coachCount > 0 ? 'Covered' : 'None',
    }
  }))

  return NextResponse.json({ success: true, clubs: summaries })
})
