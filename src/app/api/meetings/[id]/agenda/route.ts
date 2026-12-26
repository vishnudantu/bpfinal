import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { addAgendaItem, carryForward } from '@/lib/governance'

/**
 * POST /api/meetings/[id]/agenda — add a matter to the agenda, after the last one.
 *
 * Passing `carriedFromId` marks it as carried forward from an earlier sitting, and records where it
 * came from. That link is what lets a reader follow a subject across months of meetings instead of
 * meeting it as though it were new.
 */
export const POST = withPermission('org:write', async (request: NextRequest, session, context?: { params: Promise<{ id: string }> }) => {
  const { id } = await context!.params
  const body = await request.json()
  const carriedFromId = typeof body?.carriedFromId === 'string' && body.carriedFromId.length > 0

  const item = await prisma.$transaction(async (tx) => {
    const created = carriedFromId
      ? await carryForward(tx, session, { ...body, meetingId: id })
      : await addAgendaItem(tx, session, { ...body, meetingId: id })

    await recordAudit(tx, {
      userId: session.userId, entityType: 'AGENDA_ITEM', entityId: created.id, action: 'CREATE',
      newValues: JSON.stringify({ meetingId: id, title: created.title, purpose: created.purpose, position: created.position }),
      changedFields: ['title', 'purpose'],
    })
    return created
  })

  return NextResponse.json({ success: true, item }, { status: 201 })
})