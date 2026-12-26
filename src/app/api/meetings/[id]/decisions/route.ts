import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { recordDecision } from '@/lib/governance'

/**
 * POST /api/meetings/[id]/decisions — record what the body decided.
 *
 * There is deliberately no update path for a decision. A council that revisits one records a new
 * decision against the same agenda item, so the file shows both what was decided and what replaced
 * it. Editing the original would destroy exactly the record that makes it worth keeping.
 */
export const POST = withPermission('org:write', async (request: NextRequest, session, context?: { params: Promise<{ id: string }> }) => {
  const { id } = await context!.params
  const body = await request.json()

  const decision = await prisma.$transaction(async (tx) => {
    const created = await recordDecision(tx, session, { ...body, meetingId: id })
    await recordAudit(tx, {
      userId: session.userId, entityType: 'MEETING_DECISION', entityId: created.id, action: 'CREATE',
      newValues: JSON.stringify({
        meetingId: id, disposition: created.disposition,
        resolutionReference: created.resolutionReference, agendaItemId: created.agendaItemId,
      }),
      changedFields: ['disposition', 'resolution'], severity: 'WARNING',
    })
    return created
  })

  return NextResponse.json({ success: true, decision }, { status: 201 })
})