import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { createVenueInspection, listVenueInspections } from '@/lib/venue-facilities'

export const GET = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'matches:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const assetId = searchParams.get('assetId') ?? undefined
  const zoneId = searchParams.get('zoneId') ?? undefined

  const inspections = await prisma.$transaction(async (tx) => {
    return listVenueInspections(tx, { assetId, zoneId })
  })

  return NextResponse.json({ success: true, inspections })
})

export const POST = withPermission('matches:write', async (request: NextRequest, session) => {
  const body = await request.json()

  const inspection = await prisma.$transaction(async (tx) => {
    const created = await createVenueInspection(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'VENUE_INSPECTION',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ assetId: created.assetId, zoneId: created.zoneId, condition: created.condition }),
      changedFields: ['assetId', 'zoneId', 'condition'],
    })
    return created
  })

  return NextResponse.json({ success: true, inspection }, { status: 201 })
})
