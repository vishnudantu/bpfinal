import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { scheduleFixture } from '@/lib/competitions'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'selection:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const fixtures = await prisma.fixture.findMany({
    orderBy: [{ scheduledOn: 'asc' }, { createdAt: 'asc' }],
    include: {
      edition: { select: { id: true, label: true, competition: { select: { name: true } } } },
      homeTeam: { select: { id: true, code: true, name: true } },
      awayTeam: { select: { id: true, code: true, name: true } },
    },
    take: 200,
  })
  return NextResponse.json({ success: true, fixtures })
})

export const POST = withPermission('selection:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const fixture = await prisma.$transaction(async (tx) => {
    const created = await scheduleFixture(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'FIXTURE',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ editionId: created.editionId, homeTeamId: created.homeTeamId, awayTeamId: created.awayTeamId, round: created.round }),
      changedFields: ['editionId', 'homeTeamId', 'awayTeamId', 'round'],
    })
    return created
  })
  return NextResponse.json({ success: true, fixture }, { status: 201 })
})
