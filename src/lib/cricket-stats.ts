/**
 * Cricket performance aggregation (addendum §2 — "Cricket evidence").
 *
 * Everything here is pure: it sums the underlying per-innings line records into the aggregates
 * the decision screen compares, and never averages a per-match average. Denominators of zero
 * yield `null` with a short explanation (a dash on the screen), exactly as the spec requires.
 *
 * The rules, verbatim from the addendum:
 *   - batting average = runs / dismissals
 *   - batting strike rate = 100 × runs / balls faced
 *   - bowling average = runs conceded / wickets
 *   - bowling strike rate = legal balls / wickets
 *   - economy (six-ball overs) = 6 × runs conceded / legal balls
 *   - 4.2 overs is 26 balls
 *   - a dash with explanation for zero denominators
 *   - never average individual match averages
 */

export type CricketFormat = 'RED_BALL' | 'ONE_DAY' | 'T20'

export type BattingStatus = 'OUT' | 'NOT_OUT' | 'DNB' | 'ABSENT'

export interface BattingLine {
  scorecardId: string
  personId: string
  inningsNumber: number
  /** OUT | NOT_OUT | DNB | ABSENT. A `string` so the Prisma-selected column matches without a cast. */
  battingStatus: BattingStatus | string
  runs: number
  ballsFaced: number
  fours: number
  sixes: number
  position: number | null
}

export interface BowlingLine {
  scorecardId: string
  personId: string
  inningsNumber: number
  legalBalls: number
  runsConceded: number
  wickets: number
  maidens: number
}

export interface FieldingLine {
  scorecardId: string
  personId: string
  catches: number
  stumpings: number
  runOuts: number
  byes: number
}

/** A value that is a dash when its denominator is zero, with the reason shown instead. */
export interface Stat {
  value: number | null
  reason: string | null
}

export interface BattingStats {
  matches: number
  innings: number
  notOuts: number
  dismissals: number
  runs: number
  balls: number
  fours: number
  sixes: number
  fifties: number
  hundreds: number
  highest: number
  average: Stat
  strikeRate: Stat
}

export interface BowlingStats {
  matches: number
  balls: number
  runs: number
  wickets: number
  maidens: number
  average: Stat
  economy: Stat
  strikeRate: Stat
}

export interface FieldingStats {
  matches: number
  catches: number
  stumpings: number
  runOuts: number
  byes: number
}

const round2 = (value: number): number => Math.round(value * 100) / 100

/** A computed value, or a dash reason when the denominator is zero. */
function ratio(numerator: number, denominator: number, reason: string): Stat {
  return denominator === 0 ? { value: null, reason } : { value: round2(numerator / denominator), reason: null }
}

/**
 * Aggregates one player's batting lines into the decision-screen totals.
 *
 * A match is a scorecard the player appeared in (batted, or was in the XI but did not bat). An
 * innings is a line where the player actually batted (OUT or NOT_OUT). ABSENT lines count for
 * nothing: the player was not there. DNB lines count the match but not an innings.
 */
export function aggregateBatting(lines: BattingLine[]): BattingStats {
  let runs = 0
  let balls = 0
  let fours = 0
  let sixes = 0
  let innings = 0
  let dismissals = 0
  let notOuts = 0
  let fifties = 0
  let hundreds = 0
  let highest = 0
  const matchIds = new Set<string>()

  for (const line of lines) {
    if (line.battingStatus === 'ABSENT') continue
    matchIds.add(line.scorecardId)
    if (line.battingStatus === 'DNB') continue

    innings += 1
    runs += line.runs
    balls += line.ballsFaced
    fours += line.fours
    sixes += line.sixes
    if (line.runs >= 100) hundreds += 1
    else if (line.runs >= 50) fifties += 1
    if (line.runs > highest) highest = line.runs

    if (line.battingStatus === 'NOT_OUT') notOuts += 1
    else if (line.battingStatus === 'OUT') dismissals += 1
  }

  return {
    matches: matchIds.size,
    innings,
    notOuts,
    dismissals,
    runs,
    balls,
    fours,
    sixes,
    fifties,
    hundreds,
    highest,
    average: ratio(runs, dismissals, 'not dismissed'),
    strikeRate: ratio(100 * runs, balls, 'no balls faced'),
  }
}

/** Aggregates one player's bowling lines. A zero-wicket spell still contributes runs and balls. */
export function aggregateBowling(lines: BowlingLine[]): BowlingStats {
  let balls = 0
  let runs = 0
  let wickets = 0
  let maidens = 0
  const matchIds = new Set<string>()

  for (const line of lines) {
    matchIds.add(line.scorecardId)
    balls += line.legalBalls
    runs += line.runsConceded
    wickets += line.wickets
    maidens += line.maidens
  }

  return {
    matches: matchIds.size,
    balls,
    runs,
    wickets,
    maidens,
    average: ratio(runs, wickets, 'no wickets'),
    economy: ratio(6 * runs, balls, 'no balls bowled'),
    strikeRate: ratio(balls, wickets, 'no wickets'),
  }
}

/** Aggregates one player's fielding lines (catches, stumpings, run-outs; byes for keepers). */
export function aggregateFielding(lines: FieldingLine[]): FieldingStats {
  let catches = 0
  let stumpings = 0
  let runOuts = 0
  let byes = 0
  const matchIds = new Set<string>()

  for (const line of lines) {
    matchIds.add(line.scorecardId)
    catches += line.catches
    stumpings += line.stumpings
    runOuts += line.runOuts
    byes += line.byes
  }

  return { matches: matchIds.size, catches, stumpings, runOuts, byes }
}

/**
 * Formats a ball count as overs in cricket convention: 26 balls is "4.2" (four overs, two balls).
 * Balls under six show as "0.<n>".
 */
export function formatOvers(balls: number): string {
  if (balls < 0) throw new Error('A ball count cannot be negative')
  return `${Math.floor(balls / 6)}.${balls % 6}`
}

/**
 * Parses cricket overs notation into a ball count: "4.2" is 26 balls.
 * Rejects a fractional ball component of six or more ("4.6" is invalid — six balls make an over).
 */
export function oversToBalls(overs: string): number {
  const match = /^(\d+)\.(\d)$/.exec(overs.trim())
  if (!match) throw new Error(`Invalid overs notation: "${overs}" (expected e.g. "4.2")`)
  const whole = Number(match[1])
  const balls = Number(match[2])
  if (balls >= 6) throw new Error(`Invalid overs notation: "${overs}" (a ball component of 6 or more is a full over)`)
  return whole * 6 + balls
}
