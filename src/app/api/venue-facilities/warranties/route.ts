import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { createVenueWarranty } from '@/lib/venue-facilities'

export const POST = withPermission('matches:write', async (request: NextRequest, session) => {
  const body = await request.json()

  const warranty = await prisma.$transaction(async (tx) => {
    const created = await createVenueWarranty(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'VENUE_WARRANTY',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ assetId: created.assetId, warrantyType: created.warrantyType, provider: created.provider }),
      changedFields: ['assetId', 'warrantyType', 'provider'],
    })
    return created
  })

  return NextResponse.json({ success: true, warranty }, { status: 201 })
})
