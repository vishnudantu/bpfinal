import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { requirePlatformAdministrator } from '@/lib/tenant-context'

/**
 * POST /api/platform/tenants/[id]/pause — suspend a tenant.
 * Sets isActive = false and provisioningStatus = 'SUSPENDED'.
 * Platform administrator only.
 */
export const POST = withApiHandler(async (request: NextRequest, session, context?: { params: Promise<{ id: string }> }) => {
  requirePlatformAdministrator(session)

  const { id } = (await context!.params)

  const tenant = await prisma.tenant.findUnique({
    where: { id },
    select: { id: true, name: true, isActive: true, provisioningStatus: true },
  })
  if (!tenant) {
    return NextResponse.json({ success: false, error: 'Tenant not found' }, { status: 404 })
  }

  if (!tenant.isActive) {
    return NextResponse.json({ success: false, error: 'Tenant is already suspended' }, { status: 409 })
  }

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.tenant.update({
      where: { id },
      data: {
        isActive: false,
        deactivatedAt: new Date(),
        provisioningStatus: 'SUSPENDED',
      },
      select: { id: true, name: true, isActive: true, provisioningStatus: true },
    })

    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'TENANT',
      entityId: id,
      action: 'SUSPEND',
      oldValues: JSON.stringify({ isActive: tenant.isActive, provisioningStatus: tenant.provisioningStatus }),
      newValues: JSON.stringify({ isActive: false, provisioningStatus: 'SUSPENDED' }),
      changedFields: ['isActive', 'deactivatedAt', 'provisioningStatus'],
    })

    return result
  })

  return NextResponse.json({ success: true, tenant: updated })
})
