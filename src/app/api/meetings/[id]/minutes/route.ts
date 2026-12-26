import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { recordMinutes } from '@/lib/governance'

/**
 * POST /api/meetings/[id]/minutes — record the minutes, and optionally adopt them.
 *
 * Drafting and adopting are different acts, so they are recorded differently. An association's
 * authority comes from the adoption, not from the text existing, so a meeting can sit at
 * MINUTES_DRAFTED and that difference survives in the data rather than being implied.
 */
export const POST = withPermission('org:write', async (request: NextRequest, session, context?: { params: Promise<{ id: string }> }) => {
  const { id } = await context!.params
  const body = await request.json()

  const meeting = await prisma.$transaction(async (tx) => {
    const updated = await recordMinutes(tx, session, { ...body, meetingId: id })
    await recordAudit(tx, {
      userId: session.userId, entityType: 'MEETING', entityId: updated.id, action: 'UPDATE',
      newValues: JSON.stringify({ status: updated.status, adoptedOn: updated.adoptedOn }),
      changedFields: ['minutes', 'status', 'adoptedOn'], severity: 'WARNING',
    })
    return updated
  })

  return NextResponse.json({ success: true, meeting })
})