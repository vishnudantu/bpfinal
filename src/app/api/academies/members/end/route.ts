import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { endCohortMembership } from '@/lib/academies'

export const POST = withPermission('person:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const member = await prisma.$transaction(async (tx) => {
    const updated = await endCohortMembership(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'COHORT_MEMBER',
      entityId: updated.id,
      action: 'UPDATE',
      oldValues: JSON.stringify({ status: 'ACTIVE' }),
      newValues: JSON.stringify({ status: updated.status, releaseReason: updated.releaseReason }),
      changedFields: ['status', 'releaseReason'],
    })
    return updated
  })
  return NextResponse.json({ success: true, member })
})
