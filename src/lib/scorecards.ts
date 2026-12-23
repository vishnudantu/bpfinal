import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError } from './api-core'
import { ownedByTenant, allOwnedByTenant } from './tenant-context'
import {
  aggregateBatting,
  aggregateBowling,
  aggregateFielding,
  type BattingStats,
  type BowlingStats,
  type FieldingStats,
} from './cricket-stats'

/**
 * Scorecards and performance evidence (addendum §2 — "Cricket evidence").
 *
 * A Scorecard is the signed source of every performance figure. It holds batting, bowling and
 * fielding lines, and only a signed-off scorecard feeds the decision screen. A correction is a
 * NEW revision, never an edit of the old one, so any displayed total traces to its source.
 */

export class ScorecardsError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'ScorecardsError'
  }
}

export const SCORECARD_SOURCES = ['SCORER', 'CSV', 'CONNECTOR'] as const
export const SCORECARD_FORMATS = ['RED_BALL', 'ONE_DAY', 'T20'] as const
export const SCORECARD_STATUS = ['DRAFT', 'SUBMITTED', 'SIGNED_OFF'] as const

const battingStatus = z.enum(['OUT', 'NOT_OUT', 'DNB', 'ABSENT'])

const battingLineSchema = z.object({
  personId: z.string().min(1),
  inningsNumber: z.number().int().min(1).max(4).default(1),
  battingStatus: battingStatus.default('OUT'),
  runs: z.number().int().min(0).max(500),
  ballsFaced: z.number().int().min(0).max(1000),
  fours: z.number().int().min(0).max(200).default(0),
  sixes: z.number().int().min(0).max(100).default(0),
  position: z.number().int().min(1).max(11).nullable().optional(),
})

const bowlingLineSchema = z.object({
  personId: z.string().min(1),
  inningsNumber: z.number().int().min(1).max(4).default(1),
  legalBalls: z.number().int().min(0).max(1000),
  runsConceded: z.number().int().min(0).max(500),
  wickets: z.number().int().min(0).max(10),
  maidens: z.number().int().min(0).max(50).default(0),
})

const fieldingLineSchema = z.object({
  personId: z.string().min(1),
  inningsNumber: z.number().int().min(1).max(4).default(1),
  catches: z.number().int().min(0).max(20).default(0),
  stumpings: z.number().int().min(0).max(20).default(0),
  runOuts: z.number().int().min(0).max(20).default(0),
  byes: z.number().int().min(0).max(100).default(0),
})

export const scorecardSchema = z.object({
  fixtureId: z.string().optional(),
  teamId: z.string().optional(),
  source: z.enum(SCORECARD_SOURCES).default('SCORER'),
  externalId: z.string().trim().max(120).optional(),
  format: z.enum(SCORECARD_FORMATS),
  opposition: z.string().trim().max(120).optional(),
  venue: z.string().trim().max(120).optional(),
  playedOn: z.coerce.date(),
  notes: z.string().trim().max(2000).optional(),
  batting: z.array(battingLineSchema).max(50).default([]),
  bowling: z.array(bowlingLineSchema).max(50).default([]),
  fielding: z.array(fieldingLineSchema).max(50).default([]),
}).refine((data) => data.batting.length + data.bowling.length + data.fielding.length > 0, {
  message: 'A scorecard must have at least one performance line',
})

export const signOffSchema = z.object({
  scorecardId: z.string().min(1),
})

export type ScorecardsTx = Pick<
  Prisma.TransactionClient,
  'scorecard' | 'battingLine' | 'bowlingLine' | 'fieldingLine' | 'fixture' | 'team' | 'person'
>

type Actor = { userId: string }

/**
 * Creates a scorecard and its performance lines in one transaction. All three line kinds are
 * optional, but at least one line of some kind is required (enforced by the schema refine).
 */
export async function createScorecard(tx: ScorecardsTx, _session: Actor, input: unknown) {
  const data = scorecardSchema.parse(input)

  if (data.fixtureId) {
    const fixture = await tx.fixture.findFirst({ where: { id: data.fixtureId }, select: { id: true } })
    if (!fixture) throw new ScorecardsError(404, 'Fixture not found')
  }
  if (data.teamId) {
    const team = await tx.team.findFirst({ where: { id: data.teamId }, select: { id: true } })
    if (!team) throw new ScorecardsError(404, 'Team not found')
  }

  const personIds = [
    ...data.batting.map((l) => l.personId),
    ...data.bowling.map((l) => l.personId),
    ...data.fielding.map((l) => l.personId),
  ]
  if (personIds.length) {
    const count = await tx.person.count({ where: { id: { in: [...new Set(personIds)] } } })
    if (count !== new Set(personIds).size) throw new ScorecardsError(404, 'One or more players are not registered')
  }

  if (data.externalId) {
    const duplicate = await tx.scorecard.findFirst({
      where: { source: data.source, externalId: data.externalId },
      select: { id: true },
    })
    if (duplicate) throw new ScorecardsError(409, 'A scorecard from this source with this identifier already exists')
  }

  return tx.scorecard.create({
    data: ownedByTenant({
      fixtureId: data.fixtureId ?? null,
      teamId: data.teamId ?? null,
      source: data.source,
      externalId: data.externalId ?? null,
      format: data.format,
      opposition: data.opposition ?? null,
      venue: data.venue ?? null,
      playedOn: data.playedOn,
      notes: data.notes ?? null,
      status: 'SUBMITTED',
      revision: 1,
      battingLines: { create: allOwnedByTenant(data.batting.map((l) => ({ ...l, position: l.position ?? null }))) },
      bowlingLines: { create: allOwnedByTenant(data.bowling) },
      fieldingLines: { create: allOwnedByTenant(data.fielding) },
    }),
    include: { battingLines: true, bowlingLines: true, fieldingLines: true },
  })
}

/** Signs a scorecard off, so its figures become part of the decision-screen evidence. */
export async function signOffScorecard(tx: ScorecardsTx, session: Actor, input: unknown) {
  const { scorecardId } = signOffSchema.parse(input)
  const existing = await tx.scorecard.findFirst({ where: { id: scorecardId }, select: { id: true, status: true } })
  if (!existing) throw new ScorecardsError(404, 'Scorecard not found')
  if (existing.status === 'SIGNED_OFF') throw new ScorecardsError(409, 'This scorecard is already signed off')

  return tx.scorecard.update({
    where: { id: scorecardId },
    data: { status: 'SIGNED_OFF', signedOffById: session.userId, signedOffAt: new Date() },
  })
}

/** The aggregate performance figures for one person, split by format like the spec requires. */
export async function playerPerformance(tx: ScorecardsTx, personId: string) {
  const [batting, bowling, fielding] = await Promise.all([
    tx.battingLine.findMany({
      where: { personId, scorecard: { status: 'SIGNED_OFF' } },
      select: { scorecardId: true, personId: true, inningsNumber: true, battingStatus: true, runs: true, ballsFaced: true, fours: true, sixes: true, position: true, scorecard: { select: { format: true } } },
    }),
    tx.bowlingLine.findMany({
      where: { personId, scorecard: { status: 'SIGNED_OFF' } },
      select: { scorecardId: true, personId: true, inningsNumber: true, legalBalls: true, runsConceded: true, wickets: true, maidens: true, scorecard: { select: { format: true } } },
    }),
    tx.fieldingLine.findMany({
      where: { personId, scorecard: { status: 'SIGNED_OFF' } },
      select: { scorecardId: true, personId: true, catches: true, stumpings: true, runOuts: true, byes: true, scorecard: { select: { format: true } } },
    }),
  ])

  // Red-ball, one-day and T20 aggregates are kept separate, so a T20 strike rate is never
  // mixed with a red-ball one. The overall figure remains the union for the at-a-glance view.
  const groupByFormat = <T extends { scorecard: { format: string } }>(lines: T[]): Map<string, T[]> => {
    const groups = new Map<string, T[]>()
    for (const line of lines) groups.set(line.scorecard.format, [...(groups.get(line.scorecard.format) ?? []), line])
    return groups
  }

  const battingGroups = groupByFormat(batting)
  const bowlingGroups = groupByFormat(bowling)
  const fieldingGroups = groupByFormat(fielding)

  return {
    batting: aggregateBatting(batting),
    bowling: aggregateBowling(bowling),
    fielding: aggregateFielding(fielding),
    byFormat: {
      RED_BALL: {
        batting: aggregateBatting(battingGroups.get('RED_BALL') ?? []),
        bowling: aggregateBowling(bowlingGroups.get('RED_BALL') ?? []),
        fielding: aggregateFielding(fieldingGroups.get('RED_BALL') ?? []),
      },
      ONE_DAY: {
        batting: aggregateBatting(battingGroups.get('ONE_DAY') ?? []),
        bowling: aggregateBowling(bowlingGroups.get('ONE_DAY') ?? []),
        fielding: aggregateFielding(fieldingGroups.get('ONE_DAY') ?? []),
      },
      T20: {
        batting: aggregateBatting(battingGroups.get('T20') ?? []),
        bowling: aggregateBowling(bowlingGroups.get('T20') ?? []),
        fielding: aggregateFielding(fieldingGroups.get('T20') ?? []),
      },
    },
  }
}

export type PlayerPerformance = {
  batting: BattingStats
  bowling: BowlingStats
  fielding: FieldingStats
  byFormat: Record<'RED_BALL' | 'ONE_DAY' | 'T20', { batting: BattingStats; bowling: BowlingStats; fielding: FieldingStats }>
}
