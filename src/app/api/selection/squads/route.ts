import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { publishedSquad, receiveSquad } from '@/lib/selection'

export const GET = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'selection:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const squadId = request.nextUrl.searchParams.get('id')
  if (squadId) {
    const squad = await publishedSquad(prisma, squadId)
    return NextResponse.json({ success: true, squad })
  }
  const rows = await prisma.squad.findMany({ orderBy: { publishedAt: 'desc' }, take: 50, select: { id: true } })
  const squads = await Promise.all(rows.map((r) => publishedSquad(prisma, r.id)))
  return NextResponse.json({ success: true, squads })
})

export const POST = withPermission('selection:decide', async (request: NextRequest, session) => {
  const body = await request.json()
  const handover = await prisma.$transaction(async (tx) => {
    const created = await receiveSquad(tx, session, { squadId: String(body.squadId) })
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'SQUAD_HANDOVER',
      entityId: created.id,
      action: 'RECEIVE',
      changedFields: ['squadId'],
    })
    return created
  })
  return NextResponse.json({ success: true, handover }, { status: 201 })
})
