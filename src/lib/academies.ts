import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError } from './api-core'
import { ownedByTenant, requireTenantId } from './tenant-context'

/**
 * Academies and development (Release 3 — season administration, brief §4 "Academies and
 * development" / F5).
 *
 * A head coach runs an academy cohort: a roster of players, scheduled net sessions with a named
 * coach, attendance, a per-player skills baseline and a development plan reviewed over time.
 * Every correction — a new baseline, a new plan revision, a new review — is a NEW row, so a
 * player's progress is measured against their own earlier state and the history is reproducible.
 */

export class AcademiesError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'AcademiesError'
  }
}

export const MEMBER_STATUS = ['ACTIVE', 'PROGRESSED', 'RELEASED'] as const
export const ATTENDANCE_STATUS = ['PRESENT', 'ABSENT', 'EXCUSED'] as const
export const REVIEW_DISPOSITIONS = ['ON_TRACK', 'PROGRESSED', 'RELEASED', 'NO_CHANGE'] as const

const code = z.string().trim().min(2).max(20).regex(/^[A-Z0-9_-]+$/, 'Uppercase letters, digits, underscores and hyphens')
const name = z.string().trim().min(2).max(120)

export const cohortSchema = z.object({
  code,
  name,
  orgUnitId: z.string().min(1).optional(),
  seasonId: z.string().min(1),
  headCoachId: z.string().min(1).optional(),
})

export const memberSchema = z.object({
  cohortId: z.string().min(1),
  personId: z.string().min(1),
})

export const endMembershipSchema = z.object({
  cohortId: z.string().min(1),
  personId: z.string().min(1),
  status: z.enum(['PROGRESSED', 'RELEASED']),
  reason: z.string().trim().min(2).max(500),
})

export const netSessionSchema = z.object({
  cohortId: z.string().min(1),
  coachId: z.string().min(1),
  title: z.string().trim().max(120).optional(),
  scheduledOn: z.coerce.date(),
  venue: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(500).optional(),
})

export const attendanceSchema = z.object({
  sessionId: z.string().min(1),
  personId: z.string().min(1),
  status: z.enum(ATTENDANCE_STATUS).default('PRESENT'),
  notes: z.string().trim().max(500).optional(),
})

export const baselineSchema = z.object({
  cohortId: z.string().min(1),
  personId: z.string().min(1),
  baseline: z.record(z.string(), z.unknown()).optional(),
})

export const planSchema = z.object({
  cohortId: z.string().min(1),
  personId: z.string().min(1),
  goals: z.record(z.string(), z.unknown()).optional(),
  reviewDate: z.coerce.date().optional(),
  scholarship: z.record(z.string(), z.unknown()).optional(),
})

export const reviewSchema = z.object({
  planId: z.string().min(1),
  disposition: z.enum(REVIEW_DISPOSITIONS),
  progress: z.record(z.string(), z.unknown()).optional(),
  reason: z.string().trim().max(500).optional(),
})

export type AcademiesTx = Pick<
  Prisma.TransactionClient,
  'academyCohort' | 'cohortMember' | 'netSession' | 'sessionAttendance' | 'skillBaseline'
    | 'developmentPlan' | 'developmentReview' | 'season' | 'orgUnit' | 'official' | 'person'
>

type Actor = { userId: string }

/** Creates an academy cohort in a season, optionally under an academy unit and a head coach. */
export async function createCohort(tx: AcademiesTx, _session: Actor, input: unknown) {
  const data = cohortSchema.parse(input)

  const season = await tx.season.findFirst({ where: { id: data.seasonId }, select: { id: true } })
  if (!season) throw new AcademiesError(404, 'Season not found')

  if (data.orgUnitId) {
    const unit = await tx.orgUnit.findFirst({ where: { id: data.orgUnitId }, select: { id: true, kind: true } })
    if (!unit) throw new AcademiesError(404, 'Academy unit not found')
    if (unit.kind !== 'ACADEMY') throw new AcademiesError(400, 'The unit must be of kind ACADEMY')
  }

  if (data.headCoachId) {
    const coach = await tx.official.findFirst({ where: { id: data.headCoachId }, select: { id: true, kind: true } })
    if (!coach) throw new AcademiesError(404, 'Head coach not found')
    if (coach.kind !== 'COACH') throw new AcademiesError(400, 'The head coach must be an official of kind COACH')
  }

  const existing = await tx.academyCohort.findFirst({ where: { code: data.code }, select: { id: true } })
  if (existing) throw new AcademiesError(409, 'A cohort with this code already exists')

  return tx.academyCohort.create({
    data: ownedByTenant({
      code: data.code,
      name: data.name,
      orgUnitId: data.orgUnitId ?? null,
      seasonId: data.seasonId,
      headCoachId: data.headCoachId ?? null,
    }),
  })
}

/** Adds a player to a cohort as an active member. */
export async function addCohortMember(tx: AcademiesTx, _session: Actor, input: unknown) {
  const data = memberSchema.parse(input)

  const cohort = await tx.academyCohort.findFirst({ where: { id: data.cohortId }, select: { id: true } })
  if (!cohort) throw new AcademiesError(404, 'Cohort not found')
  const person = await tx.person.findFirst({ where: { id: data.personId }, select: { id: true } })
  if (!person) throw new AcademiesError(404, 'Person not found')

  const existing = await tx.cohortMember.findFirst({
    where: { cohortId: data.cohortId, personId: data.personId, status: 'ACTIVE' },
    select: { id: true },
  })
  if (existing) throw new AcademiesError(409, 'This player is already an active member of the cohort')

  return tx.cohortMember.create({
    data: ownedByTenant({ cohortId: data.cohortId, personId: data.personId, status: 'ACTIVE' }),
  })
}

/** Ends a membership as progressed or released, with a required reason. History is preserved. */
export async function endCohortMembership(tx: AcademiesTx, _session: Actor, input: unknown) {
  const data = endMembershipSchema.parse(input)

  const member = await tx.cohortMember.findFirst({
    where: { cohortId: data.cohortId, personId: data.personId, status: 'ACTIVE' },
    select: { id: true },
  })
  if (!member) throw new AcademiesError(404, 'Active membership not found')

  return tx.cohortMember.update({
    where: { id: member.id },
    data: { status: data.status, releaseReason: data.reason, endedOn: new Date() },
  })
}

/** Schedules a net session for a cohort, naming the coach who will take it. */
export async function scheduleNetSession(tx: AcademiesTx, _session: Actor, input: unknown) {
  const data = netSessionSchema.parse(input)

  const cohort = await tx.academyCohort.findFirst({ where: { id: data.cohortId }, select: { id: true } })
  if (!cohort) throw new AcademiesError(404, 'Cohort not found')
  const coach = await tx.official.findFirst({ where: { id: data.coachId }, select: { id: true, kind: true } })
  if (!coach) throw new AcademiesError(404, 'Coach not found')
  if (coach.kind !== 'COACH') throw new AcademiesError(400, 'The named coach must be an official of kind COACH')

  return tx.netSession.create({
    data: ownedByTenant({
      cohortId: data.cohortId,
      coachId: data.coachId,
      title: data.title ?? null,
      scheduledOn: data.scheduledOn,
      venue: data.venue ?? null,
      notes: data.notes ?? null,
    }),
  })
}

/** Marks one member's attendance at one net session. A member not marked is not assumed present. */
export async function recordAttendance(tx: AcademiesTx, _session: Actor, input: unknown) {
  const data = attendanceSchema.parse(input)

  const session = await tx.netSession.findFirst({ where: { id: data.sessionId }, select: { id: true, cohortId: true } })
  if (!session) throw new AcademiesError(404, 'Net session not found')

  // The attendee must be a member of the session's cohort.
  const member = await tx.cohortMember.findFirst({
    where: { cohortId: session.cohortId, personId: data.personId, status: 'ACTIVE' },
    select: { id: true },
  })
  if (!member) throw new AcademiesError(404, 'Active cohort member not found')

  return tx.sessionAttendance.upsert({
    where: {
      tenantId_sessionId_personId: {
        tenantId: requireTenantId(),
        sessionId: data.sessionId,
        personId: data.personId,
      },
    },
    create: ownedByTenant({ sessionId: data.sessionId, personId: data.personId, status: data.status, notes: data.notes ?? null }),
    update: { status: data.status, notes: data.notes ?? null },
  })
}

/** Records a skills baseline. A re-baseline is a NEW row, never an edit of the prior one. */
export async function recordBaseline(tx: AcademiesTx, session: Actor, input: unknown) {
  const data = baselineSchema.parse(input)

  const cohort = await tx.academyCohort.findFirst({ where: { id: data.cohortId }, select: { id: true } })
  if (!cohort) throw new AcademiesError(404, 'Cohort not found')
  const person = await tx.person.findFirst({ where: { id: data.personId }, select: { id: true } })
  if (!person) throw new AcademiesError(404, 'Person not found')

  return tx.skillBaseline.create({
    data: ownedByTenant({
      cohortId: data.cohortId,
      personId: data.personId,
      baseline: (data.baseline ?? Prisma.DbNull) as Prisma.InputJsonValue | typeof Prisma.DbNull,
      recordedById: session.userId,
    }),
  })
}

/** Creates a development plan for a cohort member. A revision is a NEW row. */
export async function createDevelopmentPlan(tx: AcademiesTx, session: Actor, input: unknown) {
  const data = planSchema.parse(input)

  const cohort = await tx.academyCohort.findFirst({ where: { id: data.cohortId }, select: { id: true } })
  if (!cohort) throw new AcademiesError(404, 'Cohort not found')
  const person = await tx.person.findFirst({ where: { id: data.personId }, select: { id: true } })
  if (!person) throw new AcademiesError(404, 'Person not found')

  return tx.developmentPlan.create({
    data: ownedByTenant({
      cohortId: data.cohortId,
      personId: data.personId,
      goals: (data.goals ?? Prisma.DbNull) as Prisma.InputJsonValue | typeof Prisma.DbNull,
      reviewDate: data.reviewDate ?? null,
      scholarship: (data.scholarship ?? Prisma.DbNull) as Prisma.InputJsonValue | typeof Prisma.DbNull,
      createdById: session.userId,
    }),
  })
}

/** Records a dated review of a development plan. A release is recorded with its reason. */
export async function recordReview(tx: AcademiesTx, session: Actor, input: unknown) {
  const data = reviewSchema.parse(input)

  const plan = await tx.developmentPlan.findFirst({ where: { id: data.planId }, select: { id: true } })
  if (!plan) throw new AcademiesError(404, 'Development plan not found')

  return tx.developmentReview.create({
    data: ownedByTenant({
      planId: data.planId,
      disposition: data.disposition,
      progress: (data.progress ?? Prisma.DbNull) as Prisma.InputJsonValue | typeof Prisma.DbNull,
      reason: data.reason ?? null,
      reviewedById: session.userId,
    }),
  })
}
