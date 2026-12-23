import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { appointOfficial } from '@/lib/officials'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'person:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const appointments = await prisma.officialAppointment.findMany({
    orderBy: { startsOn: 'desc' },
    include: {
      official: { include: { person: { select: { id: true, fullName: true } } } },
      fixture: { select: { id: true, round: true, edition: { select: { label: true, competition: { select: { name: true } } } } } },
      orgUnit: { select: { id: true, name: true } },
    },
    take: 200,
  })
  return NextResponse.json({ success: true, appointments })
})

export const POST = withPermission('person:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const appointment = await prisma.$transaction(async (tx) => {
    const created = await appointOfficial(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'OFFICIAL_APPOINTMENT',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ officialId: created.officialId, fixtureId: created.fixtureId, orgUnitId: created.orgUnitId }),
      changedFields: ['officialId', 'fixtureId', 'orgUnitId'],
    })
    return created
  })
  return NextResponse.json({ success: true, appointment }, { status: 201 })
})
