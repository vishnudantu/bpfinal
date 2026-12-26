import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { closeAction } from '@/lib/governance'

/**
 * PATCH /api/meetings/[id]/actions/[actionId] — progress or close a follow-up.
 *
 * Closing requires saying what was actually done. A closure note is the difference between "this
 * was done" and "someone ticked a box", and it is the only part of an action a future reader can
 * rely on when the person who owned it has left.
 */
export const PATCH = withPermission('org:write', async (request: NextRequest, session, context?: { params: Promise<{ id: string; actionId: string }> }) => {
  const { id, actionId } = await context!.params
  const body = await request.json()

  const action = await prisma.$transaction(async (tx) => {
    const updated = await closeAction(tx, session, { ...body, actionId })
    await recordAudit(tx, {
      userId: session.userId, entityType: 'MEETING_ACTION', entityId: actionId, action: 'UPDATE',
      oldValues: JSON.stringify({ meetingId: id, status: body.status ?? null }),
      newValues: JSON.stringify({ status: updated.status, closureNote: updated.closureNote, closedOn: updated.closedOn }),
      changedFields: ['status', 'closureNote'], severity: 'WARNING',
    })
    return updated
  })

  return NextResponse.json({ success: true, action })
})