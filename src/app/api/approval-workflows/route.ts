import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { hasPermission } from '@/lib/auth-server'
import { withApiHandler } from '@/lib/api-server'
import { workflowStepsSchema } from '@/lib/validation'
import { recordAudit } from '@/lib/audit'
import { ownedByTenant } from '@/lib/tenant-context'

const workflowUpsertSchema = z.object({
  matchId: z.string().trim().min(1).max(100),
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(1000).nullish(),
  isDefault: z.boolean().default(true),
  steps: workflowStepsSchema,
}).strict()

export const GET = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'approvals:read')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const matchId = z.string().trim().min(1).max(100).parse(request.nextUrl.searchParams.get('matchId'))
  const workflows = await prisma.approvalWorkflow.findMany({
    where: { matchId },
    include: {
      steps: {
        orderBy: { stepOrder: 'asc' },
        include: {
          approverRole: { select: { id: true, name: true, displayName: true } },
        },
      },
    },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
  })
  return NextResponse.json({ success: true, workflows })
})

export const POST = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'approvals:configure')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const data = workflowUpsertSchema.parse(await request.json())
  const result = await prisma.$transaction(async (tx) => {
    const match = await tx.match.findUnique({ where: { id: data.matchId }, select: { id: true, title: true } })
    if (!match) return null
    const roleIds = [...new Set(data.steps.map((step) => step.approverRoleId).filter(Boolean))] as string[]
    if (roleIds.length) {
      const roles = await tx.role.findMany({ where: { id: { in: roleIds }, isActive: true }, select: { id: true } })
      if (roles.length !== roleIds.length) throw new Error('One or more approver roles are invalid or inactive')
    }
    if (data.isDefault) await tx.approvalWorkflow.updateMany({ where: { matchId: data.matchId, isDefault: true }, data: { isDefault: false } })
    const workflow = await tx.approvalWorkflow.create({
      data: ownedByTenant({
        matchId: data.matchId, name: data.name, description: data.description, isDefault: data.isDefault,
        // A nested create derives its tenant from the parent through the composite foreign key;
        // the child must not be given one.
        steps: { create: data.steps },
      }),
      include: { steps: { orderBy: { stepOrder: 'asc' }, include: { approverRole: true } } },
    })
    await recordAudit(tx, {
      userId: session.userId, matchId: data.matchId, entityType: 'APPROVAL_WORKFLOW', entityId: workflow.id, action: 'CREATE',
      newValues: JSON.stringify({ name: data.name, steps: data.steps.map((step) => ({ order: step.stepOrder, name: step.name, roleId: step.approverRoleId })) }),
      changedFields: ['name', 'steps'],
    })
    return workflow
  })
  if (!result) return NextResponse.json({ error: 'Match not found' }, { status: 404 })
  return NextResponse.json({ success: true, workflow: result }, { status: 201 })
})
