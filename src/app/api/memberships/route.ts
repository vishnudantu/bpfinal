import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { grantMembership, revokeMembership } from '@/lib/organisation'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'org:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const memberships = await prisma.membership.findMany({
    where: { isActive: true },
    orderBy: { createdAt: 'desc' },
    take: 200,
  })
  return NextResponse.json({ success: true, memberships })
})

export const POST = withPermission('org:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const membership = await prisma.$transaction(async (tx) => {
    const created = await grantMembership(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'MEMBERSHIP',
      entityId: created.id,
      action: 'GRANT',
      newValues: JSON.stringify({ orgUnitId: created.orgUnitId }),
      changedFields: ['orgUnitId'],
    })
    return created
  })
  return NextResponse.json({ success: true, membership }, { status: 201 })
})

export const PATCH = withPermission('org:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const membership = await prisma.$transaction(async (tx) => {
    const revoked = await revokeMembership(tx, session, { id: String(body.id), reason: body.reason })
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'MEMBERSHIP',
      entityId: revoked.id,
      action: 'REVOKE',
      reason: body.reason,
      changedFields: ['isActive'],
    })
    return revoked
  })
  return NextResponse.json({ success: true, membership })
})
