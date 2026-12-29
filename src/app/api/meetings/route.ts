import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { conveneMeeting, listMeetings, MEETING_KINDS, MEETING_STATUSES } from '@/lib/governance'

/**
 * GET /api/meetings — meetings, most recent first, with agenda, decisions, actions and attendees.
 *
 * Filtering by kind and status is the two questions a secretary actually asks: what has this body
 * decided, and what is still waiting. `until` is the historical view — everything held up to a date.
 */
export const GET = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'org:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const params = request.nextUrl.searchParams
  const kind = params.get('kind')
  const status = params.get('status')
  const until = params.get('until')
  const search = params.get('q')?.trim()

  const meetings = await prisma.$transaction((tx) =>
    listMeetings(tx, {
      ...(MEETING_KINDS.includes(kind as never) ? { kind: kind as (typeof MEETING_KINDS)[number] } : {}),
      ...(MEETING_STATUSES.includes(status as never) ? { status: status as (typeof MEETING_STATUSES)[number] } : {}),
      ...(until && !Number.isNaN(Date.parse(until)) ? { until: new Date(until) } : {}),
      ...(search ? { search } : {}),
    }),
  )
  return NextResponse.json({ success: true, meetings })
})

/**
 * POST /api/meetings — convene a meeting.
 *
 * A new meeting is always SCHEDULED. Holding it, drafting minutes and adopting them are separate
 * recorded acts, so none of them can be implied by the meeting existing.
 */
export const POST = withPermission('org:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const meeting = await prisma.$transaction(async (tx) => {
    const created = await conveneMeeting(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId, entityType: 'MEETING', entityId: created.id, action: 'CREATE',
      newValues: JSON.stringify({ kind: created.kind, title: created.title, heldOn: created.heldOn }),
      changedFields: ['kind', 'title', 'heldOn'],
    })
    return created
  })
  return NextResponse.json({ success: true, meeting }, { status: 201 })
})