import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { addParticipant } from '@/lib/activities'

/** POST /api/activities/[id]/participants — promise someone a place. */
export const POST = withPermission('org:write', async (request: NextRequest, session, context?: { params: Promise<{ id: string }> }) => {
  const { id } = await context!.params
  const body = await request.json()
  const participant = await prisma.$transaction(async (tx) => {
    const created = await addParticipant(tx, session, { ...body, activityId: id })
    await recordAudit(tx, {
      userId: session.userId, entityType: 'ACTIVITY_PARTICIPANT', entityId: created.id, action: 'CREATE',
      newValues: JSON.stringify({ activityId: id, personId: created.personId, capacity: created.capacity }),
      changedFields: ['personId', 'capacity'],
    })
    return created
  })
  return NextResponse.json({ success: true, participant }, { status: 201 })
})
