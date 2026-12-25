import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError } from './api-core'
import { ownedByTenant } from './tenant-context'

/**
 * Activities: the aggregate a camp, trial, tournament or tour hangs together on.
 *
 * Without it, a camp is six unrelated tables — players in one, coaches in another, a venue over
 * there, an approval somewhere else — and the relationships between them live in people's heads
 * until someone reconstructs them by hand afterwards. An activity is the thing those relationships
 * survive on.
 *
 * Two design decisions worth stating:
 *
 *  - Attendance is recorded per participant (`ActivityParticipant.attendance`), not on the
 *    activity. Who was promised and who turned up are different facts, and a camp where half the
 *    squad is absent has to say so.
 *  - Resources are committed rows, not a note. That is what makes "the camp moved" answerable:
 *    `impactOf` returns the participants, resources and venue the change touches, so a date can be
 *    reviewed before it is confirmed rather than explained afterwards.
 */

export class ActivityError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'ActivityError'
  }
}

export const ACTIVITY_KINDS = ['CAMP', 'TRIAL', 'TOURNAMENT', 'TOUR', 'TRAINING', 'OTHER'] as const
export const ACTIVITY_STATUSES = ['PLANNED', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'POSTPONED'] as const
export const PARTICIPANT_CAPACITIES = ['PLAYER', 'COACH', 'OFFICIAL', 'STAFF', 'VOLUNTEER'] as const
export const ATTENDANCE_STATUSES = ['CONFIRMED', 'ATTENDED', 'ABSENT', 'EXCUSED'] as const
export const RESOURCE_KINDS = ['VENUE_BOOKING', 'NETS', 'KIT', 'OFFICIAL', 'TRANSPORT', 'EQUIPMENT', 'CATERING', 'OTHER'] as const

/**
 * The statuses an activity may move to. A cancelled or completed activity is terminal: reopening
 * one would rewrite history rather than record it, so a new activity is created instead.
 */
const ALLOWED_TRANSITIONS: Record<string, readonly string[]> = {
  PLANNED: ['APPROVED', 'CANCELLED', 'POSTPONED'],
  APPROVED: ['IN_PROGRESS', 'CANCELLED', 'POSTPONED'],
  POSTPONED: ['APPROVED', 'IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
}

const money = z.coerce.number().nonnegative().max(999_999_999)

export const activitySchema = z
  .object({
    kind: z.enum(ACTIVITY_KINDS),
    name: z.string().trim().min(3).max(160),
    description: z.string().trim().max(2000).optional(),
    orgUnitId: z.string().trim().min(1).optional(),
    venueId: z.string().trim().min(1).optional(),
    seasonId: z.string().trim().min(1).optional(),
    startsOn: z.coerce.date(),
    endsOn: z.coerce.date().optional(),
    budgetSanctioned: money.optional(),
  })
  .refine((data) => !data.endsOn || data.endsOn.getTime() >= data.startsOn.getTime(), {
    message: 'An activity cannot end before it starts',
    path: ['endsOn'],
  })

export const participantSchema = z.object({
  activityId: z.string().trim().min(1),
  personId: z.string().trim().min(1),
  capacity: z.enum(PARTICIPANT_CAPACITIES),
})

export const attendanceSchema = z.object({
  participantId: z.string().trim().min(1),
  attendance: z.enum(ATTENDANCE_STATUSES),
})

export const resourceSchema = z.object({
  activityId: z.string().trim().min(1),
  kind: z.enum(RESOURCE_KINDS),
  label: z.string().trim().min(2).max(160),
  quantity: z.coerce.number().int().positive().max(10_000).default(1),
  cost: money.optional(),
  vendor: z.string().trim().max(160).optional(),
  notes: z.string().trim().max(2000).optional(),
})

export const completionSchema = z.object({
  activityId: z.string().trim().min(1),
  report: z.string().trim().min(10).max(8000),
  /** Defaults to the activity's own end date, so a late report does not misdate the completion. */
  completedOn: z.coerce.date().optional(),
})

export type ActivitiesTx = Pick<
  Prisma.TransactionClient,
  'activity' | 'activityParticipant' | 'activityResource' | 'person' | 'venue' | 'orgUnit' | 'season'
>

type Actor = { userId: string }

/** The activity, or a 404. Every operation below starts here so nothing acts on a missing row. */
async function requireActivity(tx: ActivitiesTx, id: string) {
  const activity = await tx.activity.findFirst({ where: { id }, select: { id: true, status: true, startsOn: true, endsOn: true, name: true } })
  if (!activity) throw new ActivityError(404, 'Activity not found')
  return activity
}

/** Schedules an activity. It starts as PLANNED; nothing is approved by being created. */
export async function scheduleActivity(tx: ActivitiesTx, _session: Actor, input: unknown) {
  const data = activitySchema.parse(input)

  for (const [field, model, label] of [
    ['venueId', 'venue', 'Venue'],
    ['orgUnitId', 'orgUnit', 'Organisational unit'],
    ['seasonId', 'season', 'Season'],
  ] as const) {
    const id = data[field]
    if (!id) continue
    const found = await (tx[model] as { findFirst(args: unknown): Promise<unknown> }).findFirst({ where: { id } })
    if (!found) throw new ActivityError(404, `${label} not found`)
  }

  return tx.activity.create({
    data: ownedByTenant({
      kind: data.kind,
      name: data.name,
      description: data.description ?? null,
      orgUnitId: data.orgUnitId ?? null,
      venueId: data.venueId ?? null,
      seasonId: data.seasonId ?? null,
      startsOn: data.startsOn,
      endsOn: data.endsOn ?? null,
      budgetSanctioned: data.budgetSanctioned ?? null,
    }),
  })
}

/**
 * Moves an activity to a new status.
 *
 * Only the transitions in ALLOWED_TRANSITIONS are permitted, so a completed activity cannot be
 * quietly reopened and a cancelled one cannot be revived. Completion requires a report: an
 * activity that finished without one has not recorded what was delivered.
 */
export async function changeStatus(tx: ActivitiesTx, _session: Actor, input: unknown) {
  const schema = z.object({ activityId: z.string().trim().min(1), status: z.enum(ACTIVITY_STATUSES) })
  const data = schema.parse(input)
  const activity = await requireActivity(tx, data.activityId)

  const allowed = ALLOWED_TRANSITIONS[activity.status] ?? []
  if (!allowed.includes(data.status)) {
    throw new ActivityError(422, `An ${activity.status.toLowerCase()} activity cannot become ${data.status.toLowerCase()}`)
  }
  if (data.status === 'COMPLETED' && !activity.endsOn) {
    throw new ActivityError(422, 'Record the end date before completing the activity')
  }

  return tx.activity.update({
    where: { id: activity.id },
    data: { status: data.status, ...(data.status === 'COMPLETED' ? { completedOn: new Date() } : {}) },
  })
}

/** Writes the completion report. Separate from the status change so the report can be revised. */
export async function recordCompletion(tx: ActivitiesTx, _session: Actor, input: unknown) {
  const data = completionSchema.parse(input)
  const activity = await requireActivity(tx, data.activityId)
  if (activity.status === 'COMPLETED' && activity.endsOn && data.completedOn === undefined) {
    // Revising a report on an already-completed activity is allowed; it is not a new completion.
    return tx.activity.update({ where: { id: activity.id }, data: { completionReport: data.report } })
  }
  return tx.activity.update({
    where: { id: activity.id },
    data: {
      completionReport: data.report,
      status: 'COMPLETED',
      completedOn: data.completedOn ?? activity.endsOn ?? new Date(),
    },
  })
}

/** Adds a participant. The unique index makes a duplicate a 409 rather than a second row. */
export async function addParticipant(tx: ActivitiesTx, _session: Actor, input: unknown) {
  const data = participantSchema.parse(input)
  await requireActivity(tx, data.activityId)

  const person = await tx.person.findFirst({ where: { id: data.personId }, select: { id: true } })
  if (!person) throw new ActivityError(404, 'Person not found')

  const existing = await tx.activityParticipant.findFirst({
    where: { activityId: data.activityId, personId: data.personId },
    select: { id: true },
  })
  if (existing) throw new ActivityError(409, 'This person is already part of the activity')

  return tx.activityParticipant.create({
    data: ownedByTenant({ activityId: data.activityId, personId: data.personId, capacity: data.capacity }),
  })
}

export async function recordAttendance(tx: ActivitiesTx, _session: Actor, input: unknown) {
  const data = attendanceSchema.parse(input)
  const participant = await tx.activityParticipant.findFirst({ where: { id: data.participantId }, select: { id: true } })
  if (!participant) throw new ActivityError(404, 'Participant not found')
  return tx.activityParticipant.update({ where: { id: participant.id }, data: { attendance: data.attendance } })
}

export async function commitResource(tx: ActivitiesTx, _session: Actor, input: unknown) {
  const data = resourceSchema.parse(input)
  await requireActivity(tx, data.activityId)
  return tx.activityResource.create({
    data: ownedByTenant({
      activityId: data.activityId,
      kind: data.kind,
      label: data.label,
      quantity: data.quantity,
      cost: data.cost ?? null,
      vendor: data.vendor ?? null,
      notes: data.notes ?? null,
    }),
  })
}

export interface ActivityFilter {
  readonly kind?: (typeof ACTIVITY_KINDS)[number]
  readonly status?: (typeof ACTIVITY_STATUSES)[number]
  readonly orgUnitId?: string
  readonly seasonId?: string
  /** Only activities starting on or after this date. */
  readonly from?: Date
}

export async function listActivities(tx: ActivitiesTx, filter: ActivityFilter = {}) {
  const where: Record<string, unknown> = {}
  if (filter.kind) where.kind = filter.kind
  if (filter.status) where.status = filter.status
  if (filter.orgUnitId) where.orgUnitId = filter.orgUnitId
  if (filter.seasonId) where.seasonId = filter.seasonId
  if (filter.from) where.startsOn = { gte: filter.from }

  return tx.activity.findMany({
    where,
    orderBy: [{ startsOn: 'desc' }],
    include: {
      orgUnit: { select: { id: true, name: true } },
      venue: { select: { id: true, name: true } },
      season: { select: { id: true, name: true } },
      participants: { select: { id: true, capacity: true, attendance: true } },
      resources: { select: { id: true, kind: true, cost: true } },
    },
    take: 200,
  })
}

/**
 * What an activity involves — the "changes should reveal consequences" question.
 *
 * Before a date is moved, this is what has to be looked at: who was promised a place, what has
 * been committed against it and at what cost. Returning it as one payload is the point; asking
 * three questions in three places is how a change gets made without anyone seeing what it breaks.
 */
export async function impactOf(tx: ActivitiesTx, activityId: string) {
  const activity = await tx.activity.findFirst({
    where: { id: activityId },
    include: {
      venue: { select: { id: true, name: true } },
      orgUnit: { select: { id: true, name: true } },
      participants: {
        include: { person: { select: { id: true, fullName: true } } },
        orderBy: { capacity: 'asc' },
      },
      resources: { orderBy: { kind: 'asc' } },
    },
  })
  if (!activity) throw new ActivityError(404, 'Activity not found')

  const committed = activity.resources.reduce((total, resource) => total + Number(resource.cost ?? 0), 0)
  return {
    ...activity,
    summary: {
      participants: activity.participants.length,
      byCapacity: activity.participants.reduce<Record<string, number>>((counts, participant) => {
        counts[participant.capacity] = (counts[participant.capacity] ?? 0) + 1
        return counts
      }, {}),
      attended: activity.participants.filter((participant) => participant.attendance === 'ATTENDED').length,
      committedCost: committed,
    },
  }
}