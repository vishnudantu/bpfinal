import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { submitNomination, recordEligibility, recordAssessment } from '@/lib/selection'

export const GET = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'selection:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const seasonId = request.nextUrl.searchParams.get('seasonId') ?? undefined
  const nominations = await prisma.nomination.findMany({
    where: seasonId ? { seasonId } : undefined,
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: { person: { select: { id: true, fullName: true } } },
  })
  return NextResponse.json({ success: true, nominations })
})

export const POST = withPermission('selection:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const nomination = await prisma.$transaction(async (tx) => {
    const created = await submitNomination(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'NOMINATION',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ personId: created.personId, seasonId: created.seasonId, district: created.district }),
      changedFields: ['personId', 'seasonId', 'district'],
    })
    return created
  })
  return NextResponse.json({ success: true, nomination }, { status: 201 })
})
