import { Prisma } from '@prisma/client'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { districtWebhookCredentials, getTenantConfig, configValue } from '@/lib/integrations'
import { identifyWebhookTenant, signatureMatches } from '@/lib/webhook-identity'
import { runWithTenantScope } from '@/lib/tenant-context'
import { recordAudit } from '@/lib/audit'

/**
 * District by Zomato partner webhook. Expects the tenant's secret either as a Bearer token or
 * as an HMAC-SHA256 signature over the raw body.
 *
 * A sale is of ONE tenant's inventory, and the secret says whose: each tenant that uses
 * District is given its own. The tenant is identified from the secret before anything is read
 * or written, and the whole request then runs in that tenant's scope. Nothing about the tenant
 * is taken from the payload, so a match or category id belonging to another tenant can never
 * be sold from here. A secret that is unknown, or shared by two tenants, identifies nobody and
 * the request is refused.
 *
 * Dry-run/validate mode is the default: nothing is written until the tenant enables live sales.
 */
const saleItemSchema = z.object({
  matchId: z.string().min(1).max(100),
  ticketCategoryId: z.string().min(1).max(100),
  quantity: z.number().int().positive().max(10_000),
  externalOrderId: z.string().min(1).max(200),
  buyerName: z.string().trim().max(200).nullish(),
  buyerMobile: z.string().trim().max(30).nullish(),
}).strict()

const payloadSchema = z.object({
  event: z.enum(['SALE', 'REFUND', 'VALIDATE']).default('SALE'),
  items: z.array(saleItemSchema).min(1).max(500),
}).strict()

/**
 * The tenant this request is for, proven by its secret.
 *
 * The credential store is read in the platform scope because no tenant is known yet; it
 * returns only this one kind of secret. The presented credential is taken from the Bearer
 * token, or verified as a signature over the raw body against each tenant's secret.
 */
async function authenticate(request: NextRequest, rawBody: string): Promise<string | null> {
  const credentials = await districtWebhookCredentials()
  if (credentials.length === 0) return null

  const bearer = request.headers.get('authorization')
  if (bearer?.startsWith('Bearer ')) {
    return identifyWebhookTenant(bearer.slice('Bearer '.length), credentials)?.tenantId ?? null
  }

  const signature = request.headers.get('x-district-signature') || request.headers.get('x-signature')
  if (!signature) return null
  // A signature identifies the tenant whose secret verifies it. Two tenants' secrets verifying
  // the same signature would identify neither, as with a shared secret.
  const verified = credentials.filter((credential) => signatureMatches(rawBody, credential.secret, signature))
  return verified.length === 1 ? verified[0].tenantId : null
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const rawBody = await request.text()

  const tenantId = await authenticate(request, rawBody)
  if (!tenantId) {
    // The same answer whether no tenant is configured, the secret is unknown, or it is shared:
    // the response never says which tenants exist.
    return NextResponse.json({ error: 'Invalid webhook credentials' }, { status: 401 })
  }

  let payload: z.infer<typeof payloadSchema>
  try {
    payload = payloadSchema.parse(JSON.parse(rawBody))
  } catch {
    return NextResponse.json({ error: 'Invalid webhook payload' }, { status: 400 })
  }

  // From here on everything is that tenant's: reads, writes and the audit trail.
  return runWithTenantScope({ kind: 'tenant', tenantId }, async () => {
    const config = await getTenantConfig()
    const live = configValue(config, 'integration.district.live', 'DISTRICT_LIVE') === 'true'
    const results: Array<{ ticketCategoryId: string; applied: boolean; remaining: number | null; reason?: string }> = []

    for (const item of payload.items) {
      // Refunds need a recorded sale-to-pool mapping before stock can be released.
      if (payload.event === 'REFUND') {
        results.push({ ticketCategoryId: item.ticketCategoryId, applied: false, remaining: null, reason: 'refund_requires_reconciliation' })
        continue
      }
      const where = {
        matchId: item.matchId, ticketCategoryId: item.ticketCategoryId,
        ticketPurpose: 'PURCHASE', isQuotaPool: false, quotaPoolId: null,
      }
      if (payload.event === 'VALIDATE' || !live) {
        const pool = await prisma.inventoryPool.aggregate({ where, _sum: { availableQuantity: true } })
        const remaining = Math.max(0, pool._sum.availableQuantity ?? 0)
        results.push({
          ticketCategoryId: item.ticketCategoryId, applied: false, remaining,
          reason: remaining >= item.quantity ? 'validated' : 'insufficient_availability',
        })
        continue
      }

      try {
        const result = await prisma.$transaction(async (tx) => {
          // Idempotency on the provider's order id so retries never double-sell. Scoped to this
          // tenant, so another tenant's order with the same id is not mistaken for a retry.
          const existing = await tx.auditEvent.findFirst({
            where: { entityType: 'DISTRICT_SALE', entityId: item.externalOrderId },
            select: { id: true },
          })
          if (existing) return { ticketCategoryId: item.ticketCategoryId, applied: false, remaining: null, reason: 'duplicate' }

          const pools = await tx.inventoryPool.findMany({
            where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          })
          if (pools.reduce((sum, pool) => sum + Math.max(0, pool.availableQuantity), 0) < item.quantity) {
            throw new Error('Insufficient availability')
          }
          let unsold = item.quantity
          const soldByPool: { poolId: string; quantity: number }[] = []
          for (const pool of pools) {
            const quantity = Math.min(pool.availableQuantity, unsold)
            if (quantity <= 0) continue
            const updated = await tx.inventoryPool.updateMany({
              where: { ...where, id: pool.id, availableQuantity: { gte: quantity } },
              data: { issuedQuantity: { increment: quantity }, availableQuantity: { decrement: quantity } },
            })
            if (updated.count !== 1) throw new Error('Inventory changed; retry sale')
            soldByPool.push({ poolId: pool.id, quantity })
            unsold -= quantity
            if (unsold === 0) break
          }
          const aggregate = await tx.inventoryPool.aggregate({ where, _sum: { availableQuantity: true } })
          const remaining = Math.max(0, aggregate._sum.availableQuantity ?? 0)
          await recordAudit(tx, {
            entityType: 'DISTRICT_SALE', entityId: item.externalOrderId, action: payload.event,
            newValues: JSON.stringify({ matchId: item.matchId, ticketCategoryId: item.ticketCategoryId, quantity: item.quantity, buyerName: item.buyerName, soldByPool }),
            changedFields: ['issuedQuantity'],
          })
          return { ticketCategoryId: item.ticketCategoryId, applied: true, remaining }
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
        results.push(result)
      } catch (error: unknown) {
        results.push({ ticketCategoryId: item.ticketCategoryId, applied: false, remaining: null, reason: error instanceof Error ? error.message : 'failed' })
      }
    }

    return NextResponse.json({ success: true, live, event: payload.event, results })
  })
}
