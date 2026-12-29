import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { createOrgUnit, updateOrgUnit, ORG_UNIT_KINDS } from '@/lib/organisation'

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'org:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const units = await prisma.orgUnit.findMany({
    orderBy: [{ kind: 'asc' }, { code: 'asc' }],
    take: 200,
  })
  return NextResponse.json({ success: true, units, kinds: ORG_UNIT_KINDS })
})

export const POST = withPermission('org:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const unit = await prisma.$transaction(async (tx) => {
    const created = await createOrgUnit(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'ORG_UNIT',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ code: created.code, name: created.name, kind: created.kind }),
      changedFields: ['code', 'name', 'kind'],
    })
    return created
  })
  return NextResponse.json({ success: true, unit }, { status: 201 })
})

/**
 * PATCH /api/org-units — correct a district, club or department.
 *
 * Recorded as an UPDATE with the old values, so a correction leaves the same trace a creation
 * does. In an association's structure that matters: who reorganised a district, and from what, is
 * a question that gets asked years later.
 */
export const PATCH = withPermission('org:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const result = await prisma.$transaction(async (tx) => {
    const before = await tx.orgUnit.findFirst({
      where: { id: body?.id },
      select: { code: true, name: true, kind: true, parentId: true },
    })
    if (!before) return { updated: null, changedFields: [] as string[] }

    const updated = await updateOrgUnit(tx, session, body)
    const changedFields = (['code', 'name', 'kind', 'parentId'] as const)
      .filter((field) => before[field] !== updated[field])

    if (changedFields.length > 0) {
      await recordAudit(tx, {
        userId: session.userId, entityType: 'ORG_UNIT', entityId: updated.id, action: 'UPDATE',
        oldValues: JSON.stringify(before),
        newValues: JSON.stringify({ code: updated.code, name: updated.name, kind: updated.kind }),
        changedFields: [...changedFields],
        severity: 'WARNING',
      })
    }
    return { updated, changedFields }
  })

  if (!result.updated) {
    return NextResponse.json({ success: false, error: 'Unit not found' }, { status: 404 })
  }
  return NextResponse.json({ success: true, unit: result.updated })
})
