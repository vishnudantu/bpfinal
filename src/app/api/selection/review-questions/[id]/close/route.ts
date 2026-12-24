import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { queueNotification } from '@/lib/notification-outbox'
import { closeQuestion } from '@/lib/review'

export const POST = withPermission('selection:decide', async (_request: NextRequest, session, context) => {
  const { id } = await (context as { params: Promise<{ id: string }> }).params
  const question = await prisma.$transaction(async (tx) => {
    const closed = await closeQuestion(tx, session, { questionId: id })
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'REVIEW_QUESTION',
      entityId: closed.id,
      action: 'CLOSE',
      newValues: JSON.stringify({ status: closed.status }),
      changedFields: ['status'],
    })
    // Notify the reviewer who raised the question that the chair has closed it.
    const raised = await tx.reviewQuestion.findFirst({ where: { id: id }, select: { raisedById: true } })
    if (raised?.raisedById && raised.raisedById !== session.userId) {
      await queueNotification(tx, {
        userId: raised.raisedById,
        channel: 'IN_APP',
        subject: 'Your review question was closed',
        body: 'The chair closed your review question.',
      })
    }
    return closed
  })
  return NextResponse.json({ success: true, question })
})
