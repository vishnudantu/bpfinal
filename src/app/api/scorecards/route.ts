import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { createScorecard } from '@/lib/scorecards'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'selection:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const scorecards = await prisma.scorecard.findMany({
    orderBy: { playedOn: 'desc' },
    include: {
      fixture: { select: { id: true, round: true, edition: { select: { label: true, competition: { select: { name: true } } } } } },
      team: { select: { id: true, code: true, name: true } },
      _count: { select: { battingLines: true, bowlingLines: true, fieldingLines: true } },
    },
    take: 200,
  })
  return NextResponse.json({ success: true, scorecards })
})

export const POST = withPermission('selection:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const scorecard = await prisma.$transaction(async (tx) => {
    const created = await createScorecard(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'SCORECARD',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ format: created.format, playedOn: created.playedOn, opposition: created.opposition ?? null }),
      changedFields: ['format', 'playedOn', 'opposition'],
    })
    return created
  })
  return NextResponse.json({ success: true, scorecard }, { status: 201 })
})
