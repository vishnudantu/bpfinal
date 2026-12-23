import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError } from './api-core'
import { ownedByTenant } from './tenant-context'

/**
 * Competitions and fixtures (Release 3 — season administration).
 *
 * A Competition has Editions (one per Season), Teams enter Editions, and Fixtures pair teams on
 * a date. A Fixture may link to the existing `Match` record so the ticketing side (inventory,
 * gates) still owns matchday operations while the fixture owns the competition structure.
 */

export class CompetitionsError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'CompetitionsError'
  }
}

export const TEAM_KINDS = ['CLUB', 'ACADEMY', 'DISTRICT', 'FRANCHISE'] as const
export const TEAM_ENTRY_STATUS = ['REGISTERED', 'CONFIRMED', 'WITHDRAWN'] as const
export const FIXTURE_STATUS = ['SCHEDULED', 'COMPLETED', 'POSTPONED', 'CANCELLED'] as const

const code = z.string().trim().min(2).max(20).regex(/^[A-Z0-9_-]+$/, 'Uppercase letters, digits, underscores and hyphens')
const name = z.string().trim().min(2).max(120)

export const competitionSchema = z.object({
  code,
  name,
  gender: z.string().trim().max(10).optional(),
  category: z.string().trim().max(20).optional(),
})

export const editionSchema = z.object({
  competitionId: z.string().min(1),
  seasonId: z.string().min(1),
  label: z.string().trim().min(2).max(40),
  playingConditionsVersion: z.string().trim().max(40).optional(),
  entryDeadline: z.coerce.date().optional(),
  startsOn: z.coerce.date().optional(),
  endsOn: z.coerce.date().optional(),
})

export const teamSchema = z.object({
  code,
  name,
  kind: z.enum(TEAM_KINDS).optional(),
  homeGround: z.string().trim().max(120).optional(),
})

export const teamEntrySchema = z.object({
  editionId: z.string().min(1),
  teamId: z.string().min(1),
})

export const fixtureSchema = z.object({
  editionId: z.string().min(1),
  homeTeamId: z.string().optional(),
  awayTeamId: z.string().optional(),
  matchId: z.string().optional(),
  round: z.string().trim().max(40).optional(),
  scheduledOn: z.coerce.date().optional(),
})

export type CompetitionsTx = Pick<
  Prisma.TransactionClient,
  'competition' | 'edition' | 'team' | 'teamEntry' | 'fixture' | 'season' | 'match'
>

type Actor = { userId: string }

export async function createCompetition(tx: CompetitionsTx, _session: Actor, input: unknown) {
  const data = competitionSchema.parse(input)
  const existing = await tx.competition.findFirst({ where: { code: data.code }, select: { id: true } })
  if (existing) throw new CompetitionsError(409, 'A competition with this code already exists')
  return tx.competition.create({
    data: ownedByTenant({ code: data.code, name: data.name, gender: data.gender ?? null, category: data.category ?? null }),
  })
}

export async function createEdition(tx: CompetitionsTx, _session: Actor, input: unknown) {
  const data = editionSchema.parse(input)
  const competition = await tx.competition.findFirst({ where: { id: data.competitionId }, select: { id: true } })
  if (!competition) throw new CompetitionsError(404, 'Competition not found')
  const season = await tx.season.findFirst({ where: { id: data.seasonId }, select: { id: true } })
  if (!season) throw new CompetitionsError(404, 'Season not found')
  if (data.endsOn && data.startsOn && data.endsOn <= data.startsOn) {
    throw new CompetitionsError(400, 'The edition must end after it starts')
  }
  const duplicate = await tx.edition.findFirst({
    where: { competitionId: data.competitionId, label: data.label },
    select: { id: true },
  })
  if (duplicate) throw new CompetitionsError(409, 'This competition already has an edition with this label')
  return tx.edition.create({
    data: ownedByTenant({
      competitionId: data.competitionId,
      seasonId: data.seasonId,
      label: data.label,
      playingConditionsVersion: data.playingConditionsVersion ?? null,
      entryDeadline: data.entryDeadline ?? null,
      startsOn: data.startsOn ?? null,
      endsOn: data.endsOn ?? null,
    }),
  })
}

export async function createTeam(tx: CompetitionsTx, _session: Actor, input: unknown) {
  const data = teamSchema.parse(input)
  const existing = await tx.team.findFirst({ where: { code: data.code }, select: { id: true } })
  if (existing) throw new CompetitionsError(409, 'A team with this code already exists')
  return tx.team.create({
    data: ownedByTenant({ code: data.code, name: data.name, kind: data.kind ?? null, homeGround: data.homeGround ?? null }),
  })
}

export async function enterTeam(tx: CompetitionsTx, _session: Actor, input: unknown) {
  const data = teamEntrySchema.parse(input)
  const edition = await tx.edition.findFirst({ where: { id: data.editionId }, select: { id: true } })
  if (!edition) throw new CompetitionsError(404, 'Edition not found')
  const team = await tx.team.findFirst({ where: { id: data.teamId }, select: { id: true } })
  if (!team) throw new CompetitionsError(404, 'Team not found')
  const duplicate = await tx.teamEntry.findFirst({
    where: { editionId: data.editionId, teamId: data.teamId },
    select: { id: true },
  })
  if (duplicate) throw new CompetitionsError(409, 'This team is already entered in this edition')
  return tx.teamEntry.create({
    data: ownedByTenant({ editionId: data.editionId, teamId: data.teamId, status: 'REGISTERED' }),
  })
}

export async function scheduleFixture(tx: CompetitionsTx, _session: Actor, input: unknown) {
  const data = fixtureSchema.parse(input)
  const edition = await tx.edition.findFirst({ where: { id: data.editionId }, select: { id: true } })
  if (!edition) throw new CompetitionsError(404, 'Edition not found')
  if (data.homeTeamId && !(await tx.team.findFirst({ where: { id: data.homeTeamId }, select: { id: true } }))) {
    throw new CompetitionsError(404, 'Home team not found')
  }
  if (data.awayTeamId && !(await tx.team.findFirst({ where: { id: data.awayTeamId }, select: { id: true } }))) {
    throw new CompetitionsError(404, 'Away team not found')
  }
  return tx.fixture.create({
    data: ownedByTenant({
      editionId: data.editionId,
      homeTeamId: data.homeTeamId ?? null,
      awayTeamId: data.awayTeamId ?? null,
      matchId: data.matchId ?? null,
      round: data.round ?? null,
      scheduledOn: data.scheduledOn ?? null,
      status: 'SCHEDULED',
    }),
  })
}
