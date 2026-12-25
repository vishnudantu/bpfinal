import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError } from './api-core'
import { ownedByTenant } from './tenant-context'

/**
 * The people register: who represents the association, and in what capacity.
 *
 * A person's standing inside the governing structure is a dated relationship with an
 * organisational unit, not a field on the person. An apex member of the state association and a
 * member of a district are the same shape of fact — this person, that unit, this role, from this
 * date — so both are `PersonMembership` rows.
 *
 * Being a record rather than a flag is what makes the history answerable: someone who serves two
 * districts has two rows, and a term that ends carries an end date instead of the row disappearing.
 * A boolean column cannot say who represented what, or when.
 *
 * Coaching and umpiring stay in `Official`, because an official carries a grade, a certification
 * expiry and a fitness clearance that no member needs. Staff join that register with kind STAFF.
 */

export class PeopleError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'PeopleError'
  }
}

export const PERSON_MEMBERSHIP_ROLES = ['APEX_MEMBER', 'DISTRICT_MEMBER'] as const
export const MEMBERSHIP_STATUS = ['ACTIVE', 'ENDED', 'SUSPENDED'] as const

export const membershipSchema = z
  .object({
    personId: z.string().trim().min(1),
    orgUnitId: z.string().trim().min(1),
    role: z.enum(PERSON_MEMBERSHIP_ROLES),
    startsOn: z.coerce.date(),
    endsOn: z.coerce.date().optional(),
    status: z.enum(MEMBERSHIP_STATUS).default('ACTIVE'),
    position: z.string().trim().max(120).optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .refine((data) => !data.endsOn || data.endsOn.getTime() >= data.startsOn.getTime(), {
    message: 'A membership cannot end before it starts',
    path: ['endsOn'],
  })

export const membershipEndSchema = z.object({
  membershipId: z.string().trim().min(1),
  endsOn: z.coerce.date(),
  // Why the term ended. Recorded, because "who represented what" is only useful with the reason.
  reason: z.string().trim().max(500).optional(),
})

export type PeopleTx = Pick<
  Prisma.TransactionClient,
  'personMembership' | 'person' | 'orgUnit' | 'auditEvent'
>

type Actor = { userId: string }

/**
 * Records a membership.
 *
 * Refuses a person or unit that does not exist in this tenant, a term that ends before it starts,
 * and a second live membership of the same role in the same unit — the same overlap rule the
 * officials register applies to appointments.
 */
export async function addMembership(tx: PeopleTx, _session: Actor, input: unknown) {
  const data = membershipSchema.parse(input)

  const person = await tx.person.findFirst({
    where: { id: data.personId },
    select: { id: true, fullName: true },
  })
  if (!person) throw new PeopleError(404, 'Person not found')

  const orgUnit = await tx.orgUnit.findFirst({
    where: { id: data.orgUnitId },
    select: { id: true, name: true, kind: true, isActive: true },
  })
  if (!orgUnit) throw new PeopleError(404, 'Organisational unit not found')
  if (!orgUnit.isActive) throw new PeopleError(409, `${orgUnit.name} is not an active unit`)

  const overlapping = await tx.personMembership.findFirst({
    where: {
      personId: data.personId,
      orgUnitId: data.orgUnitId,
      role: data.role,
      status: { not: 'ENDED' },
    },
    select: { id: true },
  })
  if (overlapping) {
    throw new PeopleError(
      409,
      `${person.fullName} already holds an open ${data.role.replace('_', ' ').toLowerCase()} membership of ${orgUnit.name}`,
    )
  }

  return tx.personMembership.create({
    data: ownedByTenant({
      personId: data.personId,
      orgUnitId: data.orgUnitId,
      role: data.role,
      startsOn: data.startsOn,
      endsOn: data.endsOn ?? null,
      status: data.status,
      position: data.position ?? null,
      notes: data.notes ?? null,
    }),
  })
}

/**
 * Ends a membership. The row is kept: it is the record of who served, and deleting it would make
 * the history wrong rather than absent.
 */
export async function endMembership(tx: PeopleTx, _session: Actor, input: unknown) {
  const data = membershipEndSchema.parse(input)

  const existing = await tx.personMembership.findFirst({
    where: { id: data.membershipId },
    select: { id: true, status: true, startsOn: true },
  })
  if (!existing) throw new PeopleError(404, 'Membership not found')
  if (existing.status === 'ENDED') throw new PeopleError(409, 'This membership has already ended')
  if (data.endsOn.getTime() < existing.startsOn.getTime()) {
    throw new PeopleError(422, 'A membership cannot end before it starts')
  }

  return tx.personMembership.update({
    where: { id: data.membershipId },
    data: {
      endsOn: data.endsOn,
      status: 'ENDED',
      ...(data.reason ? { notes: data.reason } : {}),
    },
  })
}

export interface MembershipFilter {
  readonly role?: (typeof PERSON_MEMBERSHIP_ROLES)[number]
  readonly status?: (typeof MEMBERSHIP_STATUS)[number]
  readonly orgUnitId?: string
  readonly personId?: string
}

/** Memberships newest first, with the person and unit they belong to. */
export async function listMemberships(tx: PeopleTx, filter: MembershipFilter = {}) {
  const where: Record<string, unknown> = {}
  if (filter.role) where.role = filter.role
  if (filter.status) where.status = filter.status
  if (filter.orgUnitId) where.orgUnitId = filter.orgUnitId
  if (filter.personId) where.personId = filter.personId

  return tx.personMembership.findMany({
    where,
    orderBy: [{ startsOn: 'desc' }, { createdAt: 'desc' }],
    include: {
      person: { select: { id: true, fullName: true, verificationStatus: true } },
      orgUnit: { select: { id: true, name: true, kind: true } },
    },
  })
}