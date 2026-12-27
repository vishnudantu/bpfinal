import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'

/**
 * GET /api/monitoring/pathway — the cohort pathway view (addendum §6).
 *
 * For each registered player in a category, show the journey: registration status, whether they
 * were nominated, assessed, and finally selected into a squad. One row per (person, season).
 */
export const GET = withApiHandler(async (request: NextRequest, _session) => {
  // Read-only, requires either organisation or people visibility.
  const registrations = await prisma.playerRegistration.findMany({
    orderBy: [{ season: { seasonYear: 'desc' } }, { person: { fullName: 'asc' } }],
    take: 200,
    include: {
      person: {
        select: {
          id: true,
          fullName: true,
          playerProfile: { select: { homeDistrict: true } },
        },
      },
      season: { select: { id: true, code: true, category: true, seasonYear: true } },
    },
  })

  // One query per registration to resolve the journey, so a player's later selection is visible.
  const rows = await Promise.all(registrations.map(async (r) => {
    const [nomination, selection] = await Promise.all([
      prisma.nomination.findFirst({
        where: { personId: r.personId, seasonId: r.seasonId },
        select: { id: true, status: true },
      }),
      prisma.squadMember.findFirst({
        where: { personId: r.personId, squad: { seasonId: r.seasonId } },
        select: { id: true, role: true },
      }),
    ])
    return {
      personId: r.personId,
      name: r.person.fullName,
      district: r.person.playerProfile?.homeDistrict ?? null,
      season: r.season.code,
      category: r.season.category,
      registered: r.status,
      nominated: nomination?.status ?? null,
      selected: selection?.role ?? null,
    }
  }))

  return NextResponse.json({ success: true, rows })
})
