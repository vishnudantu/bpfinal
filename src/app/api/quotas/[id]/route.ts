import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { hasPermission, hasRole } from '@/lib/auth-server'
import { ApiError, withApiHandler } from '@/lib/api-server'
import { assertQuotaCapacity } from '@/lib/capacity'
import { recordAudit } from '@/lib/audit'
import { ownedByTenant, requireTenantScope } from '@/lib/tenant-context'

interface Context { params: Promise<{ id: string }> }
const idSchema = z.string().trim().min(1).max(100)

const quotaUpdateSchema = z.object({
  matchId: idSchema.optional(),
  displayName: z.string().trim().min(2).max(500).optional(),
  description: z.string().trim().max(2000).nullish(),
  ownerId: z.string().trim().min(1).nullish(),
  isActive: z.boolean().optional(),
  allocations: z.array(z.object({
    ticketCategoryId: z.string().trim().min(1),
    allocatedQuantity: z.number().int().positive().max(2_000_000),
  }).strict()).optional(),
}).strict().refine((value) => Object.keys(value).filter((key) => key !== 'matchId').length > 0, 'At least one change is required')

export const PATCH = withApiHandler<Context>(async (request, session, context) => {
  if (!context) return NextResponse.json({ error: 'Quota ID required' }, { status: 400 })
  if (!hasPermission(session.permissions, 'quotas:write')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const id = idSchema.parse((await context.params).id)
  const input = quotaUpdateSchema.parse(await request.json())

  const quota = await prisma.$transaction(async (tx) => {
    const current = await tx.quotaPool.findUnique({ where: { id }, include: { quotaAllocations: true } })
    if (!current) return null
    if (input.ownerId) {
      const owner = await tx.user.findUnique({ where: { id: input.ownerId }, select: { isActive: true } })
      if (!owner?.isActive) throw new ApiError(400, 'Quota owner is not active')
    }
    if (input.allocations) {
      if (new Set(input.allocations.map(item => item.ticketCategoryId)).size !== input.allocations.length) {
        throw new ApiError(400, 'Each category may appear only once in a quota pool')
      }
      const categories = await tx.ticketCategory.findMany({
        where: { id: { in: input.allocations.map((item) => item.ticketCategoryId) } },
        select: { id: true, displayName: true, matchId: true, isActive: true },
      })
      if (categories.length !== input.allocations.length || categories.some((category) => category.matchId !== current.matchId || !category.isActive)) {
        throw new ApiError(400, 'Every quota category must be active and belong to the match')
      }
      const existing = new Map(current.quotaAllocations.map((allocation) => [allocation.ticketCategoryId, allocation]))
      const requestedIds = new Set(input.allocations.map((item) => item.ticketCategoryId))
      // Consumption history must survive edits: never drop a category that has
      // been consumed, and never allocate below what was already consumed.
      for (const allocation of current.quotaAllocations) {
        if (!requestedIds.has(allocation.ticketCategoryId) && allocation.consumedQuantity > 0) {
          throw new ApiError(409, 'A category with consumed quantity cannot be removed. Reduce its allocation instead.')
        }
      }
      for (const item of input.allocations) {
        const previous = existing.get(item.ticketCategoryId)
        if (previous && item.allocatedQuantity < previous.consumedQuantity) {
          throw new ApiError(409, `Allocation cannot be below the ${previous.consumedQuantity} already consumed for this category`)
        }
        await assertQuotaCapacity(tx, current.matchId, item.ticketCategoryId, item.allocatedQuantity, id, categories.find(category => category.id === item.ticketCategoryId)?.displayName ?? undefined)
      }
      await tx.quotaAllocation.deleteMany({ where: { quotaPoolId: id, consumedQuantity: 0, ticketCategoryId: { notIn: [...requestedIds] } } })
      for (const item of input.allocations) {
        await tx.quotaAllocation.upsert({
          where: { quotaPoolId_ticketCategoryId: { quotaPoolId: id, ticketCategoryId: item.ticketCategoryId } },
          update: { allocatedQuantity: item.allocatedQuantity },
          create: ownedByTenant({ quotaPoolId: id, ticketCategoryId: item.ticketCategoryId, allocatedQuantity: item.allocatedQuantity }),
        })
      }
    }
    const totalAllocation = input.allocations
      ? input.allocations.reduce((sum, item) => sum + item.allocatedQuantity, 0)
      : undefined
    const updated = await tx.quotaPool.update({
      where: { id },
      data: {
        displayName: input.displayName,
        description: input.description,
        ownerId: input.ownerId,
        isActive: input.isActive,
        ...(totalAllocation === undefined ? {} : { totalAllocation }),
      },
      include: {
        match: { select: { id: true, title: true } },
        owner: { select: { id: true, fullName: true, email: true } },
        quotaAllocations: { include: { ticketCategory: { select: { id: true, name: true, displayName: true } } } },
        childQuotas: { select: { id: true, name: true, displayName: true } },
        _count: { select: { quotaTransfersFrom: true, quotaTransfersTo: true } },
      },
    })
    await recordAudit(tx, {
      userId: session.userId, matchId: current.matchId, entityType: 'QUOTA', entityId: id, action: 'UPDATE',
      oldValues: JSON.stringify({ displayName: current.displayName, totalAllocation: current.totalAllocation, isActive: current.isActive }),
      newValues: JSON.stringify({ displayName: updated.displayName, totalAllocation: updated.totalAllocation, isActive: updated.isActive }),
      changedFields: Object.keys(input).filter((key) => key !== 'matchId'),
    })
    return updated
  })
  if (!quota) return NextResponse.json({ error: 'Quota pool not found' }, { status: 404 })
  return NextResponse.json({ success: true, quota })
})

export const DELETE = withApiHandler<Context>(async (_request, session, context) => {
  if (!context) return NextResponse.json({ error: 'Quota ID required' }, { status: 400 })
  if (!hasRole(session.roles, 'SUPER_ADMIN')) return NextResponse.json({ error: 'Only a super administrator can delete records' }, { status: 403 })
  // Deleting a tenant's records is tenant administration. It is refused in the platform
  // scope, where it would reach every tenant's rows and an id could name any tenant's record.
  requireTenantScope()
  const id = idSchema.parse((await context.params).id)
  const current = await prisma.quotaPool.findUnique({ where: { id }, select: { id: true, matchId: true, name: true, displayName: true } })
  if (!current) return NextResponse.json({ error: 'Quota pool not found' }, { status: 404 })
  const [allocations, transfers, inventory, children] = await Promise.all([
    prisma.quotaAllocation.count({ where: { quotaPoolId: id, consumedQuantity: { gt: 0 } } }),
    prisma.quotaTransfer.count({ where: { OR: [{ fromQuotaId: id }, { toQuotaId: id }] } }),
    prisma.inventoryPool.count({ where: { quotaPoolId: id } }),
    prisma.quotaPool.count({ where: { parentQuotaId: id } }),
  ])
  if (allocations + transfers + inventory + children > 0) {
    return NextResponse.json({ error: 'This quota has allocations, transfers, inventory, or child quotas and cannot be deleted. Deactivate it instead.' }, { status: 409 })
  }
  await prisma.$transaction(async (tx) => {
    await tx.quotaPool.delete({ where: { id } })
    await recordAudit(tx, {
      userId: session.userId, matchId: current.matchId, entityType: 'QUOTA', entityId: id, action: 'DELETE',
      oldValues: JSON.stringify(current), changedFields: ['id', 'name'],
    })
  })
  return NextResponse.json({ success: true })
})
