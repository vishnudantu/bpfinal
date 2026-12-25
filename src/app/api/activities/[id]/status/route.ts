import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { changeStatus } from '@/lib/activities'

/**
 * POST /api/activities/[id]/status — move an activity forward.
 *
 * Backwards is refused, and a completed or cancelled activity cannot be reopened: doing so would
 * rewrite what happened rather than record it.
 */
export const POST = withPermission('org:write', async (request: NextRequest, session, context?: { params: Promise<{ id: string }> }) => {
  const { id } = await context!.params
  const body = await request.json()
  const activity = await prisma.$transaction(async (tx) => {
    const updated = await changeStatus(tx, session, { ...body, activityId: id })
    await recordAudit(tx, {
      userId: session.userId, entityType: 'ACTIVITY', entityId: updated.id, action: 'UPDATE',
      newValues: JSON.stringify({ status: updated.status }), changedFields: ['status'], severity: 'WARNING',
    })
    return updated
  })
  return NextResponse.json({ success: true, activity })
})
