import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { queueNotification } from '@/lib/notification-outbox'
import { raiseQuestion, respondToQuestion, closeQuestion, squadQuestions } from '@/lib/review'

export const GET = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'selection:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const squadId = request.nextUrl.searchParams.get('squadId')
  if (!squadId) return NextResponse.json({ success: false, error: 'squadId is required' }, { status: 400 })
  const questions = await squadQuestions(prisma, squadId)
  return NextResponse.json({ success: true, questions })
})

export const POST = withPermission('selection:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const question = await prisma.$transaction(async (tx) => {
    const created = await raiseQuestion(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'REVIEW_QUESTION',
      entityId: created.id,
      action: 'RAISE',
      newValues: JSON.stringify({ personId: created.personId, issue: created.issue }),
      changedFields: ['personId', 'issue'],
    })
    // Route the question to the chair: the user who published this squad revision is the
    // authorised responder. The notification is queued in the SAME transaction, so it commits
    // with the question or not at all.
    const squad = await tx.squad.findFirst({ where: { id: created.squadId }, select: { publishedById: true } })
    if (squad?.publishedById && squad.publishedById !== session.userId) {
      await queueNotification(tx, {
        userId: squad.publishedById,
        channel: 'IN_APP',
        subject: 'A review question is waiting',
        body: `A reviewer raised a question about a player in squad revision ${created.squadId}.`,
      })
    }
    return created
  })
  return NextResponse.json({ success: true, question }, { status: 201 })
})
