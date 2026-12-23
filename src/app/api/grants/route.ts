import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { grantRole, revokeGrant } from '@/lib/organisation'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'org:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const grants = await prisma.roleGrant.findMany({
    where: { isActive: true },
    orderBy: { createdAt: 'desc' },
    take: 200,
  })
  return NextResponse.json({ success: true, grants })
})

export const POST = withPermission('org:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const grant = await prisma.$transaction(async (tx) => {
    const created = await grantRole(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'ROLE_GRANT',
      entityId: created.id,
      action: 'GRANT',
      newValues: JSON.stringify({ roleId: created.roleId, orgUnitId: created.orgUnitId }),
      changedFields: ['roleId', 'orgUnitId'],
    })
    return created
  })
  return NextResponse.json({ success: true, grant }, { status: 201 })
})

export const PATCH = withPermission('org:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const grant = await prisma.$transaction(async (tx) => {
    const revoked = await revokeGrant(tx, session, { id: String(body.id), reason: body.reason })
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'ROLE_GRANT',
      entityId: revoked.id,
      action: 'REVOKE',
      reason: body.reason,
      changedFields: ['isActive'],
    })
    return revoked
  })
  return NextResponse.json({ success: true, grant })
})
