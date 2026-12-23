import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { registerPlayer } from '@/lib/registration'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'person:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const registrations = await prisma.playerRegistration.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      person: { select: { id: true, fullName: true } },
      season: { select: { id: true, code: true, name: true, seasonYear: true } },
      orgUnit: { select: { id: true, name: true } },
    },
    take: 200,
  })
  return NextResponse.json({ success: true, registrations })
})

export const POST = withPermission('person:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const registration = await prisma.$transaction(async (tx) => {
    const created = await registerPlayer(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'PLAYER_REGISTRATION',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ personId: created.personId, seasonId: created.seasonId, status: created.status }),
      changedFields: ['personId', 'seasonId', 'status'],
    })
    return created
  })
  return NextResponse.json({ success: true, registration }, { status: 201 })
})
