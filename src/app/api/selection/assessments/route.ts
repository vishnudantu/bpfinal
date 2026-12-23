import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { recordAssessment } from '@/lib/selection'

export const POST = withPermission('selection:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const assessment = await prisma.$transaction(async (tx) => {
    const created = await recordAssessment(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'ASSESSMENT',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ nominationId: created.nominationId, assessorId: created.assessorId }),
      changedFields: ['nominationId'],
    })
    return created
  })
  return NextResponse.json({ success: true, assessment }, { status: 201 })
})
