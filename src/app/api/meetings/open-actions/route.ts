import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { openActions } from '@/lib/governance'

/**
 * GET /api/meetings/open-actions — everything the association promised and has not delivered.
 *
 * Across every meeting, oldest due date first. This is the query a new office holder runs on
 * arriving, and the reason an action that is recorded and never chased stops being possible.
 */
export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'org:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const actions = await prisma.$transaction((tx) => openActions(tx))
  return NextResponse.json({ success: true, actions })
})