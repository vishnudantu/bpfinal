import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { scheduleActivity, listActivities, ACTIVITY_KINDS, ACTIVITY_STATUSES } from '@/lib/activities'

/**
 * GET /api/activities — activities, newest first.
 *
 * Filterable by kind, status, unit and season. Every row carries its participant counts and
 * committed cost, so a list can answer "what is on and what is it costing" without a second call.
 */
export const GET = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'org:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const params = request.nextUrl.searchParams
  const kind = params.get('kind')
  const status = params.get('status')
  const from = params.get('from')

  const activities = await prisma.$transaction((tx) =>
    listActivities(tx, {
      kind: ACTIVITY_KINDS.includes(kind as never) ? (kind as never) : undefined,
      status: ACTIVITY_STATUSES.includes(status as never) ? (status as never) : undefined,
      orgUnitId: params.get('orgUnitId') ?? undefined,
      seasonId: params.get('seasonId') ?? undefined,
      from: from ? new Date(from) : undefined,
    }),
  )

  return NextResponse.json({ success: true, activities })
})

/**
 * POST /api/activities — schedule an activity.
 *
 * It is created PLANNED. Nothing is approved by being created, and no resource is committed by
 * scheduling: those are separate acts, recorded separately.
 */
export const POST = withPermission('org:write', async (request: NextRequest, session) => {
  const body = await request.json()
  const activity = await prisma.$transaction(async (tx) => {
    const created = await scheduleActivity(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'ACTIVITY',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ kind: created.kind, name: created.name, startsOn: created.startsOn }),
      changedFields: ['kind', 'name', 'startsOn'],
    })
    return created
  })
  return NextResponse.json({ success: true, activity }, { status: 201 })
})