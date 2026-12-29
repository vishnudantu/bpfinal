import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { createPosition, updatePosition } from '@/lib/organisation'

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

/**
 * PATCH /api/positions — correct a position, or retire it.
 *
 * Retiring rather than deleting: an appointment records which position it was for, and removing
 * the position would leave those appointments pointing at nothing.
 */
export const PATCH = withPermission('org:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const result = await prisma.$transaction(async (tx) => {
    const before = await tx.position.findFirst({
      where: { id: body?.id },
      select: { code: true, name: true, description: true, orgUnitId: true, isActive: true },
    })
    if (!before) return null

    const updated = await updatePosition(tx, session, body)
    const changedFields = (['code', 'name', 'description', 'orgUnitId', 'isActive'] as const)
      .filter((field) => before[field] !== updated[field])

    if (changedFields.length > 0) {
      await recordAudit(tx, {
        userId: session.userId, entityType: 'POSITION', entityId: updated.id, action: 'UPDATE',
        oldValues: JSON.stringify(before),
        newValues: JSON.stringify({ code: updated.code, name: updated.name }),
        changedFields: [...changedFields],
        severity: 'WARNING',
      })
    }
    return updated
  })

  if (!result) return NextResponse.json({ success: false, error: 'Position not found' }, { status: 404 })
  return NextResponse.json({ success: true, position: result })
})
