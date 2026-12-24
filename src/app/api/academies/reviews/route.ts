import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { recordReview } from '@/lib/academies'

export const POST = withPermission('person:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const review = await prisma.$transaction(async (tx) => {
    const created = await recordReview(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'DEVELOPMENT_REVIEW',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ planId: created.planId, disposition: created.disposition }),
      changedFields: ['planId', 'disposition'],
    })
    return created
  })
  return NextResponse.json({ success: true, review }, { status: 201 })
})
