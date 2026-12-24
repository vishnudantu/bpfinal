import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { createVenueAsset, listVenueAssets } from '@/lib/venue-facilities'

export const GET = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'matches:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const zoneId = searchParams.get('zoneId')
  if (!zoneId) {
    return NextResponse.json({ success: false, error: 'zoneId is required' }, { status: 400 })
  }

  const assets = await prisma.$transaction(async (tx) => {
    return listVenueAssets(tx, zoneId)
  })

  return NextResponse.json({ success: true, assets })
})

export const POST = withPermission('matches:write', async (request: NextRequest, session) => {
  const body = await request.json()

  const asset = await prisma.$transaction(async (tx) => {
    const created = await createVenueAsset(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'VENUE_ASSET',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ zoneId: created.zoneId, code: created.code, assetType: created.assetType }),
      changedFields: ['zoneId', 'code', 'assetType'],
    })
    return created
  })

  return NextResponse.json({ success: true, asset }, { status: 201 })
})
