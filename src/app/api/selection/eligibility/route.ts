import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { recordEligibility } from '@/lib/selection'

export const POST = withPermission('selection:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const check = await prisma.$transaction(async (tx) => {
    const created = await recordEligibility(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'ELIGIBILITY_CHECK',
      entityId: created.id,
      action: created.outcome,
      reason: created.reason ?? undefined,
      changedFields: ['outcome'],
    })
    return created
  })
  return NextResponse.json({ success: true, check }, { status: 201 })
})
