import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { enterTeam } from '@/lib/competitions'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'selection:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const entries = await prisma.teamEntry.findMany({
    orderBy: { createdAt: 'asc' },
    include: {
      edition: { select: { id: true, label: true, competition: { select: { name: true } } } },
      team: { select: { id: true, code: true, name: true } },
    },
    take: 200,
  })
  return NextResponse.json({ success: true, entries })
})

export const POST = withPermission('selection:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const entry = await prisma.$transaction(async (tx) => {
    const created = await enterTeam(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'TEAM_ENTRY',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ editionId: created.editionId, teamId: created.teamId, status: created.status }),
      changedFields: ['editionId', 'teamId'],
    })
    return created
  })
  return NextResponse.json({ success: true, entry }, { status: 201 })
})
