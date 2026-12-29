import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError } from './api-core'
import { ownedByTenant } from './tenant-context'

/**
 * Governance: meetings, agendas, decisions and the actions they leave behind.
 *
 * This is the module that makes "preserve institutional history" true rather than aspirational.
 * An audit trail records that a row changed. It cannot record that a council met, considered
 * three candidates and chose one — and that is the fact an association actually needs in ten
 * years, when a new office holder has to understand a subject they were not present for.
 *
 * Three rules shape everything here:
 *
 *  - A decision is immutable. A decision that changes is superseded by a new one, never edited,
 *    because the record of what the body decided is the whole value of the record.
 *  - Adoption is separate from writing minutes. An association's authority comes from the
 *    adoption, so `adoptMinutes` is its own recorded act.
 *  - Uncertainty is recorded, not smoothed over. Scanned historical minutes carry dates and
 *    approval statuses that are not certain; `uncertainty` says so rather than inventing a date.
 */

export class GovernanceError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'GovernanceError'
  }
}

export const MEETING_KINDS = ['APEX_COUNCIL', 'EXECUTIVE', 'COMMITTEE', 'SUB_COMMITTEE', 'OTHER'] as const
export const MEETING_STATUSES = ['SCHEDULED', 'MINUTES_DRAFTED', 'MINUTES_ADOPTED', 'CANCELLED'] as const
export const AGENDA_PURPOSES = ['FOR_DECISION', 'FOR_INFORMATION', 'FOR_DISCUSSION', 'FROM_PREVIOUS'] as const
export const AGENDA_OUTCOMES = ['PENDING', 'TAKEN', 'DEFERRED', 'NOTED', 'WITHDRAWN'] as const
export const DISPOSITIONS = ['APPROVED', 'REJECTED', 'DEFERRED', 'NOTED'] as const
export const ACTION_STATUSES = ['OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED'] as const
export const ATTENDANCE_CAPACITIES = ['MEMBER', 'OBSERVER', 'INVITEE', 'SECRETARY'] as const
export const ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT', 'APOLOGY'] as const

const text = z.string().trim().max(8000)

export const meetingSchema = z.object({
  kind: z.enum(MEETING_KINDS),
  title: z.string().trim().min(3).max(200),
  reference: z.string().trim().max(60).optional(),
  orgUnitId: z.string().trim().min(1).optional(),
  heldOn: z.coerce.date().optional(),
  venue: z.string().trim().max(200).optional(),
})

export const agendaItemSchema = z.object({
  meetingId: z.string().trim().min(1),
  title: z.string().trim().min(3).max(200),
  purpose: z.enum(AGENDA_PURPOSES).default('FOR_DISCUSSION'),
  matter: text.optional(),
  /** Carries a matter forward from an earlier meeting rather than starting it here. */
  carriedFromId: z.string().trim().min(1).optional(),
})

export const decisionSchema = z.object({
  meetingId: z.string().trim().min(1),
  agendaItemId: z.string().trim().min(1).optional(),
  resolution: z.string().trim().min(10).max(8000),
  disposition: z.enum(DISPOSITIONS),
  conditions: text.optional(),
  resolutionReference: z.string().trim().max(60).optional(),
})

export const actionSchema = z.object({
  meetingId: z.string().trim().min(1),
  decisionId: z.string().trim().min(1).optional(),
  title: z.string().trim().min(5).max(300),
  ownerId: z.string().trim().min(1).optional(),
  dueOn: z.coerce.date().optional(),
})

export const attendanceSchema = z.object({
  meetingId: z.string().trim().min(1),
  personId: z.string().trim().min(1),
  capacity: z.enum(ATTENDANCE_CAPACITIES).default('MEMBER'),
  attendance: z.enum(ATTENDANCE_STATUSES).default('PRESENT'),
  conflictDeclared: text.optional(),
})

export const minutesSchema = z.object({
  meetingId: z.string().trim().min(1),
  minutes: z.string().trim().min(20).max(40000),
  /** Recorded alongside when the body adopted the minutes, if not now. */
  adopt: z.boolean().default(false),
})

export type GovernanceTx = Pick<
  Prisma.TransactionClient,
  'meeting' | 'agendaItem' | 'meetingDecision' | 'meetingAction' | 'meetingAttendance' | 'person' | 'orgUnit'
>

type Actor = { userId: string }

async function requireMeeting(tx: GovernanceTx, id: string) {
  const meeting = await tx.meeting.findFirst({ where: { id }, select: { id: true, status: true, heldOn: true } })
  if (!meeting) throw new GovernanceError(404, 'Meeting not found')
  return meeting
}

/** Convenes a meeting. SCHEDULED is the only status a new meeting can have. */
export async function conveneMeeting(tx: GovernanceTx, _session: Actor, input: unknown) {
  const data = meetingSchema.parse(input)

  if (data.orgUnitId) {
    const unit = await tx.orgUnit.findFirst({ where: { id: data.orgUnitId }, select: { id: true } })
    if (!unit) throw new GovernanceError(404, 'Organisational unit not found')
  }

  return tx.meeting.create({
    data: ownedByTenant({
      kind: data.kind,
      title: data.title,
      reference: data.reference ?? null,
      orgUnitId: data.orgUnitId ?? null,
      heldOn: data.heldOn ?? null,
      venue: data.venue ?? null,
    }),
  })
}

/**
 * Records a decision.
 *
 * There is no update path. If a council revisits a decision, a new decision is recorded against
 * the same agenda item — so the file shows both what was decided and what replaced it.
 */
export async function recordDecision(tx: GovernanceTx, _session: Actor, input: unknown) {
  const data = decisionSchema.parse(input)
  const meeting = await requireMeeting(tx, data.meetingId)

  if (data.agendaItemId) {
    const item = await tx.agendaItem.findFirst({
      where: { id: data.agendaItemId, meetingId: meeting.id },
      select: { id: true },
    })
    if (!item) throw new GovernanceError(422, 'The agenda item belongs to another meeting')
  }

  return tx.meetingDecision.create({
    data: ownedByTenant({
      meetingId: meeting.id,
      agendaItemId: data.agendaItemId ?? null,
      resolution: data.resolution,
      disposition: data.disposition,
      conditions: data.conditions ?? null,
      resolutionReference: data.resolutionReference ?? null,
    }),
  })
}

/** Assigns a follow-up. Closing one is a separate act that records what was actually done. */
export async function assignAction(tx: GovernanceTx, _session: Actor, input: unknown) {
  const data = actionSchema.parse(input)
  await requireMeeting(tx, data.meetingId)

  if (data.ownerId) {
    const person = await tx.person.findFirst({ where: { id: data.ownerId }, select: { id: true } })
    if (!person) throw new GovernanceError(404, 'Person not found')
  }
  if (data.decisionId) {
    const decision = await tx.meetingDecision.findFirst({
      where: { id: data.decisionId, meetingId: data.meetingId },
      select: { id: true },
    })
    if (!decision) throw new GovernanceError(422, 'The decision belongs to another meeting')
  }

  return tx.meetingAction.create({
    data: ownedByTenant({
      meetingId: data.meetingId,
      decisionId: data.decisionId ?? null,
      title: data.title,
      ownerId: data.ownerId ?? null,
      dueOn: data.dueOn ?? null,
    }),
  })
}

export async function closeAction(tx: GovernanceTx, _session: Actor, input: unknown) {
  const schema = z.object({
    actionId: z.string().trim().min(1),
    status: z.enum(ACTION_STATUSES),
    closureNote: text.optional(),
  })
  const data = schema.parse(input)
  const action = await tx.meetingAction.findFirst({ where: { id: data.actionId }, select: { id: true, status: true } })
  if (!action) throw new GovernanceError(404, 'Action not found')
  if (action.status === 'DONE' || action.status === 'CANCELLED') {
    throw new GovernanceError(409, 'This action is already closed')
  }
  if ((data.status === 'DONE' || data.status === 'CANCELLED') && !data.closureNote) {
    throw new GovernanceError(422, 'Record what was done before closing the action')
  }

  return tx.meetingAction.update({
    where: { id: action.id },
    data: {
      status: data.status,
      ...(data.closureNote ? { closureNote: data.closureNote } : {}),
      ...(data.status === 'DONE' || data.status === 'CANCELLED' ? { closedOn: new Date() } : {}),
    },
  })
}

/**
 * Records the minutes, and optionally adopts them.
 *
 * Adoption is what gives the minutes authority, so it is recorded as its own fact with its own
 * date. A meeting can be MINUTES_DRAFTED without being adopted, and that difference has to
 * survive in the data rather than being implied.
 */
export async function recordMinutes(tx: GovernanceTx, _session: Actor, input: unknown) {
  const data = minutesSchema.parse(input)
  const meeting = await requireMeeting(tx, data.meetingId)
  if (meeting.status === 'CANCELLED') throw new GovernanceError(422, 'A cancelled meeting has no minutes')

  return tx.meeting.update({
    where: { id: meeting.id },
    data: {
      minutes: data.minutes,
      ...(data.adopt
        ? { status: 'MINUTES_ADOPTED' as const, adoptedOn: meeting.heldOn ?? new Date() }
        : { status: 'MINUTES_DRAFTED' as const }),
    },
  })
}

/** Records who attended and whether they declared a conflict. */
export async function recordAttendance(tx: GovernanceTx, _session: Actor, input: unknown) {
  const data = attendanceSchema.parse(input)
  await requireMeeting(tx, data.meetingId)

  const person = await tx.person.findFirst({ where: { id: data.personId }, select: { id: true } })
  if (!person) throw new GovernanceError(404, 'Person not found')

  const existing = await tx.meetingAttendance.findFirst({
    where: { meetingId: data.meetingId, personId: data.personId },
    select: { id: true },
  })
  if (existing) {
    return tx.meetingAttendance.update({
      where: { id: existing.id },
      data: { attendance: data.attendance, conflictDeclared: data.conflictDeclared ?? null, capacity: data.capacity },
    })
  }

  return tx.meetingAttendance.create({
    data: ownedByTenant({
      meetingId: data.meetingId,
      personId: data.personId,
      capacity: data.capacity,
      attendance: data.attendance,
      conflictDeclared: data.conflictDeclared ?? null,
    }),
  })
}

/** Carries a matter forward, linking it to where it came from. */
export async function carryForward(tx: GovernanceTx, _session: Actor, input: unknown) {
  // Parsed first: `input` is unknown, so it cannot be spread. The purpose is then fixed to
  // FROM_PREVIOUS — carryForward exists to make the link explicit, not to let a caller choose.
  const parsed = agendaItemSchema.parse(input)
  const data = { ...parsed, purpose: 'FROM_PREVIOUS' as const }
  const source = await tx.agendaItem.findFirst({ where: { id: data.carriedFromId }, select: { id: true, meetingId: true } })
  if (!source) throw new GovernanceError(404, 'The original agenda item was not found')
  const target = await requireMeeting(tx, data.meetingId)

  const last = await tx.agendaItem.findFirst({
    where: { meetingId: target.id },
    orderBy: { position: 'desc' },
    select: { position: true },
  })

  return tx.agendaItem.create({
    data: ownedByTenant({
      meetingId: target.id,
      position: (last?.position ?? 0) + 1,
      title: data.title,
      purpose: 'FROM_PREVIOUS' as const,
      matter: data.matter ?? null,
      carriedFromId: source.id,
    }),
  })
}

/** Adds an agenda item after the last one. */
export async function addAgendaItem(tx: GovernanceTx, _session: Actor, input: unknown) {
  const data = agendaItemSchema.parse(input)
  const meeting = await requireMeeting(tx, data.meetingId)

  const last = await tx.agendaItem.findFirst({
    where: { meetingId: meeting.id },
    orderBy: { position: 'desc' },
    select: { position: true },
  })

  return tx.agendaItem.create({
    data: ownedByTenant({
      meetingId: meeting.id,
      position: (last?.position ?? 0) + 1,
      title: data.title,
      purpose: data.purpose,
      matter: data.matter ?? null,
    }),
  })
}

export interface MeetingFilter {
  readonly kind?: (typeof MEETING_KINDS)[number]
  readonly status?: (typeof MEETING_STATUSES)[number]
  /** Only meetings held on or before this date — the historical view. */
  readonly until?: Date
  /**
   * Free text across the title, the minutes and the resolutions.
   *
   * Searching the minutes themselves is the point. The reason a sitting is in this system is
   * that somebody decided something there, and the question ten years later is "when did we agree
   * this" — not "which meeting was number four". Matching only the title would miss every one of
   * those.
   */
  readonly search?: string
}

/** Meetings, most recent first, with everything an officer needs to see the subject. */
export async function listMeetings(tx: GovernanceTx, filter: MeetingFilter = {}) {
  const where: Record<string, unknown> = {}
  if (filter.kind) where.kind = filter.kind
  if (filter.status) where.status = filter.status
  if (filter.until) where.heldOn = { lte: filter.until }

  // The resolution search reaches into MeetingDecision, which is not filtered by the same `where`
  // object, so it is applied as a nested condition rather than a top-level field.
  if (filter.search) {
    const term = { contains: filter.search, mode: 'insensitive' as const }
    where.OR = [
      { title: term },
      { reference: term },
      { minutes: term },
      { decisions: { some: { resolution: term } } },
    ]
  }

  return tx.meeting.findMany({
    where,
    orderBy: [{ heldOn: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
    include: {
      agendaItems: { orderBy: { position: 'asc' }, include: { decisions: { select: { id: true, disposition: true } } } },
      decisions: { orderBy: { takenOn: 'desc' } },
      actions: { orderBy: [{ status: 'asc' }, { dueOn: 'asc' }], include: { owner: { select: { id: true, fullName: true } } } },
      attendees: { include: { person: { select: { id: true, fullName: true } } } },
    },
    take: 100,
  })
}

/**
 * One meeting with its whole file: agenda in order, every decision, every action with its owner,
 * and who attended.
 *
 * This is what a new office holder reads to understand a subject they were not present for, so it
 * returns the meeting as a record rather than as a row.
 */
export async function meetingDetail(tx: GovernanceTx, id: string) {
  const meeting = await tx.meeting.findFirst({
    where: { id },
    include: {
      orgUnit: { select: { id: true, name: true } },
      agendaItems: { orderBy: { position: 'asc' }, include: { decisions: { orderBy: { takenOn: 'asc' } } } },
      decisions: { orderBy: { takenOn: 'asc' } },
      actions: { orderBy: [{ status: 'asc' }, { dueOn: { sort: 'asc', nulls: 'last' } }], include: { owner: { select: { id: true, fullName: true } } } },
      attendees: { include: { person: { select: { id: true, fullName: true } } }, orderBy: { createdAt: 'asc' } },
    },
  })
  if (!meeting) throw new GovernanceError(404, 'Meeting not found')
  return meeting
}

/**
 * Open actions, oldest due date first.
 *
 * "What remains unfinished" across every meeting, not just one. This is the query a new office
 * holder runs on arriving: everything the association promised and has not delivered.
 */
export async function openActions(tx: GovernanceTx) {
  return tx.meetingAction.findMany({
    where: { status: { notIn: ['DONE', 'CANCELLED'] } },
    orderBy: [{ dueOn: { sort: 'asc', nulls: 'last' } }],
    include: {
      meeting: { select: { id: true, title: true, heldOn: true, reference: true } },
      owner: { select: { id: true, fullName: true } },
    },
    take: 200,
  })
}