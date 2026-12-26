import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAttendance } from '@/lib/governance'

/**
 * POST /api/meetings/[id]/attendance — record who attended and any declared conflict.
 *
 * A conflict is recorded rather than assumed away. It is the evidence that a decision was taken
 * legitimately, and the thing an objection years later turns on. Recording attendance again for the
 * same person updates the row instead of duplicating it.
 */
export const POST = withPermission('org:write', async (request: NextRequest, session, context?: { params: Promise<{ id: string }> }) => {
  const { id } = await context!.params
  const body = await request.json()

  const attendee = await prisma.$transaction((tx) => recordAttendance(tx, session, { ...body, meetingId: id }))
  return NextResponse.json({ success: true, attendee })
})