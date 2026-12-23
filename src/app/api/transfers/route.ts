import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { transferPlayer } from '@/lib/registration'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'person:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const transfers = await prisma.playerTransfer.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      person: { select: { id: true, fullName: true } },
      fromUnit: { select: { id: true, name: true } },
      toUnit: { select: { id: true, name: true } },
    },
    take: 200,
  })
  return NextResponse.json({ success: true, transfers })
})

export const POST = withPermission('person:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const transfer = await prisma.$transaction(async (tx) => {
    const created = await transferPlayer(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'PLAYER_TRANSFER',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ personId: created.personId, toOrgUnitId: created.toOrgUnitId, status: created.status }),
      changedFields: ['personId', 'toOrgUnitId', 'status'],
    })
    return created
  })
  return NextResponse.json({ success: true, transfer }, { status: 201 })
})
