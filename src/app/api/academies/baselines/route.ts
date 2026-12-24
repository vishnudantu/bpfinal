import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { recordBaseline } from '@/lib/academies'

export const POST = withPermission('person:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const baseline = await prisma.$transaction(async (tx) => {
    const created = await recordBaseline(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'SKILL_BASELINE',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ cohortId: created.cohortId, personId: created.personId }),
      changedFields: ['cohortId', 'personId'],
    })
    return created
  })
  return NextResponse.json({ success: true, baseline }, { status: 201 })
})
