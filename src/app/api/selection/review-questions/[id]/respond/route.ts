import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { queueNotification } from '@/lib/notification-outbox'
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
    // Notify the reviewer who raised the question that the chair has responded.
    const question = await tx.reviewQuestion.findFirst({ where: { id: id }, select: { raisedById: true } })
    if (question?.raisedById && question.raisedById !== session.userId) {
      await queueNotification(tx, {
        userId: question.raisedById,
        channel: 'IN_APP',
        subject: 'Your review question was answered',
        body: `The chair responded to your question (${created.disposition}).`,
      })
    }
    return created
  })
  return NextResponse.json({ success: true, response }, { status: 201 })
})
