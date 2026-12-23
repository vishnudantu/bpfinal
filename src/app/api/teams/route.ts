import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { createTeam } from '@/lib/competitions'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'selection:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const teams = await prisma.team.findMany({ orderBy: { name: 'asc' }, take: 200 })
  return NextResponse.json({ success: true, teams })
})

export const POST = withPermission('selection:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const team = await prisma.$transaction(async (tx) => {
    const created = await createTeam(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'TEAM',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ code: created.code, name: created.name, kind: created.kind }),
      changedFields: ['code', 'name', 'kind'],
    })
    return created
  })
  return NextResponse.json({ success: true, team }, { status: 201 })
})
