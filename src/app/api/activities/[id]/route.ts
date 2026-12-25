import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { impactOf } from '@/lib/activities'

/**
 * GET /api/activities/[id] — one activity and everything committed against it.
 *
 * This is the endpoint behind "changes should reveal consequences". Before a date is moved or a
 * camp is cancelled, this returns who was promised a place, what has been committed and at what
 * cost — the thing that has to be looked at before the change is confirmed.
 */
export const GET = withApiHandler(async (_request: NextRequest, session, context?: { params: Promise<{ id: string }> }) => {
  if (!hasPermission(session.permissions, 'org:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const { id } = await context!.params
  const impact = await prisma.$transaction((tx) => impactOf(tx, id))
  return NextResponse.json({ success: true, activity: impact })
})