import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { createCompetition } from '@/lib/competitions'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'selection:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const competitions = await prisma.competition.findMany({
    orderBy: { name: 'asc' },
    include: { editions: { orderBy: { label: 'desc' }, take: 10 } },
    take: 100,
  })
  return NextResponse.json({ success: true, competitions })
})

export const POST = withPermission('selection:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const competition = await prisma.$transaction(async (tx) => {
    const created = await createCompetition(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'COMPETITION',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ code: created.code, name: created.name }),
      changedFields: ['code', 'name'],
    })
    return created
  })
  return NextResponse.json({ success: true, competition }, { status: 201 })
})
