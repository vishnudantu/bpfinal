import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError } from './api-core'
import { ownedByTenant } from './tenant-context'

/**
 * Squad review governance (addendum §3 — "Governance and oversight").
 *
 * A reviewer raises a version-linked question about one player in one squad revision. The chair
 * records a response with a disposition and supporting evidence. An answer is DISTINCT from
 * closure: a question can be answered and stay open, or be closed without an answer.
 */

export class ReviewError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'ReviewError'
  }
}

export const QUESTION_STATUS = ['OPEN', 'ANSWERED', 'CLOSED'] as const
export const DISPOSITIONS = ['ACCEPTED', 'REJECTED', 'REFERRED', 'NO_CHANGE'] as const

export const raiseQuestionSchema = z.object({
  squadId: z.string().min(1),
  personId: z.string().min(1),
  alternativePersonId: z.string().optional(),
  issue: z.string().trim().min(5).max(2000),
  evidence: z.string().trim().max(2000).optional(),
  dueDate: z.coerce.date().optional(),
})

export const respondSchema = z.object({
  questionId: z.string().min(1),
  answer: z.string().trim().max(2000).optional(),
  disposition: z.enum(DISPOSITIONS),
  evidence: z.array(z.string()).max(20).optional(),
})

export const closeQuestionSchema = z.object({
  questionId: z.string().min(1),
})

export type ReviewTx = Pick<
  Prisma.TransactionClient,
  'reviewQuestion' | 'reviewResponse' | 'squad' | 'person' | 'user'
>

type Actor = { userId: string }

/** Raises a review question against one player in one squad revision, routed to the chair. */
export async function raiseQuestion(tx: ReviewTx, session: Actor, input: unknown) {
  const data = raiseQuestionSchema.parse(input)

  const squad = await tx.squad.findFirst({ where: { id: data.squadId }, select: { id: true } })
  if (!squad) throw new ReviewError(404, 'Squad revision not found')

  const person = await tx.person.findFirst({ where: { id: data.personId }, select: { id: true } })
  if (!person) throw new ReviewError(404, 'Player not found')

  if (data.alternativePersonId) {
    const alternative = await tx.person.findFirst({ where: { id: data.alternativePersonId }, select: { id: true } })
    if (!alternative) throw new ReviewError(404, 'Alternative player not found')
  }

  return tx.reviewQuestion.create({
    data: ownedByTenant({
      squadId: data.squadId,
      personId: data.personId,
      alternativePersonId: data.alternativePersonId ?? null,
      issue: data.issue,
      evidence: data.evidence ?? null,
      dueDate: data.dueDate ?? null,
      status: 'OPEN',
      raisedById: session.userId,
    }),
    include: { person: { select: { id: true, fullName: true } }, alternative: { select: { id: true, fullName: true } } },
  })
}

/**
 * Records the chair's response. The question is marked ANSWERED but remains OPEN-able for
 * further scrutiny: an answer is distinct from closure. The response is a new row, never an edit.
 */
export async function respondToQuestion(tx: ReviewTx, session: Actor, input: unknown) {
  const data = respondSchema.parse(input)

  const question = await tx.reviewQuestion.findFirst({ where: { id: data.questionId }, select: { id: true, status: true } })
  if (!question) throw new ReviewError(404, 'Question not found')
  if (question.status === 'CLOSED') throw new ReviewError(409, 'This question is already closed')

  const response = await tx.reviewResponse.create({
    data: ownedByTenant({
      questionId: data.questionId,
      answer: data.answer ?? null,
      disposition: data.disposition,
      evidence: data.evidence ?? [],
      respondedById: session.userId,
    }),
  })

  await tx.reviewQuestion.update({ where: { id: data.questionId }, data: { status: 'ANSWERED' } })
  return response
}

/** Closes a question. Closure is a state change, distinct from answering. */
export async function closeQuestion(tx: ReviewTx, _session: Actor, input: unknown) {
  const { questionId } = closeQuestionSchema.parse(input)
  const question = await tx.reviewQuestion.findFirst({ where: { id: questionId }, select: { id: true, status: true } })
  if (!question) throw new ReviewError(404, 'Question not found')
  if (question.status === 'CLOSED') throw new ReviewError(409, 'This question is already closed')
  return tx.reviewQuestion.update({ where: { id: questionId }, data: { status: 'CLOSED' } })
}

/** All questions for a squad revision, with their responses, for the chair's inbox. */
export async function squadQuestions(tx: ReviewTx, squadId: string) {
  const questions = await tx.reviewQuestion.findMany({
    where: { squadId },
    orderBy: { raisedAt: 'desc' },
    include: {
      person: { select: { id: true, fullName: true } },
      alternative: { select: { id: true, fullName: true } },
      responses: { orderBy: { respondedAt: 'desc' }, include: { responder: { select: { id: true, fullName: true } } } },
    },
    take: 100,
  })
  return questions
}
