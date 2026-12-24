import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { createCohort } from '@/lib/academies'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'person:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const cohorts = await prisma.academyCohort.findMany({
    orderBy: [{ season: { seasonYear: 'desc' } }, { name: 'asc' }],
    include: {
      season: { select: { id: true, name: true, seasonYear: true } },
      orgUnit: { select: { id: true, name: true } },
      headCoach: { select: { id: true, person: { select: { fullName: true } } } },
      members: { where: { status: 'ACTIVE' }, select: { id: true } },
      netSessions: { orderBy: { scheduledOn: 'desc' }, take: 5 },
    },
    take: 200,
  })
  return NextResponse.json({ success: true, cohorts })
})

export const POST = withPermission('person:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const cohort = await prisma.$transaction(async (tx) => {
    const created = await createCohort(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'ACADEMY_COHORT',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ code: created.code, name: created.name, seasonId: created.seasonId }),
      changedFields: ['code', 'name', 'seasonId'],
    })
    return created
  })
  return NextResponse.json({ success: true, cohort }, { status: 201 })
})
