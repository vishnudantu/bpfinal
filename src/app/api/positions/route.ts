import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { createPosition } from '@/lib/organisation'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'org:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const positions = await prisma.position.findMany({ orderBy: { name: 'asc' }, take: 200 })
  return NextResponse.json({ success: true, positions })
})

export const POST = withPermission('org:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const position = await prisma.$transaction(async (tx) => {
    const created = await createPosition(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'POSITION',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ code: created.code, name: created.name }),
      changedFields: ['code', 'name'],
    })
    return created
  })
  return NextResponse.json({ success: true, position }, { status: 201 })
})
