import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { affiliate } from '@/lib/registration'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'org:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const affiliations = await prisma.affiliation.findMany({
    orderBy: { startsOn: 'desc' },
    include: {
      parentUnit: { select: { id: true, name: true, kind: true } },
      childUnit: { select: { id: true, name: true, kind: true } },
    },
    take: 200,
  })
  return NextResponse.json({ success: true, affiliations })
})

export const POST = withPermission('org:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const affiliation = await prisma.$transaction(async (tx) => {
    const created = await affiliate(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'AFFILIATION',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ parentOrgUnitId: created.parentOrgUnitId, childOrgUnitId: created.childOrgUnitId, status: created.status }),
      changedFields: ['parentOrgUnitId', 'childOrgUnitId', 'status'],
    })
    return created
  })
  return NextResponse.json({ success: true, affiliation }, { status: 201 })
})
