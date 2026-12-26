import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { assignAction } from '@/lib/governance'

/**
 * POST /api/meetings/[id]/actions — assign a follow-up responsibility.
 *
 * The owner is a person, not a role. An action recorded against "the office" rather than a name is
 * an action nobody owns, which is how a decision quietly becomes a memory.
 */
export const POST = withPermission('org:write', async (request: NextRequest, session, context?: { params: Promise<{ id: string }> }) => {
  const { id } = await context!.params
  const body = await request.json()

  const action = await prisma.$transaction(async (tx) => {
    const created = await assignAction(tx, session, { ...body, meetingId: id })
    await recordAudit(tx, {
      userId: session.userId, entityType: 'MEETING_ACTION', entityId: created.id, action: 'CREATE',
      newValues: JSON.stringify({
        meetingId: id, title: created.title, ownerId: created.ownerId,
        dueOn: created.dueOn, decisionId: created.decisionId,
      }),
      changedFields: ['title', 'ownerId', 'dueOn'],
    })
    return created
  })

  return NextResponse.json({ success: true, action }, { status: 201 })
})