import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { respondToQuestion } from '@/lib/review'

export const POST = withPermission('selection:decide', async (request: NextRequest, session, context) => {
  const { id } = await (context as { params: Promise<{ id: string }> }).params
  const body = await request.json()
  const response = await prisma.$transaction(async (tx) => {
    const created = await respondToQuestion(tx, session, { ...body, questionId: id })
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'REVIEW_RESPONSE',
      entityId: created.id,
      action: 'RESPOND',
      newValues: JSON.stringify({ questionId: created.questionId, disposition: created.disposition }),
      changedFields: ['disposition'],
    })
    return created
  })
  return NextResponse.json({ success: true, response }, { status: 201 })
})
