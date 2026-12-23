import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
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
    return closed
  })
  return NextResponse.json({ success: true, question })
})
