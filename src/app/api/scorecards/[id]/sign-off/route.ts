import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { signOffScorecard } from '@/lib/scorecards'

export const POST = withPermission('selection:decide', async (request: NextRequest, session, context) => {
  const { id } = await (context as { params: Promise<{ id: string }> }).params
  const scorecard = await prisma.$transaction(async (tx) => {
    const signed = await signOffScorecard(tx, session, { scorecardId: id })
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'SCORECARD',
      entityId: signed.id,
      action: 'SIGN_OFF',
      newValues: JSON.stringify({ status: signed.status }),
      changedFields: ['status'],
    })
    return signed
  })
  return NextResponse.json({ success: true, scorecard })
})
