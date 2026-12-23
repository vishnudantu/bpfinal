import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { registerOfficial } from '@/lib/officials'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'person:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const officials = await prisma.official.findMany({
    orderBy: [{ kind: 'asc' }, { person: { fullName: 'asc' } }],
    include: {
      person: { select: { id: true, fullName: true } },
      appointments: { orderBy: { startsOn: 'desc' }, take: 10 },
    },
    take: 200,
  })
  return NextResponse.json({ success: true, officials })
})

export const POST = withPermission('person:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const official = await prisma.$transaction(async (tx) => {
    const created = await registerOfficial(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'OFFICIAL',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ personId: created.personId, kind: created.kind, fitnessStatus: created.fitnessStatus }),
      changedFields: ['personId', 'kind', 'fitnessStatus'],
    })
    return created
  })
  return NextResponse.json({ success: true, official }, { status: 201 })
})
