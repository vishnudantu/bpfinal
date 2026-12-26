import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { meetingDetail } from '@/lib/governance'

/**
 * GET /api/meetings/[id] — one meeting with its whole file.
 *
 * Agenda in order, every decision, every action with the person responsible, and who attended.
 * This is what a new office holder reads to understand a sitting they were not present for, so it
 * returns the meeting as a record rather than as a row.
 */
export const GET = withApiHandler(async (_request: NextRequest, session, context?: { params: Promise<{ id: string }> }) => {
  if (!hasPermission(session.permissions, 'org:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const { id } = await context!.params
  const meeting = await prisma.$transaction((tx) => meetingDetail(tx, id))
  return NextResponse.json({ success: true, meeting })
})