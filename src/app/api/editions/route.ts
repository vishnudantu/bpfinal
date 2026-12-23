import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { createEdition } from '@/lib/competitions'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'selection:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const editions = await prisma.edition.findMany({
    orderBy: [{ startsOn: 'desc' }, { label: 'asc' }],
    include: {
      competition: { select: { id: true, code: true, name: true } },
      season: { select: { id: true, code: true, name: true, seasonYear: true } },
      entries: {
        orderBy: { createdAt: 'asc' },
        select: { id: true, status: true, team: { select: { id: true, code: true, name: true } } },
      },
      _count: { select: { fixtures: true } },
    },
    take: 200,
  })
  return NextResponse.json({ success: true, editions })
})

export const POST = withPermission('selection:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const edition = await prisma.$transaction(async (tx) => {
    const created = await createEdition(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'EDITION',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ competitionId: created.competitionId, seasonId: created.seasonId, label: created.label }),
      changedFields: ['competitionId', 'seasonId', 'label'],
    })
    return created
  })
  return NextResponse.json({ success: true, edition }, { status: 201 })
})
