import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'

/**
 * GET /api/players/[id]/scorecards — the contributing match evidence for one player, drilled
 * from an aggregate (addendum §1). Each signed-off scorecard the player appeared in is returned
 * with its date, opposition, format and the player's own line(s).
 */
export const GET = withApiHandler(async (_request: NextRequest, session, context) => {
  if (!hasPermission(session.permissions, 'selection:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const { id } = await (context as { params: Promise<{ id: string }> }).params

  const scorecards = await prisma.scorecard.findMany({
    where: { status: 'SIGNED_OFF', OR: [{ battingLines: { some: { personId: id } } }, { bowlingLines: { some: { personId: id } } }, { fieldingLines: { some: { personId: id } } }] },
    orderBy: { playedOn: 'desc' },
    select: {
      id: true,
      format: true,
      opposition: true,
      venue: true,
      playedOn: true,
      battingLines: { where: { personId: id }, select: { runs: true, ballsFaced: true, battingStatus: true, fours: true, sixes: true } },
      bowlingLines: { where: { personId: id }, select: { legalBalls: true, runsConceded: true, wickets: true, maidens: true } },
      fieldingLines: { where: { personId: id }, select: { catches: true, stumpings: true, runOuts: true } },
    },
    take: 50,
  })

  return NextResponse.json({ success: true, scorecards })
})
