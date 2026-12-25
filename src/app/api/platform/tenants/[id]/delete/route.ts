import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { requirePlatformAdministrator } from '@/lib/tenant-context'

/**
 * DELETE /api/platform/tenants/[id] — deactivate a tenant (soft delete).
 * Sets isActive = false. Does NOT delete the database or user data.
 * Platform administrator only.
 */
export const DELETE = withApiHandler(async (request: NextRequest, session, context?: { params: Promise<{ id: string }> }) => {
  requirePlatformAdministrator(session)

  const { id } = (await context!.params)

  const tenant = await prisma.tenant.findUnique({
    where: { id },
    select: { id: true, name: true, slug: true, isActive: true },
  })
  if (!tenant) {
    return NextResponse.json({ success: false, error: 'Tenant not found' }, { status: 404 })
  }

  if (!tenant.isActive) {
    return NextResponse.json({ success: false, error: 'Tenant is already deactivated' }, { status: 409 })
  }

  const deleted = await prisma.$transaction(async (tx) => {
    const result = await tx.tenant.update({
      where: { id },
      data: {
        isActive: false,
        deactivatedAt: new Date(),
      },
      select: { id: true, name: true, slug: true, isActive: true },
    })

    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'TENANT',
      entityId: id,
      action: 'DEACTIVATE',
      oldValues: JSON.stringify({ isActive: tenant.isActive }),
      newValues: JSON.stringify({ isActive: false }),
      changedFields: ['isActive', 'deactivatedAt'],
    })

    return result
  })

  return NextResponse.json({ success: true, tenant: deleted })
})
