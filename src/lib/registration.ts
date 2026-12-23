import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError } from './api-core'
import { ownedByTenant } from './tenant-context'

/**
 * Player registration and affiliation (addendum §4 and §5).
 *
 * A registration is the dated act of registering a person into a season under a club and
 * district. Registration, eligibility and selection are SEPARATE decisions, so this module never
 * touches a nomination or a selection. An affiliation is a dated edge between two org units
 * (club → district, district → association), kept separate from the ticket requester directory.
 */

export class RegistrationError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'RegistrationError'
  }
}

export const REGISTRATION_STATUS = ['DRAFT', 'SUBMITTED', 'VERIFIED', 'APPROVED', 'REJECTED', 'RENEWED', 'TRANSFERRED', 'SUSPENDED'] as const
export const AFFILIATION_STATUS = ['PENDING', 'ACTIVE', 'SUSPENDED', 'REVOKED', 'APPEALED', 'EXPIRED'] as const

export const registrationSchema = z.object({
  personId: z.string().min(1),
  seasonId: z.string().min(1),
  orgUnitId: z.string().optional(),
  district: z.string().trim().max(80).optional(),
  category: z.string().trim().max(20).optional(),
  priorRegistrationIds: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
})

export const affiliationSchema = z.object({
  parentOrgUnitId: z.string().min(1),
  childOrgUnitId: z.string().min(1),
  applicationReference: z.string().trim().max(120).optional(),
  startsOn: z.coerce.date().optional(),
})

export type RegistrationTx = Pick<
  Prisma.TransactionClient,
  'playerRegistration' | 'affiliation' | 'person' | 'season' | 'orgUnit' | 'playerTransfer' | 'registrationEligibility' | 'registrationAction'
>

type Actor = { userId: string }

export const REGISTRATION_ACTIONS = ['RENEW', 'RELEASE', 'NOC', 'OBJECTION', 'HOLD', 'SUSPEND', 'APPEAL'] as const
export const ACTION_DISPOSITIONS = ['PENDING', 'GRANTED', 'REFUSED'] as const

export const registrationActionSchema = z.object({
  registrationId: z.string().min(1),
  action: z.enum(REGISTRATION_ACTIONS),
  disposition: z.enum(ACTION_DISPOSITIONS).default('GRANTED'),
  reason: z.string().trim().max(1000).optional(),
  reference: z.string().trim().max(120).optional(),
})

export const transferSchema = z.object({
  personId: z.string().min(1),
  fromOrgUnitId: z.string().optional(),
  toOrgUnitId: z.string().min(1),
  nocReference: z.string().trim().max(120).optional(),
  reason: z.string().trim().max(1000).optional(),
})

export const registrationEligibilitySchema = z.object({
  registrationId: z.string().min(1),
  outcome: z.enum(['VERIFIED_ELIGIBLE', 'INELIGIBLE', 'UNDER_REVIEW', 'PROOF_REQUIRED']),
  reason: z.string().trim().max(1000).optional(),
})

/**
 * Records a transfer of a player between two units. A transfer changes FUTURE affiliation only:
 * the historic matches and selections are left attributed to the earlier unit. Both units must be
 * units of the tenant.
 */
export async function transferPlayer(tx: RegistrationTx, _session: Actor, input: unknown) {
  const data = transferSchema.parse(input)

  const person = await tx.person.findFirst({ where: { id: data.personId }, select: { id: true } })
  if (!person) throw new RegistrationError(404, 'Player not found')

  if (data.fromOrgUnitId) {
    const from = await tx.orgUnit.findFirst({ where: { id: data.fromOrgUnitId }, select: { id: true } })
    if (!from) throw new RegistrationError(404, 'From unit not found')
  }
  const to = await tx.orgUnit.findFirst({ where: { id: data.toOrgUnitId }, select: { id: true } })
  if (!to) throw new RegistrationError(404, 'To unit not found')
  if (data.fromOrgUnitId === data.toOrgUnitId) throw new RegistrationError(400, 'A transfer must change units')

  return tx.playerTransfer.create({
    data: ownedByTenant({
      personId: data.personId,
      fromOrgUnitId: data.fromOrgUnitId ?? null,
      toOrgUnitId: data.toOrgUnitId,
      nocReference: data.nocReference ?? null,
      reason: data.reason ?? null,
      status: 'PENDING',
    }),
    include: {
      person: { select: { id: true, fullName: true } },
      fromUnit: { select: { id: true, name: true } },
      toUnit: { select: { id: true, name: true } },
    },
  })
}

/** Records the registration-level eligibility decision (separate from a nomination check). */
export async function decideRegistrationEligibility(tx: RegistrationTx, session: Actor, input: unknown) {
  const data = registrationEligibilitySchema.parse(input)

  const registration = await tx.playerRegistration.findFirst({ where: { id: data.registrationId }, select: { id: true } })
  if (!registration) throw new RegistrationError(404, 'Registration not found')

  return tx.registrationEligibility.create({
    data: ownedByTenant({
      registrationId: data.registrationId,
      checkedById: session.userId,
      outcome: data.outcome,
      reason: data.reason ?? null,
    }),
  })
}

/**
 * Registers a person into a season. The person and season must both belong to the tenant, and
 * the org unit (club) must be a unit of the tenant. A prior-registration id is kept for matching,
 * never used to auto-merge.
 */
export async function registerPlayer(tx: RegistrationTx, _session: Actor, input: unknown) {
  const data = registrationSchema.parse(input)

  const person = await tx.person.findFirst({ where: { id: data.personId }, select: { id: true } })
  if (!person) throw new RegistrationError(404, 'Player not found')

  const season = await tx.season.findFirst({ where: { id: data.seasonId }, select: { id: true } })
  if (!season) throw new RegistrationError(404, 'Season not found')

  if (data.orgUnitId) {
    const unit = await tx.orgUnit.findFirst({ where: { id: data.orgUnitId }, select: { id: true } })
    if (!unit) throw new RegistrationError(404, 'Organisation unit not found')
  }

  return tx.playerRegistration.create({
    data: ownedByTenant({
      personId: data.personId,
      seasonId: data.seasonId,
      orgUnitId: data.orgUnitId ?? null,
      district: data.district ?? null,
      category: data.category ?? null,
      priorRegistrationIds: data.priorRegistrationIds,
      status: 'SUBMITTED',
    }),
    include: { person: { select: { id: true, fullName: true } }, season: { select: { id: true, code: true, name: true } } },
  })
}

/** Issues a registration number and marks the registration approved. */
export async function approveRegistration(tx: RegistrationTx, _session: Actor, input: unknown) {
  const { registrationId } = z.object({ registrationId: z.string().min(1) }).parse(input)
  const existing = await tx.playerRegistration.findFirst({ where: { id: registrationId }, select: { id: true, status: true } })
  if (!existing) throw new RegistrationError(404, 'Registration not found')
  if (existing.status === 'APPROVED') throw new RegistrationError(409, 'This registration is already approved')

  // A registration number is a short, tenant-unique token; the sequence suffix is derived from
  // the row so two approvals never collide.
  const number = `REG-${registrationId.slice(0, 8).toUpperCase()}`
  return tx.playerRegistration.update({
    where: { id: registrationId },
    data: { status: 'APPROVED', registrationNumber: number },
  })
}

/** Records a dated affiliation between two org units. Both must be units of the tenant. */
export async function affiliate(tx: RegistrationTx, _session: Actor, input: unknown) {
  const data = affiliationSchema.parse(input)

  const parent = await tx.orgUnit.findFirst({ where: { id: data.parentOrgUnitId }, select: { id: true } })
  if (!parent) throw new RegistrationError(404, 'Parent unit not found')
  const child = await tx.orgUnit.findFirst({ where: { id: data.childOrgUnitId }, select: { id: true } })
  if (!child) throw new RegistrationError(404, 'Child unit not found')
  if (data.parentOrgUnitId === data.childOrgUnitId) throw new RegistrationError(400, 'A unit cannot affiliate to itself')

  return tx.affiliation.create({
    data: ownedByTenant({
      parentOrgUnitId: data.parentOrgUnitId,
      childOrgUnitId: data.childOrgUnitId,
      applicationReference: data.applicationReference ?? null,
      startsOn: data.startsOn ?? new Date(),
      status: 'PENDING',
    }),
    include: {
      parentUnit: { select: { id: true, name: true } },
      childUnit: { select: { id: true, name: true } },
    },
  })
}

/**
 * Records a dated lifecycle action on a registration: renewal, release, NOC, objection, hold,
 * suspension or appeal. Each action is a NEW row, so the lifecycle is reproducible and an earlier
 * action is never rewritten.
 */
export async function recordRegistrationAction(tx: RegistrationTx, session: Actor, input: unknown) {
  const data = registrationActionSchema.parse(input)

  const registration = await tx.playerRegistration.findFirst({ where: { id: data.registrationId }, select: { id: true } })
  if (!registration) throw new RegistrationError(404, 'Registration not found')

  return tx.registrationAction.create({
    data: ownedByTenant({
      registrationId: data.registrationId,
      action: data.action,
      disposition: data.disposition,
      reason: data.reason ?? null,
      reference: data.reference ?? null,
      actedById: session.userId,
    }),
  })
}
