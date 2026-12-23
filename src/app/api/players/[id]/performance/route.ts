import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { playerPerformance } from '@/lib/scorecards'

export const GET = withApiHandler(async (_request: NextRequest, session, context) => {
  if (!hasPermission(session.permissions, 'selection:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const { id } = await (context as { params: Promise<{ id: string }> }).params
  const performance = await playerPerformance(prisma, id)
  return NextResponse.json({ success: true, performance })
})
