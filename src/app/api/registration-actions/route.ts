import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { recordRegistrationAction } from '@/lib/registration'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'person:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const actions = await prisma.registrationAction.findMany({
    orderBy: { actedAt: 'desc' },
    include: {
      registration: { select: { id: true, registrationNumber: true, person: { select: { id: true, fullName: true } } } },
      actor: { select: { id: true, fullName: true } },
    },
    take: 200,
  })
  return NextResponse.json({ success: true, actions })
})

export const POST = withPermission('person:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const action = await prisma.$transaction(async (tx) => {
    const created = await recordRegistrationAction(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'REGISTRATION_ACTION',
      entityId: created.id,
      action: created.action,
      newValues: JSON.stringify({ registrationId: created.registrationId, action: created.action, disposition: created.disposition }),
      changedFields: ['action', 'disposition'],
    })
    return created
  })
  return NextResponse.json({ success: true, action }, { status: 201 })
})
