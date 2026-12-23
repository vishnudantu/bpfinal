import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { appointToPosition } from '@/lib/organisation'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'org:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const appointments = await prisma.positionAppointment.findMany({
    orderBy: { startsOn: 'desc' },
    take: 200,
  })
  return NextResponse.json({ success: true, appointments })
})

export const POST = withPermission('org:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const appointment = await prisma.$transaction(async (tx) => {
    const created = await appointToPosition(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'POSITION_APPOINTMENT',
      entityId: created.id,
      action: 'APPOINT',
      newValues: JSON.stringify({ positionId: created.positionId, userId: created.userId }),
      changedFields: ['positionId', 'userId'],
    })
    return created
  })
  return NextResponse.json({ success: true, appointment }, { status: 201 })
})
