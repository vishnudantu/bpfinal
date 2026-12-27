import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError } from './api-core'
import { ownedByTenant } from './tenant-context'

/**
 * The U19 selection pilot: a stable Person, a Season with an eligibility rule, district
 * nomination, registrar eligibility checks, independent assessor observations, committee
 * selection with recusals, immutable squad publication and manager handover.
 *
 * Every write is tenant-scoped by the session (the Prisma extension stamps the tenant and the
 * database enforces it a second time). Selector comments are stored but never appear in the
 * published squad projection, which exposes only approved fields.
 */

export class SelectionError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'SelectionError'
  }
}

export const PERSON_VERIFICATION = ['UNVERIFIED', 'IN_REVIEW', 'VERIFIED'] as const
export const NOMINATION_STATUS = ['SUBMITTED', 'UNDER_REVIEW', 'ELIGIBLE', 'INELIGIBLE', 'WITHDRAWN'] as const
export const ELIGIBILITY_OUTCOME = ['VERIFIED_ELIGIBLE', 'INELIGIBLE', 'PROOF_UNREADABLE', 'PENDING_REPLACEMENT'] as const
export const SQUAD_ROLE = ['SELECTED', 'RESERVE', 'REPLACEMENT'] as const

const name = z.string().trim().min(2, 'Name must be at least 2 characters').max(120, 'Name must be at most 120 characters')

export const personSchema = z.object({
  fullName: name,
  nameVariants: z.array(z.string().trim().max(120)).max(20).optional(),
  dateOfBirth: z.coerce.date().optional(),
  playingRoles: z.array(z.string().trim().max(40)).max(10).optional(),
  battingHand: z.string().trim().max(20).optional(),
  bowlingStyle: z.string().trim().max(40).optional(),
  homeDistrict: z.string().trim().max(80).optional(),
})

export const seasonSchema = z.object({
  code: z.string().trim().min(2).max(20).regex(/^[A-Z0-9_-]+$/, 'Code must be uppercase letters, digits, underscores and hyphens'),
  name: name,
  category: z.string().trim().min(2).max(20),
  seasonYear: z.number().int().min(2000).max(2100),
  startsOn: z.coerce.date().optional(),
  endsOn: z.coerce.date().optional(),
  eligibilityRule: z.record(z.string(), z.unknown()).optional(),
})

export const nominationSchema = z.object({
  personId: z.string().min(1),
  seasonId: z.string().min(1),
  district: z.string().trim().min(2).max(80),
})

export const eligibilitySchema = z.object({
  nominationId: z.string().min(1),
  outcome: z.enum(ELIGIBILITY_OUTCOME),
  reason: z.string().trim().max(1000).optional(),
  ruleSnapshot: z.record(z.string(), z.unknown()).optional(),
})

export const assessmentSchema = z.object({
  nominationId: z.string().min(1),
  session: z.string().trim().max(80).optional(),
  conditions: z.string().trim().max(200).optional(),
  rubricVersion: z.string().trim().max(40).optional(),
  scale: z.string().trim().max(40).optional(),
  observations: z.record(z.string(), z.unknown()).optional(),
  opinion: z.string().trim().max(2000).optional(),
})

export const recusalSchema = z.object({
  personId: z.string().min(1),
  reason: z.string().trim().max(1000).optional(),
})

export const selectionSchema = z.object({
  seasonId: z.string().min(1),
  rationale: z.string().trim().max(2000).optional(),
  members: z.array(z.object({
    personId: z.string().min(1),
    role: z.enum(SQUAD_ROLE),
    reason: z.string().trim().max(1000).optional(),
  })).min(1),
})

export type SelectionTx = Pick<
  Prisma.TransactionClient,
  'person' | 'playerProfile' | 'personGuardian' | 'season' | 'nomination' | 'eligibilityCheck' | 'assessment' | 'recusal' | 'selection' | 'squad' | 'squadMember' | 'squadHandover' | 'user'
>

type Actor = { userId: string }

/** Returns the person id for a nomination, or throws 404 if the nomination is absent. */
async function nominationOwner(tx: SelectionTx, nominationId: string): Promise<string> {
  const nomination = await tx.nomination.findFirst({ where: { id: nominationId }, select: { personId: true } })
  if (!nomination) throw new SelectionError(404, 'Nomination not found')
  return nomination.personId
}

export async function registerPerson(
  tx: SelectionTx,
  _session: Actor,
  input: unknown,
) {
  const data = personSchema.parse(input)
  const person = await tx.person.create({
    data: ownedByTenant({
      fullName: data.fullName,
      nameVariants: data.nameVariants ?? [],
      dateOfBirth: data.dateOfBirth ?? null,
      contactPermissions: Prisma.JsonNull,
    }),
  })

  // The cricket attributes still arrive on the same request — that is the caller's contract and it
  // has not changed — but they are stored on a profile rather than on the person. Only a profile
  // is created when there is something to put in it, so an administrator added here has none.
  const hasCricket = Boolean(
    data.playingRoles?.length || data.battingHand || data.bowlingStyle || data.homeDistrict,
  )
  if (!hasCricket) return person

  return tx.playerProfile.create({
    data: ownedByTenant({
      personId: person.id,
      playingRoles: data.playingRoles ?? [],
      battingHand: data.battingHand ?? null,
      bowlingStyle: data.bowlingStyle ?? null,
      homeDistrict: data.homeDistrict ?? null,
    }),
  }).then((profile: { id: string }) => ({ ...person, playerProfile: profile }))
}

export async function createSeason(
  tx: SelectionTx,
  _session: Actor,
  input: unknown,
) {
  const data = seasonSchema.parse(input)
  const existing = await tx.season.findFirst({ where: { code: data.code }, select: { id: true } })
  if (existing) throw new SelectionError(409, 'A season with this code already exists')
  if (data.endsOn && data.startsOn && data.endsOn <= data.startsOn) {
    throw new SelectionError(400, 'The season must end after it starts')
  }
  return tx.season.create({
    data: ownedByTenant({
      code: data.code,
      name: data.name,
      category: data.category,
      seasonYear: data.seasonYear,
      startsOn: data.startsOn ?? null,
      endsOn: data.endsOn ?? null,
      eligibilityRule: (data.eligibilityRule ?? Prisma.JsonNull) as Prisma.InputJsonValue,
    }),
  })
}

/** A district submits one nomination per person per season. */
export async function submitNomination(
  tx: SelectionTx,
  session: Actor,
  input: unknown,
) {
  const data = nominationSchema.parse(input)
  const person = await tx.person.findFirst({ where: { id: data.personId }, select: { id: true } })
  if (!person) throw new SelectionError(404, 'Person not found')
  const season = await tx.season.findFirst({ where: { id: data.seasonId }, select: { id: true, isActive: true } })
  if (!season) throw new SelectionError(404, 'Season not found')
  if (!season.isActive) throw new SelectionError(409, 'The season is closed')
  const duplicate = await tx.nomination.findFirst({
    where: { seasonId: data.seasonId, personId: data.personId, district: data.district },
    select: { id: true },
  })
  if (duplicate) throw new SelectionError(409, 'This person is already nominated from this district')
  return tx.nomination.create({
    data: ownedByTenant({
      personId: data.personId,
      seasonId: data.seasonId,
      district: data.district,
      nominatedById: session.userId,
      status: 'SUBMITTED',
    }),
  })
}

/** The registrar reviews proof. A prior decision stays; a new check is a new row. */
export async function recordEligibility(
  tx: SelectionTx,
  session: Actor,
  input: unknown,
) {
  const data = eligibilitySchema.parse(input)
  await nominationOwner(tx, data.nominationId)
  const check = await tx.eligibilityCheck.create({
    data: ownedByTenant({
      nominationId: data.nominationId,
      checkedById: session.userId,
      outcome: data.outcome,
      reason: data.reason ?? null,
      ruleSnapshot: (data.ruleSnapshot ?? Prisma.JsonNull) as Prisma.InputJsonValue,
    }),
  })
  const nextStatus =
    data.outcome === 'VERIFIED_ELIGIBLE' ? 'ELIGIBLE'
    : data.outcome === 'INELIGIBLE' ? 'INELIGIBLE'
    : 'UNDER_REVIEW'
  await tx.nomination.update({ where: { id: data.nominationId }, data: { status: nextStatus } })
  return check
}

/** One assessor files an independent observation. */
export async function recordAssessment(
  tx: SelectionTx,
  session: Actor,
  input: unknown,
) {
  const data = assessmentSchema.parse(input)
  await nominationOwner(tx, data.nominationId)
  return tx.assessment.create({
    data: ownedByTenant({
      nominationId: data.nominationId,
      assessorId: session.userId,
      session: data.session ?? null,
      conditions: data.conditions ?? null,
      rubricVersion: data.rubricVersion ?? null,
      scale: data.scale ?? null,
      observations: (data.observations ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      opinion: data.opinion ?? null,
    }),
  })
}

/** A selector declares a conflict for a person, so they cannot decide that person. */
export async function declareRecusal(
  tx: SelectionTx,
  session: Actor,
  input: unknown,
) {
  const data = recusalSchema.parse(input)
  const person = await tx.person.findFirst({ where: { id: data.personId }, select: { id: true } })
  if (!person) throw new SelectionError(404, 'Person not found')
  return tx.recusal.create({
    data: ownedByTenant({
      personId: data.personId,
      selectorId: session.userId,
      reason: data.reason ?? null,
    }),
  })
}

/**
 * The committee signs a selection and publishes a squad revision. Immutable: a new decision and
 * a new squad revision. A selector who recused themselves for a person cannot select that person.
 */
export async function signSelection(
  tx: SelectionTx,
  session: Actor,
  input: unknown,
) {
  const data = selectionSchema.parse(input)
  const season = await tx.season.findFirst({ where: { id: data.seasonId }, select: { id: true } })
  if (!season) throw new SelectionError(404, 'Season not found')

  // A selector cannot decide a person they recused.
  const personIds = [...new Set(data.members.map((m) => m.personId))]
  const recusals = await tx.recusal.findMany({
    where: { selectorId: session.userId, personId: { in: personIds } },
    select: { personId: true },
  })
  if (recusals.length > 0) {
    throw new SelectionError(403, 'You have recused yourself for one of these players and cannot select them')
  }

  // Every selected person must be eligible for this season (an ELIGIBLE nomination exists).
  const eligible = await tx.nomination.findMany({
    where: { seasonId: data.seasonId, personId: { in: personIds }, status: 'ELIGIBLE' },
    select: { personId: true },
  })
  const eligibleSet = new Set(eligible.map((e) => e.personId))
  const ineligible = personIds.filter((id) => !eligibleSet.has(id))
  if (ineligible.length > 0) {
    throw new SelectionError(409, 'Every selected player must be eligible: one or more are not')
  }

  const selection = await tx.selection.create({
    data: ownedByTenant({
      seasonId: data.seasonId,
      decidedById: session.userId,
      rationale: data.rationale ?? null,
      evidenceSnapshot: { members: data.members.map((m) => m.personId) },
    }),
  })

  const revision = await nextSquadRevision(tx, data.seasonId)
  const squad = await tx.squad.create({
    data: ownedByTenant({
      seasonId: data.seasonId,
      selectionId: selection.id,
      revision,
      status: 'PUBLISHED',
      publishedById: session.userId,
    }),
  })
  for (const member of data.members) {
    await tx.squadMember.create({
      data: ownedByTenant({
        squadId: squad.id,
        personId: member.personId,
        role: member.role,
        reason: member.reason ?? null,
      }),
    })
  }
  return { selection, squad }
}

async function nextSquadRevision(tx: SelectionTx, seasonId: string): Promise<number> {
  const last = await tx.squad.findFirst({
    where: { seasonId },
    orderBy: { revision: 'desc' },
    select: { revision: true },
  })
  return (last?.revision ?? 0) + 1
}

/** The manager records receipt of a published squad revision. */
export async function receiveSquad(
  tx: SelectionTx,
  session: Actor,
  input: { squadId: string },
) {
  const squad = await tx.squad.findFirst({ where: { id: input.squadId }, select: { id: true, status: true } })
  if (!squad) throw new SelectionError(404, 'Squad revision not found')
  if (squad.status !== 'PUBLISHED') throw new SelectionError(409, 'Only a published revision can be received')
  return tx.squadHandover.create({
    data: ownedByTenant({ squadId: input.squadId, managerId: session.userId }),
  })
}

/**
 * The public projection of a squad: approved fields only. Never the person's date of birth,
 * contact details or selector comments.
 */
export async function publishedSquad(tx: SelectionTx, squadId: string) {
  const squad = await tx.squad.findFirst({
    where: { id: squadId },
    include: {
      season: { select: { code: true, name: true, category: true, seasonYear: true } },
      members: {
        include: {
          person: {
            select: {
              id: true,
              fullName: true,
              playerProfile: {
                select: { playingRoles: true, battingHand: true, bowlingStyle: true, homeDistrict: true },
              },
            },
          },
        },
      },
    },
  })
  if (!squad) throw new SelectionError(404, 'Squad revision not found')
  return {
    id: squad.id,
    seasonId: squad.seasonId,
    seasonCode: squad.season.code,
    seasonName: squad.season.name,
    category: squad.season.category,
    seasonYear: squad.season.seasonYear,
    revision: squad.revision,
    publishedAt: squad.publishedAt,
    members: squad.members.map((m) => ({
      role: m.role,
      person: m.person,
    })),
  }
}
