import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { createVenueZone, listVenueZones } from '@/lib/venue-facilities'

export const GET = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'matches:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const venueId = searchParams.get('venueId')
  if (!venueId) {
    return NextResponse.json({ success: false, error: 'venueId is required' }, { status: 400 })
  }

  const zones = await prisma.$transaction(async (tx) => {
    return listVenueZones(tx, venueId)
  })

  return NextResponse.json({ success: true, zones })
})

export const POST = withPermission('matches:write', async (request: NextRequest, session) => {
  const body = await request.json()

  const zone = await prisma.$transaction(async (tx) => {
    const created = await createVenueZone(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'VENUE_ZONE',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ venueId: created.venueId, code: created.code, zoneType: created.zoneType }),
      changedFields: ['venueId', 'code', 'zoneType'],
    })
    return created
  })

  return NextResponse.json({ success: true, zone }, { status: 201 })
})
