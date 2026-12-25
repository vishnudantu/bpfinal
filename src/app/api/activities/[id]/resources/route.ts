import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { commitResource } from '@/lib/activities'

/** POST /api/activities/[id]/resources — commit a resource against the activity. */
export const POST = withPermission('org:write', async (request: NextRequest, session, context?: { params: Promise<{ id: string }> }) => {
  const { id } = await context!.params
  const body = await request.json()
  const resource = await prisma.$transaction(async (tx) => {
    const created = await commitResource(tx, session, { ...body, activityId: id })
    await recordAudit(tx, {
      userId: session.userId, entityType: 'ACTIVITY_RESOURCE', entityId: created.id, action: 'CREATE',
      newValues: JSON.stringify({ activityId: id, kind: created.kind, label: created.label, cost: created.cost }),
      changedFields: ['kind', 'label', 'cost'],
    })
    return created
  })
  return NextResponse.json({ success: true, resource }, { status: 201 })
})
