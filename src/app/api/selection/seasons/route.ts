import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { createSeason } from '@/lib/selection'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'selection:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const seasons = await prisma.season.findMany({ orderBy: [{ seasonYear: 'desc' }, { code: 'asc' }], take: 100 })
  return NextResponse.json({ success: true, seasons })
})

export const POST = withPermission('selection:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const season = await prisma.$transaction(async (tx) => {
    const created = await createSeason(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'SEASON',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ code: created.code, category: created.category, seasonYear: created.seasonYear }),
      changedFields: ['code', 'category', 'seasonYear'],
    })
    return created
  })
  return NextResponse.json({ success: true, season }, { status: 201 })
})
