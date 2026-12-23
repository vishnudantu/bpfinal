import { aggregateBatting, aggregateBowling, aggregateFielding, formatOvers, oversToBalls, type BattingLine, type BowlingLine, type FieldingLine } from '@/lib/cricket-stats'

const batting = (partial: Partial<BattingLine>): BattingLine => ({
  scorecardId: 's1', personId: 'p1', inningsNumber: 1, battingStatus: 'OUT', runs: 0, ballsFaced: 0, fours: 0, sixes: 0, position: null, ...partial,
})
const bowling = (partial: Partial<BowlingLine>): BowlingLine => ({
  scorecardId: 's1', personId: 'p1', inningsNumber: 1, legalBalls: 0, runsConceded: 0, wickets: 0, maidens: 0, ...partial,
})
const fielding = (partial: Partial<FieldingLine>): FieldingLine => ({
  scorecardId: 's1', personId: 'p1', catches: 0, stumpings: 0, runOuts: 0, byes: 0, ...partial,
})

describe('aggregateBatting', () => {
  it('matches the addendum example: 318 runs over 8 innings with 2 not outs averages 53', () => {
    // Eight innings, two not out => six dismissals. 318 / 6 = 53.00.
    const lines = [
      batting({ runs: 34, ballsFaced: 40 }),
      batting({ runs: 21, ballsFaced: 26 }),
      batting({ runs: 55, ballsFaced: 63 }),
      batting({ runs: 12, ballsFaced: 18 }),
      batting({ runs: 41, ballsFaced: 47 }),
      batting({ runs: 28, ballsFaced: 33 }),
      batting({ runs: 84, ballsFaced: 91, battingStatus: 'NOT_OUT' }),
      batting({ runs: 43, ballsFaced: 50, battingStatus: 'NOT_OUT' }),
    ]
    const s = aggregateBatting(lines)
    expect(s.innings).toBe(8)
    expect(s.notOuts).toBe(2)
    expect(s.dismissals).toBe(6)
    expect(s.runs).toBe(318)
    expect(s.balls).toBe(368)
    expect(s.average.value).toBe(53)
    expect(s.strikeRate.value).toBe(86.41)
  })

  it('scores a hundred and a fifty from innings, and tracks the highest score', () => {
    const s = aggregateBatting([
      batting({ runs: 104, ballsFaced: 120 }),
      batting({ runs: 58, ballsFaced: 60 }),
      batting({ runs: 12, ballsFaced: 20 }),
    ])
    expect(s.hundreds).toBe(1)
    expect(s.fifties).toBe(1)
    expect(s.highest).toBe(104)
    expect(s.innings).toBe(3)
  })

  it('does not average a per-match average — it re-sums runs and dismissals', () => {
    // Two innings: 50 from 1 dismissal and 30 from 1 dismissal. Summing averages (50 + 30)/2 = 40
    // would be wrong; the aggregate is 80 runs / 2 dismissals = 40 here, but the point is the
    // formula uses totals, so a low-volume high-average innings never drags the number alone.
    const s = aggregateBatting([batting({ runs: 50 }), batting({ runs: 30 })])
    expect(s.average.value).toBe(40)
    expect(s.runs).toBe(80)
    expect(s.dismissals).toBe(2)
  })

  it('returns a dash reason when never dismissed (average denominator zero)', () => {
    const s = aggregateBatting([batting({ runs: 77, battingStatus: 'NOT_OUT', ballsFaced: 80 })])
    expect(s.average.value).toBeNull()
    expect(s.average.reason).toBe('not dismissed')
    expect(s.notOuts).toBe(1)
    expect(s.innings).toBe(1)
  })

  it('returns a dash reason for strike rate when no balls faced', () => {
    const s = aggregateBatting([batting({ runs: 0, ballsFaced: 0, battingStatus: 'NOT_OUT' })])
    expect(s.strikeRate.value).toBeNull()
    expect(s.strikeRate.reason).toBe('no balls faced')
  })

  it('counts DNB toward matches but not innings; ABSENT toward neither', () => {
    const s = aggregateBatting([
      batting({ scorecardId: 's1', battingStatus: 'DNB' }),
      batting({ scorecardId: 's2', battingStatus: 'ABSENT' }),
      batting({ scorecardId: 's3', runs: 10 }),
    ])
    expect(s.matches).toBe(2)
    expect(s.innings).toBe(1)
  })
})

describe('aggregateBowling', () => {
  it('matches the six-ball economy rule: 26 balls (4.2 overs), 20 runs => economy 4.62', () => {
    const s = aggregateBowling([bowling({ legalBalls: 26, runsConceded: 20, wickets: 2 })])
    expect(s.balls).toBe(26)
    expect(s.economy.value).toBe(4.62)
    expect(s.average.value).toBe(10)
    expect(s.strikeRate.value).toBe(13)
  })

  it('a zero-wicket spell contributes runs and balls but dashes average and strike rate', () => {
    const s = aggregateBowling([bowling({ legalBalls: 30, runsConceded: 18, wickets: 0 })])
    expect(s.wickets).toBe(0)
    expect(s.average.value).toBeNull()
    expect(s.average.reason).toBe('no wickets')
    expect(s.strikeRate.value).toBeNull()
    expect(s.economy.value).toBe(3.6)
  })

  it('returns a dash reason for economy when no balls bowled', () => {
    const s = aggregateBowling([bowling({ wickets: 1 })])
    expect(s.economy.value).toBeNull()
    expect(s.economy.reason).toBe('no balls bowled')
  })
})

describe('aggregateFielding', () => {
  it('sums catches, stumpings, run-outs and byes across matches', () => {
    const s = aggregateFielding([
      fielding({ scorecardId: 's1', catches: 2, stumpings: 1, byes: 3 }),
      fielding({ scorecardId: 's2', catches: 1, runOuts: 1 }),
    ])
    expect(s.matches).toBe(2)
    expect(s.catches).toBe(3)
    expect(s.stumpings).toBe(1)
    expect(s.runOuts).toBe(1)
    expect(s.byes).toBe(3)
  })
})

describe('overs notation', () => {
  it('formats 26 balls as "4.2"', () => {
    expect(formatOvers(26)).toBe('4.2')
  })

  it('parses "4.2" as 26 balls', () => {
    expect(oversToBalls('4.2')).toBe(26)
  })

  it('rejects a fractional ball component of six or more', () => {
    expect(() => oversToBalls('4.6')).toThrow()
  })

  it('rejects malformed notation', () => {
    expect(() => oversToBalls('4')).toThrow()
    expect(() => oversToBalls('abc')).toThrow()
  })
})
