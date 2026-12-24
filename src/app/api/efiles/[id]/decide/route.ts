import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { decideEFile } from '@/lib/efile'

export const POST = withPermission('org:write', async (
  request: NextRequest,
  session,
  context?: { params: Promise<{ id: string }> }
) => {
  const { id } = await context!.params
  const body = await request.json()

  const efile = await prisma.$transaction(async (tx) => {
    const decided = await decideEFile(tx, session, { ...body, efileId: id })
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'EFILE',
      entityId: id,
      action: 'DECIDE',
      newValues: JSON.stringify({ decision: decided.decision, status: decided.status }),
      changedFields: ['decision', 'decidedOn', 'status'],
    })
    return decided
  })

  return NextResponse.json({ success: true, efile })
})
