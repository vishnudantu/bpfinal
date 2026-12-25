import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { endMembership } from '@/lib/people'

/**
 * POST /api/memberships/[id]/end — close a term.
 *
 * The row is kept. It is the record of who served that unit and when, and deleting it would make
 * the history wrong rather than absent.
 */
export const POST = withPermission('org:write', async (request: NextRequest, session, context?: { params: Promise<{ id: string }> }) => {
  const { id } = await context!.params
  const body = await request.json()

  const membership = await prisma.$transaction(async (tx) => {
    const ended = await endMembership(tx, session, { ...body, membershipId: id })
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'PERSON_MEMBERSHIP',
      entityId: ended.id,
      action: 'UPDATE',
      newValues: JSON.stringify({ endsOn: ended.endsOn, status: ended.status }),
      changedFields: ['endsOn', 'status'],
      severity: 'WARNING',
    })
    return ended
  })

  return NextResponse.json({ success: true, membership })
})