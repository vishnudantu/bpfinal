import { purposeAllocations, purposeBalances } from '@/lib/purpose-balances'
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { hasPermission } from '@/lib/auth-server'
import { withApiHandler } from '@/lib/api-server'
import { purchaseIssueValue } from '@/lib/issued-value'
import { currentTenantScope } from '@/lib/tenant-context'
import { detailViews, readReportDetail } from '@/lib/report-detail'
import { z } from 'zod'

const querySchema = z.object({ category: z.string().min(1).optional(), search: z.string().trim().max(200).optional(), view: z.enum(detailViews).optional(), matchId: z.string().trim().min(1).optional() }).strict()

export const GET = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'reports:read')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { matchId, view, search, category } = querySchema.parse(Object.fromEntries(request.nextUrl.searchParams))
  // The session's own scope restricts every read: a tenant user sees its tenant, the platform
  // administrator sees all tenants. The set-off is a tenant's own pricing policy, so it is only
  // looked up — and only meaningful — when the caller is a tenant user.
  const scope = currentTenantScope()
  const tenantId = scope.kind === 'tenant' ? scope.tenantId : undefined
  return prisma.$transaction(async tx => {
    const detail = view ? await readReportDetail(tx, view, matchId, search, category) : undefined
    const where = matchId ? { matchId } : {}
    const [requests, matches, inventory, quotas, allocations, issuances] = await Promise.all([
      tx.request.aggregate({ where, _count: { _all: true }, _sum: { totalRequested: true, totalApproved: true, totalAllocated: true, totalIssued: true, totalDelivered: true } }),
      tx.match.findMany({ select: { id: true, title: true, matchDate: true, status: true }, orderBy: { matchDate: 'desc' }, take: 100 }),
      tx.inventoryPool.aggregate({ where, _sum: { totalQuantity: true, availableQuantity: true, allocatedQuantity: true, issuedQuantity: true } }),
      tx.quotaPool.aggregate({ where, _sum: { totalAllocation: true, consumedQuantity: true } }),
      tx.allocation.aggregate({ where, _count: { _all: true }, _sum: { totalQuantity: true } }),
      tx.ticketIssuance.aggregate({ where, _count: { _all: true }, _sum: { quantity: true } }),
    ])
    const byCategory = await tx.ticketCategory.findMany({
      where,
      select: {
        id: true, name: true, displayName: true,
        requestItems: { select: { requestedQuantity: true, approvedQuantity: true, allocatedQuantity: true, issuedQuantity: true } },
        inventoryPools: { select: { availableQuantity: true } },
      }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    })
    const pools = await tx.inventoryPool.findMany({
      where,
      select: { allocations: purposeAllocations, availableQuantity: true, allocatedQuantity: true, purchaseQuantity: true, complimentaryQuantity: true, ticketPurpose: true, pricingUnit: true, totalQuantity: true, faceValue: true, issuedQuantity: true },
    })
    // A tenant's own set-off. With no tenant (platform administrator) there is no single policy to apply.
    const setoff = tenantId
      ? await tx.systemSetting.findUnique({ where: { tenantId_key: { tenantId, key: 'pricing.complimentary_setoff_per_ticket' } }, select: { value: true } })
      : null
    const setoffPerTicket = Number(setoff?.value || 499)
    const purposeBreakdown = pools.reduce((acc, pool) => {
      const purpose = pool.ticketPurpose === 'COMPLIMENTARY' || pool.ticketPurpose === 'PURCHASE'
        ? pool.ticketPurpose : pool.ticketPurpose === 'MIXED' ? 'MIXED' : 'UNCLASSIFIED'
      const bucket = acc[purpose] ?? { pools: 0, issued: 0, value: 0 }
      bucket.pools += 1
      bucket.issued += pool.issuedQuantity
      if (purpose === 'COMPLIMENTARY' && bucket.value !== null) bucket.value += setoffPerTicket * pool.issuedQuantity
      if (pool.issuedQuantity > 0 && purpose !== 'COMPLIMENTARY') {
        const balance = purposeBalances(pool)
        const sale = purchaseIssueValue({ ...pool, issuedQuantity: balance.purchaseIssued })
        const value = sale !== null && balance.complimentaryIssued + balance.purchaseIssued === pool.issuedQuantity
          ? sale + balance.complimentaryIssued * setoffPerTicket : null
        bucket.value = value === null || bucket.value === null ? null : bucket.value + value
      }
      acc[purpose] = bucket
      return acc
    }, {} as Record<string, { pools: number; issued: number; value: number | null }>)
    return NextResponse.json({ success: true, matches, detail, summary: {
      requests: requests._count._all,
      requested: requests._sum.totalRequested || 0,
      approved: requests._sum.totalApproved || 0,
      allocated: requests._sum.totalAllocated || 0,
      issued: requests._sum.totalIssued || 0,
      delivered: requests._sum.totalDelivered || 0,
      inventory: inventory._sum.totalQuantity || 0,
      available: inventory._sum.availableQuantity || 0,
      quotaAllocated: quotas._sum.totalAllocation || 0,
      quotaConsumed: quotas._sum.consumedQuantity || 0,
      allocationRecords: allocations._count._all,
      issuanceRecords: issuances._count._all,
      purposeBreakdown,
      complimentarySetoffPerTicket: setoffPerTicket,
    }, categories: byCategory.map((category) => ({
      id: category.id,
      name: category.displayName,
      requested: category.requestItems.reduce((sum, item) => sum + item.requestedQuantity, 0),
      approved: category.requestItems.reduce((sum, item) => sum + item.approvedQuantity, 0),
      allocated: category.requestItems.reduce((sum, item) => sum + item.allocatedQuantity, 0),
      issued: category.requestItems.reduce((sum, item) => sum + item.issuedQuantity, 0),
      available: category.inventoryPools.reduce((sum, pool) => sum + pool.availableQuantity, 0),
    })) })
  }, { isolationLevel: 'RepeatableRead' })
})
