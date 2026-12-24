import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { moveEFile } from '@/lib/efile'

export const POST = withPermission('org:write', async (
  request: NextRequest,
  session,
  context?: { params: Promise<{ id: string }> }
) => {
  const { id } = await context!.params
  const body = await request.json()

  const result = await prisma.$transaction(async (tx) => {
    const moved = await moveEFile(tx, session, { ...body, efileId: id })
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'EFILE',
      entityId: id,
      action: 'MOVE',
      oldValues: JSON.stringify({ desk: moved.efile.currentDesk }),
      newValues: JSON.stringify({ desk: moved.efile.currentDesk, movementId: moved.movement.id }),
      changedFields: ['currentDesk', 'custodianId', 'status'],
    })
    return moved
  })

  return NextResponse.json({ success: true, efile: result.efile, movement: result.movement })
})
