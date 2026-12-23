import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { registerPerson } from '@/lib/selection'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'person:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const people = await prisma.person.findMany({ orderBy: { fullName: 'asc' }, take: 200 })
  return NextResponse.json({ success: true, people })
})

export const POST = withPermission('person:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const person = await prisma.$transaction(async (tx) => {
    const created = await registerPerson(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'PERSON',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ fullName: created.fullName }),
      changedFields: ['fullName'],
    })
    return created
  })
  return NextResponse.json({ success: true, person }, { status: 201 })
})
