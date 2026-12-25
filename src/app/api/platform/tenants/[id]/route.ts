import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { requirePlatformAdministrator } from '@/lib/tenant-context'
import { z } from 'zod'

const updateTenantSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  shortName: z.string().trim().max(20).nullable().optional(),
  associationType: z.string().trim().max(80).nullable().optional(),
  sport: z.string().trim().max(80).nullable().optional(),
  state: z.string().trim().max(80).nullable().optional(),
})

/**
 * PATCH /api/platform/tenants/[id] — update tenant metadata.
 * Platform administrator only.
 */
export const PATCH = withApiHandler(async (request: NextRequest, session, context?: { params: Promise<{ id: string }> }) => {
  requirePlatformAdministrator(session)

  const { id } = (await context!.params)
  const body = await request.json()
  const data = updateTenantSchema.parse(body)

  const tenant = await prisma.tenant.findUnique({ where: { id }, select: { id: true, name: true } })
  if (!tenant) {
    return NextResponse.json({ success: false, error: 'Tenant not found' }, { status: 404 })
  }

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.tenant.update({
      where: { id },
      data,
      select: {
        id: true,
        name: true,
        slug: true,
        shortName: true,
        associationType: true,
        sport: true,
        state: true,
        isActive: true,
      },
    })

    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'TENANT',
      entityId: id,
      action: 'UPDATE',
      oldValues: JSON.stringify({ name: tenant.name }),
      newValues: JSON.stringify(data),
      changedFields: Object.keys(data),
    })

    return result
  })

  return NextResponse.json({ success: true, tenant: updated })
})
