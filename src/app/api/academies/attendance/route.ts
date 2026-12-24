import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { recordAttendance } from '@/lib/academies'

export const POST = withPermission('person:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const attendance = await prisma.$transaction(async (tx) => {
    const created = await recordAttendance(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'SESSION_ATTENDANCE',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ sessionId: created.sessionId, personId: created.personId, status: created.status }),
      changedFields: ['sessionId', 'personId', 'status'],
    })
    return created
  })
  return NextResponse.json({ success: true, attendance }, { status: 201 })
})
