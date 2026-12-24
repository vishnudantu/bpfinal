import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { ApiError } from '@/lib/api-core'
import { recordAudit } from '@/lib/audit'
import { requirePlatformAdministrator } from '@/lib/tenant-context'
import { retryProvisioning } from '@/lib/provisioning'

const NO_STORE = { 'Cache-Control': 'no-store' } as const

interface Context { params: Promise<{ id: string }> }

/**
 * GET  — the provisioning job for a tenant: its state, attempts, next run and last error.
 * POST — explicitly re-arm the job for retry (resets attempts and next run; bounded backoff
 *        still applies after the next failure). Idempotent: a repeated POST re-arms once.
 */
export const GET = withApiHandler<Context>(async (request: NextRequest, session, context) => {
  requirePlatformAdministrator(session)
  const tenantId = (await (context as Context).params).id
  const job = await prisma.provisioningJob.findFirst({ where: { tenantId }, orderBy: { createdAt: 'desc' } })
  return NextResponse.json({ success: true, job: job ?? null })
})

export const POST = withApiHandler<Context>(async (request: NextRequest, session, context) => {
  requirePlatformAdministrator(session)
  const tenantId = (await (context as Context).params).id
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } })
  if (!tenant) throw new ApiError(404, 'Tenant not found')

  const result = await prisma.$transaction(async (tx) => {
    const reArmed = await retryProvisioning(tx, session, tenantId)
    await recordAudit(tx, {
      userId: session.userId, entityType: 'PROVISIONING_JOB', entityId: reArmed.id,
      action: 'RETRY', newValues: JSON.stringify({ tenantId, state: reArmed.state }),
      changedFields: ['state'], severity: 'WARNING',
    })
    return reArmed
  })

  return NextResponse.json({ success: true, job: result }, { headers: NO_STORE })
})
