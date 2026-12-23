import { godModeUser } from '@/lib/god-mode'
import { Prisma } from '@prisma/client'
import { NextRequest, NextResponse } from 'next/server'
import { z, ZodError } from 'zod'
import { hasPermission, hasRole, withSessionOr, type SessionPayload } from '@/lib/auth-server'
import { queueNotification } from '@/lib/notification-outbox'
import {
  approvalActionSchema,
  buildApprovalActionSchema,
  approvalListQuerySchema,
  approvalRevisionSchema,
  assertApprovalSequence,
  assertApproverAssigned,
  assertDecisionQuantities,
  calculateApprovedTotals,
  LifecycleRuleError,
} from '@/lib/lifecycle-rules'
import { allocateFinalApproval } from '@/lib/final-approval-allocation'
import { prisma } from '@/lib/prisma'
import { recordAudit } from '@/lib/audit'
import { allOwnedByTenant } from '@/lib/tenant-context'

type Transaction = Prisma.TransactionClient

type ApprovalInput = z.infer<typeof approvalActionSchema>
type ApprovalStep = Prisma.ApprovalStepGetPayload<{
  include: {
    assignedRole: true
    stepDefinition: true
    workflow: true
    request: { include: { items: { include: { ticketCategory: true } }; approvalSteps: true } }
  }
}>
type RoleClient = Pick<Prisma.TransactionClient, 'roleAssignment'>

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    // Resolved once; everything below runs inside the session's tenant scope.
    return await withSessionOr(responseError('Unauthorized', 401), async (session) => {
    if (!hasPermission(session.permissions, 'approvals:read')) return responseError('Forbidden', 403)
    const query = approvalListQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams))
    const roleIds = await activeRoleIds(prisma, session.userId)
    // Super admins and escalation authorities oversee every pending step, not
    // only steps assigned to their own role — otherwise the auto-provisioned
    // APPROVAL_AUTHORITY steps are invisible to the seeded super admin.
    const overseeAll = hasRole(session.roles, 'SUPER_ADMIN') || hasPermission(session.permissions, 'approvals:escalate')
    const where = approvalWhere(session.userId, roleIds, query.status, overseeAll)
    const designatedUser = await godModeUser(prisma)
    const [steps, total] = await prisma.$transaction([
      prisma.approvalStep.findMany({
        where,
        include: {
          assignedRole: { select: { id: true, name: true, displayName: true } },
          assignedTo: { select: { id: true, fullName: true } },
          request: { include: {
            items: { include: { ticketCategory: { select: { id: true, name: true, displayName: true } } } },
            requester: { select: { id: true, fullName: true, mobileNumber: true } },
            match: { select: { id: true, title: true, matchDate: true } },
          } },
          stepDefinition: { select: { allowPartialApproval: true, allowReturnForClarification: true } },
        },
        orderBy: [{ deadlineAt: 'asc' }, { createdAt: 'asc' }],
        take: query.limit,
        skip: query.offset,
      }),
      prisma.approvalStep.count({ where }),
    ])
    return NextResponse.json({ success: true, steps: steps.map(step => ({ ...step,
      quickApproval: session.userId === designatedUser &&
        (step.assignedToId === session.userId || (step.assignedRoleId !== null && roleIds.includes(step.assignedRoleId))),
    })), total })
    })
  } catch (error: unknown) {
    return handleError(error, 'Failed to list approval steps')
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    // Resolved once; everything below runs inside the session's tenant scope.
    return await withSessionOr(responseError('Unauthorized', 401), async (session) => {
    if (!hasPermission(session.permissions, 'approvals:decide')) return responseError('Forbidden', 403)
    const body = await request.json()
    const withoutNotes = (body?.action === 'APPROVE' || body?.action === 'PARTIAL') && !body?.remarks?.trim?.()
    const allowQuick = withoutNotes && await godModeUser(prisma) === session.userId
    const input = z.union([approvalRevisionSchema, buildApprovalActionSchema(allowQuick)]).parse(body)
    const result = await prisma.$transaction(async (tx) => {
      if (allowQuick && await godModeUser(tx) !== session.userId) throw new LifecycleRuleError('GOD Mode is no longer enabled', 403)
      const roleIds = await activeRoleIds(tx, session.userId)
      const overseeAll = hasRole(session.roles, 'SUPER_ADMIN') || hasPermission(session.permissions, 'approvals:escalate')
      const step = overseeAll
        ? await tx.approvalStep.findUnique({ where: { id: input.stepId }, include: {
          assignedRole: true, stepDefinition: true, workflow: true,
          request: { include: { items: { include: { ticketCategory: true } }, approvalSteps: true } },
        } }).then((step) => {
          if (!step) throw new LifecycleRuleError('Approval step not found', 404)
          return step
        })
        : await findAssignedStep(tx, input.stepId, session.userId, roleIds)
      const mayEscalate = overseeAll && step.stepDefinition.allowEscalation && step.deadlineAt && step.deadlineAt <= new Date()
      const assigned = step.assignedToId === session.userId || (step.assignedRoleId !== null && roleIds.includes(step.assignedRoleId))
      if (input.action !== 'REVISE' && !input.remarks && !assigned) throw new LifecycleRuleError('Quick approval requires an assigned step', 403)
      if (!hasRole(session.roles, 'SUPER_ADMIN') && !mayEscalate) {
        if (!assigned) throw new LifecycleRuleError('This approval step is not assigned to the current user', 403)
        assertApproverAssigned(step, session.userId, session.roles)
      }
      if (!step.stepDefinition.isActive || !step.workflow.isActive) {
        throw new LifecycleRuleError('Approval workflow is inactive', 409)
      }
      assertApprovalSequence(step.request.approvalSteps, step.id)
      if (!['SUBMITTED', 'UNDER_REVIEW'].includes(step.request.status)) {
        throw new LifecycleRuleError('Request is no longer awaiting approval', 409)
      }
      if (input.requestVersion !== undefined && input.requestVersion !== step.request.version) {
        throw new LifecycleRuleError('The request changed. Refresh the approval queue and review it again.', 409)
      }
      if (input.action === 'REVISE') return reviseRequest(tx, step, input, session.userId)
      if (input.action === 'RETURN' && !step.stepDefinition.allowReturnForClarification) {
        throw new LifecycleRuleError('This step does not allow return for clarification', 409)
      }
      assertDecisionQuantities(step.request.items, input, step.stepDefinition.allowPartialApproval)
      await claimStepAndRequest(tx, step, input.action)
      const result = await (input.action === 'APPROVE' || input.action === 'PARTIAL'
        ? approveStep(tx, step, input, session)
        : closeRequest(tx, step, input, session))
      // The requester's notification is queued IN this transaction (the transactional outbox), so
      // it commits with the decision or not at all. It used to be sent after the transaction and
      // its failures were discarded, so a decision could be committed with its notification lost.
      if (result.requestStatus !== 'UNDER_REVIEW') await queueDecisionNotification(tx, step, result)
      return result
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
    return NextResponse.json({ success: true, ...result })
    })
  } catch (error: unknown) {
    return handleError(error, 'Failed to record approval decision')
  }
}

function approvalWhere(userId: string, roleIds: string[], status: 'PENDING' | 'IN_PROGRESS' | 'all', overseeAll = false): Prisma.ApprovalStepWhereInput {
  return {
    status: status === 'all' ? undefined : (status === 'PENDING' ? { in: ['PENDING', 'IN_PROGRESS'] } : status),
    ...(overseeAll ? {} : { OR: [
      { assignedToId: userId },
      ...(roleIds.length ? [{ assignedRoleId: { in: roleIds }, assignedRole: { isActive: true } }] : []),
    ] }),
  }
}

function findAssignedStep(tx: Transaction, stepId: string, userId: string, roleIds: string[]): Promise<ApprovalStep> {
  return tx.approvalStep.findFirst({
    where: { id: stepId, ...approvalWhere(userId, roleIds, 'all') },
    include: {
      assignedRole: true,
      stepDefinition: true,
      workflow: true,
      request: { include: { items: { include: { ticketCategory: true } }, approvalSteps: true } },
    },
  }).then((step) => {
    if (!step) throw new LifecycleRuleError('Approval step not found or not assigned', 404)
    return step
  })
}

async function claimStepAndRequest(tx: Transaction, step: ApprovalStep, action: ApprovalInput['action']): Promise<void> {
  const terminalStatus = action === 'APPROVE' ? 'APPROVED' : action === 'PARTIAL' ? 'PARTIAL' : action === 'REJECT' ? 'REJECTED' : 'RETURNED'
  const claimedRequest = await tx.request.updateMany({
    where: { id: step.requestId, status: step.request.status, version: step.request.version, totalApproved: step.request.totalApproved },
    data: { version: { increment: 1 } },
  })
  if (claimedRequest.count !== 1) throw new LifecycleRuleError('Request changed; retry the decision', 409)
  if (action === 'APPROVE' || action === 'PARTIAL') {
    const activeAllocations = await tx.allocation.count({ where: { requestId: step.requestId, status: { notIn: ['RELEASED', 'CANCELLED'] } } })
    if (activeAllocations > 0) throw new LifecycleRuleError('Request items with active allocations cannot be changed', 409)
  }
  const claimedStep = await tx.approvalStep.updateMany({
    where: { id: step.id, status: step.status, updatedAt: step.updatedAt },
    data: { status: terminalStatus, startedAt: step.startedAt ?? new Date(), completedAt: new Date() },
  })
  if (claimedStep.count !== 1) throw new LifecycleRuleError('Approval step changed; retry the decision', 409)
}

async function reviseRequest(
  tx: Transaction, step: ApprovalStep, input: z.infer<typeof approvalRevisionSchema>, userId: string,
) {
  const request = step.request
  const quantities = new Map(input.items.map((item) => [item.requestItemId, item.requestedQuantity]))
  if (quantities.size !== input.items.length || quantities.size !== request.items.length
    || request.items.some((item) => !quantities.has(item.id))) {
    throw new LifecycleRuleError('Enter one revised quantity for every item in this request', 400)
  }
  if ((request.preferredType ?? 'COMPLIMENTARY') === input.ticketType
    && request.items.every((item) => quantities.get(item.id) === item.requestedQuantity)) {
    throw new LifecycleRuleError('Change a requested quantity or the ticket type before saving', 400)
  }
  const activeAllocations = await tx.allocation.count({
    where: { requestId: request.id, status: { notIn: ['RELEASED', 'CANCELLED'] } },
  })
  if (activeAllocations || request.totalAllocated || request.totalIssued
    || request.items.some((item) => item.allocatedQuantity || item.issuedQuantity)) {
    throw new LifecycleRuleError('Requests with committed tickets cannot be revised here', 409)
  }
  const first = request.approvalSteps.reduce((earliest, candidate) => candidate.stepOrder < earliest.stepOrder ? candidate : earliest, step)
  const totalRequested = input.items.reduce((sum, item) => sum + item.requestedQuantity, 0)
  const claim = await tx.request.updateMany({
    where: { id: request.id, version: input.requestVersion, status: request.status },
    data: {
      totalRequested, preferredType: input.ticketType, totalApproved: 0, approvedAt: null,
      status: 'UNDER_REVIEW', fulfilmentStatus: 'PENDING', version: { increment: 1 },
    },
  })
  if (claim.count !== 1) throw new LifecycleRuleError('The request changed. Refresh and revise it again.', 409)
  for (const item of input.items) {
    await tx.requestItem.update({
      where: { id: item.requestItemId },
      data: { requestedQuantity: item.requestedQuantity, approvedQuantity: 0 },
    })
  }
  await tx.approvalStep.updateMany({
    where: { requestId: request.id },
    data: { status: 'PENDING', startedAt: null, completedAt: null },
  })
  await tx.approvalStep.update({ where: { id: first.id }, data: { status: 'IN_PROGRESS', startedAt: new Date() } })
  await recordAudit(tx, {
    userId, matchId: request.matchId, entityType: 'REQUEST', entityId: request.id, action: 'REVISE_REQUEST',
    reason: input.reason, changedFields: ['requestedQuantity', 'preferredType', 'approvalWorkflow'],
    oldValues: JSON.stringify({
      stepId: step.id, ticketType: request.preferredType, totalRequested: request.totalRequested,
      totalApproved: request.totalApproved,
      items: request.items.map(({ id, requestedQuantity, approvedQuantity }) => ({ requestItemId: id, requestedQuantity, approvedQuantity })),
    }),
    newValues: JSON.stringify({ stepId: first.id, ticketType: input.ticketType, totalRequested, totalApproved: 0, items: input.items }),
  })
  return { requestStatus: 'UNDER_REVIEW', totalRequested, totalApproved: 0 }
}

async function approveStep(tx: Transaction, step: ApprovalStep, input: ApprovalInput, session: SessionPayload) {
  const items = input.items ?? []
  const { totalApproved, isPartial } = calculateApprovedTotals(step.request.items, input)
  const nextStep = step.request.approvalSteps
    .filter((candidate) => candidate.stepOrder > step.stepOrder && candidate.status === 'PENDING')
    .sort((a, b) => a.stepOrder - b.stepOrder)[0]
  const requestStatus = nextStep ? 'UNDER_REVIEW' : (isPartial ? 'PARTIALLY_APPROVED' : 'APPROVED')
  const allocationId = nextStep ? undefined : await allocateFinalApproval(
    tx, step.request, step.id, session.userId, items, totalApproved,
  )
  for (const item of items) {
    await tx.requestItem.update({ where: { id: item.requestItemId }, data: {
      approvedQuantity: item.approvedQuantity,
      ...(allocationId ? { allocatedQuantity: item.approvedQuantity } : {}),
    } })
  }
  await createDecisions(tx, step, input, session.userId)
  await tx.request.update({ where: { id: step.requestId }, data: {
    totalApproved,
    status: requestStatus,
    ...(allocationId ? { totalAllocated: totalApproved, fulfilmentStatus: 'ALLOCATED' } : {}),
    approvedAt: nextStep ? step.request.approvedAt : new Date(),
  } })
  if (nextStep) {
    const advanced = await tx.approvalStep.updateMany({
      where: { id: nextStep.id, status: 'PENDING' },
      data: { status: 'IN_PROGRESS', startedAt: new Date() },
    })
    if (advanced.count !== 1) throw new LifecycleRuleError('Next approval step changed; retry the decision', 409)
  }
  const updatedStep = await tx.approvalStep.findUniqueOrThrow({ where: { id: step.id } })
  await audit(tx, session.userId, step.request.matchId, step.id, input.action, { status: step.status, requestStatus: step.request.status }, { status: input.action, requestStatus, totalApproved, allocationId })
  return { step: updatedStep, requestStatus, totalApproved, allocationId }
}

async function closeRequest(tx: Transaction, step: ApprovalStep, input: ApprovalInput, session: SessionPayload) {
  const requestStatus = input.action === 'REJECT' ? 'REJECTED' : 'RETURNED'
  await createDecisions(tx, step, input, session.userId)
  await tx.approvalStep.updateMany({
    where: { requestId: step.requestId, id: { not: step.id }, status: { in: ['PENDING', 'IN_PROGRESS'] } },
    data: { status: 'CANCELLED', completedAt: new Date() },
  })
  await tx.request.update({ where: { id: step.requestId }, data: {
    status: requestStatus,
    rejectedAt: input.action === 'REJECT' ? new Date() : step.request.rejectedAt,
    fulfilmentStatus: 'CANCELLED',
  } })
  const updatedStep = await tx.approvalStep.findUniqueOrThrow({ where: { id: step.id } })
  await audit(tx, session.userId, step.request.matchId, step.id, input.action, { status: step.status }, { status: input.action, requestStatus })
  return { step: updatedStep, requestStatus, totalApproved: step.request.totalApproved }
}

async function createDecisions(tx: Transaction, step: ApprovalStep, input: ApprovalInput, userId: string): Promise<void> {
  const items = input.items?.length ? input.items : [{ requestItemId: null, approvedQuantity: 0 }]
  await tx.approvalDecision.createMany({ data: allOwnedByTenant(items.map((item) => ({
    stepId: step.id,
    requestId: step.requestId,
    requestItemId: item.requestItemId,
    decidedById: userId,
    action: input.action,
    requestedQty: item.requestItemId
      ? step.request.items.find((requestItem) => requestItem.id === item.requestItemId)?.requestedQuantity ?? 0
      : step.request.totalRequested,
    approvedQty: item.approvedQuantity,
    rejectedQty: input.action === 'REJECT' ? step.request.totalRequested : 0,
    remarks: input.remarks,
    confidentialRemarks: input.confidentialRemarks,
    rulesApplied: `Request version ${step.request.version}`,
  }))) })
}

async function activeRoleIds(client: RoleClient, userId: string): Promise<string[]> {
  const assignments = await client.roleAssignment.findMany({
    where: {
      userId,
      isActive: true,
      scope: 'GLOBAL',
      matchId: null,
      role: { isActive: true },
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    },
    select: { roleId: true },
    distinct: ['roleId'],
  })
  return assignments.map((assignment) => assignment.roleId)
}

async function audit(tx: Transaction, userId: string, matchId: string, entityId: string, action: string, oldValues: object, newValues: object): Promise<void> {
  await recordAudit(tx, {
    userId,
    matchId,
    entityType: 'APPROVAL_STEP',
    entityId,
    action,
    oldValues: JSON.stringify(oldValues),
    newValues: JSON.stringify(newValues),
    changedFields: ['status'],
  })
}

function handleError(error: unknown, fallback: string): NextResponse {
  if (error instanceof ZodError) return NextResponse.json({ success: false, error: 'Invalid request data', details: error.flatten() }, { status: 400 })
  if (error instanceof SyntaxError) return responseError('Request body must be valid JSON', 400)
  if (error instanceof LifecycleRuleError) return responseError(error.message, error.status)
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') return responseError('Concurrent update detected; retry the request', 409)
  console.error(fallback, error)
  return responseError('Internal server error', 500)
}

function responseError(error: string, status: number): NextResponse {
  return NextResponse.json({ success: false, error }, { status })
}


/**
 * Queues the requester's notification for a decision, inside the decision's own transaction.
 *
 * Everything the message needs is already loaded on `step`: the request, its number, who created
 * it and the totals after the decision. Nothing is read a second time, so the notification
 * describes exactly the decision being committed. The wording is unchanged from before.
 *
 * The recipient is the requester. If they have no email address, the outbox records the
 * notification as skipped with that reason; it does not invent an address for them.
 */
async function queueDecisionNotification(
  tx: Transaction,
  step: ApprovalStep,
  result: { requestStatus: string; totalApproved: number },
): Promise<void> {
  const { requestNumber, createdById, totalRequested } = step.request
  const status = result.requestStatus.toLowerCase().replace('_', ' ')
  await queueNotification(tx, {
    userId: createdById,
    channel: 'EMAIL',
    subject: `Ticket request ${requestNumber} ${status}`,
    body: `Your request ${requestNumber} is ${status}. Approved ${result.totalApproved} of ${totalRequested} tickets.`,
  })
}
