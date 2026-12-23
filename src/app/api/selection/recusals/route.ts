import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { declareRecusal } from '@/lib/selection'

export const POST = withPermission('selection:decide', async (request: NextRequest, session) => {
  const body = await request.json()
  const recusal = await prisma.$transaction(async (tx) => {
    const created = await declareRecusal(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'RECUSAL',
      entityId: created.id,
      action: 'CREATE',
      reason: created.reason ?? undefined,
      changedFields: ['personId'],
    })
    return created
  })
  return NextResponse.json({ success: true, recusal }, { status: 201 })
})
