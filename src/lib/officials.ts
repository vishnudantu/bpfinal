import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError } from './api-core'
import { ownedByTenant } from './tenant-context'

/**
 * Officials and coaches register (addendum §6 — "State monitoring").
 *
 * A single register holds coaches, umpires and referees, distinguished by `kind`. Appointments
 * are dated and overlap is refused, so an official can never be double-booked. Credential expiry
 * and fitness clearance are tracked so a state officer can watch them near their due date.
 */

export class OfficialsError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'OfficialsError'
  }
}

export const OFFICIAL_KINDS = ['COACH', 'UMPIRE', 'REFEREE', 'STAFF'] as const
export const FITNESS_STATUS = ['CLEARED', 'RESTRICTED', 'PENDING', 'EXPIRED'] as const

export const officialSchema = z.object({
  personId: z.string().min(1),
  kind: z.enum(OFFICIAL_KINDS),
  grade: z.string().trim().max(80).optional(),
  certificationValidUntil: z.coerce.date().optional(),
  fitnessStatus: z.enum(FITNESS_STATUS).default('PENDING'),
  district: z.string().trim().max(80).optional(),
})

export const appointmentSchema = z.object({
  officialId: z.string().min(1),
  fixtureId: z.string().optional(),
  orgUnitId: z.string().optional(),
  role: z.string().trim().max(80).optional(),
  startsOn: z.coerce.date(),
  endsOn: z.coerce.date().optional(),
})

export type OfficialsTx = Pick<
  Prisma.TransactionClient,
  'official' | 'officialAppointment' | 'person' | 'fixture' | 'orgUnit'
>

type Actor = { userId: string }

/** Registers an official (coach, umpire or referee) against a person record. */
export async function registerOfficial(tx: OfficialsTx, _session: Actor, input: unknown) {
  const data = officialSchema.parse(input)

  const person = await tx.person.findFirst({ where: { id: data.personId }, select: { id: true } })
  if (!person) throw new OfficialsError(404, 'Person not found')

  return tx.official.create({
    data: ownedByTenant({
      personId: data.personId,
      kind: data.kind,
      grade: data.grade ?? null,
      certificationValidUntil: data.certificationValidUntil ?? null,
      fitnessStatus: data.fitnessStatus,
      district: data.district ?? null,
    }),
    include: { person: { select: { id: true, fullName: true } } },
  })
}

/**
 * Appoints an official to a fixture or a centre, refusing an overlap so the official is never
 * double-booked. At least one of fixture/orgUnit must be given.
 */
export async function appointOfficial(tx: OfficialsTx, _session: Actor, input: unknown) {
  const data = appointmentSchema.parse(input)

  if (!data.fixtureId && !data.orgUnitId) {
    throw new OfficialsError(400, 'Appoint to a fixture or an organisation unit')
  }

  const official = await tx.official.findFirst({ where: { id: data.officialId }, select: { id: true } })
  if (!official) throw new OfficialsError(404, 'Official not found')

  if (data.fixtureId) {
    const fixture = await tx.fixture.findFirst({ where: { id: data.fixtureId }, select: { id: true } })
    if (!fixture) throw new OfficialsError(404, 'Fixture not found')
  }
  if (data.orgUnitId) {
    const unit = await tx.orgUnit.findFirst({ where: { id: data.orgUnitId }, select: { id: true } })
    if (!unit) throw new OfficialsError(404, 'Organisation unit not found')
  }

  // Refuse an overlapping appointment for the same official. Two intervals overlap when the
  // existing appointment starts before the new one ends AND the new one starts before the
  // existing one ends; a null end means "still open" (no end yet).
  const existing = await tx.officialAppointment.findMany({
    where: { officialId: data.officialId },
    select: { startsOn: true, endsOn: true },
  })
  const newEnd = data.endsOn ?? new Date(8640000000000000)
  const overlaps = existing.some((appt) => appt.startsOn < newEnd && (appt.endsOn === null || appt.endsOn > data.startsOn))
  if (overlaps) throw new OfficialsError(409, 'This official already has an overlapping appointment')

  // Refuse two officials holding the same role on the same fixture: a fixture can have only one
  // on-field umpire, one referee, etc. The role must be named for this to apply.
  if (data.fixtureId && data.role) {
    const sameRole = await tx.officialAppointment.findFirst({
      where: { fixtureId: data.fixtureId, role: data.role, officialId: { not: data.officialId } },
      select: { id: true },
    })
    if (sameRole) throw new OfficialsError(409, 'This fixture already has an official in that role')
  }

  return tx.officialAppointment.create({
    data: ownedByTenant({
      officialId: data.officialId,
      fixtureId: data.fixtureId ?? null,
      orgUnitId: data.orgUnitId ?? null,
      role: data.role ?? null,
      startsOn: data.startsOn,
      endsOn: data.endsOn ?? null,
    }),
  })
}
