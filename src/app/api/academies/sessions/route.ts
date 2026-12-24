import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { scheduleNetSession } from '@/lib/academies'

export const GET = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'person:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const cohortId = request.nextUrl.searchParams.get('cohortId')
  const sessions = await prisma.netSession.findMany({
    where: cohortId ? { cohortId } : {},
    orderBy: { scheduledOn: 'desc' },
    include: {
      cohort: { select: { id: true, name: true } },
      coach: { select: { id: true, person: { select: { fullName: true } } } },
      attendance: { select: { personId: true, status: true } },
    },
    take: 200,
  })
  return NextResponse.json({ success: true, sessions })
})

export const POST = withPermission('person:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const netSession = await prisma.$transaction(async (tx) => {
    const created = await scheduleNetSession(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'NET_SESSION',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ cohortId: created.cohortId, coachId: created.coachId, scheduledOn: created.scheduledOn }),
      changedFields: ['cohortId', 'coachId', 'scheduledOn'],
    })
    return created
  })
  return NextResponse.json({ success: true, netSession }, { status: 201 })
})
