import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { signSelection } from '@/lib/selection'

export const POST = withPermission('selection:decide', async (request: NextRequest, session) => {
  const body = await request.json()
  const result = await prisma.$transaction(async (tx) => {
    const { selection, squad } = await signSelection(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'SELECTION',
      entityId: selection.id,
      action: 'SIGN',
      changedFields: ['members'],
    })
    return { selection, squad }
  })
  return NextResponse.json({ success: true, ...result }, { status: 201 })
})
