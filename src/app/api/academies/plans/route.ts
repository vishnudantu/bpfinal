import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { createDevelopmentPlan } from '@/lib/academies'

export const GET = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'person:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const cohortId = request.nextUrl.searchParams.get('cohortId')
  const plans = await prisma.developmentPlan.findMany({
    where: cohortId ? { cohortId } : {},
    orderBy: { createdAt: 'desc' },
    include: {
      person: { select: { id: true, fullName: true } },
      reviews: { orderBy: { reviewedOn: 'desc' } },
    },
    take: 500,
  })
  return NextResponse.json({ success: true, plans })
})

export const POST = withPermission('person:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const plan = await prisma.$transaction(async (tx) => {
    const created = await createDevelopmentPlan(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'DEVELOPMENT_PLAN',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ cohortId: created.cohortId, personId: created.personId }),
      changedFields: ['cohortId', 'personId'],
    })
    return created
  })
  return NextResponse.json({ success: true, plan }, { status: 201 })
})
