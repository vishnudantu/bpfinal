"use client"

import * as React from "react"
import { Plus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

/**
 * Scorecard entry as a scorer would fill it in.
 *
 * The previous form asked for comma-separated text: `personId,84,91,NOT_OUT`. That put three
 * technical demands on someone whose job is to record a match — look up an opaque identifier,
 * count legal deliveries, and remember an enum. A scorer thinks in names, in overs, and in
 * runs and wickets; everything else is derived.
 *
 * Two conversions happen here rather than in the scorer's head:
 *
 *  - Overs are entered as `10.3` and converted to legal deliveries. A over-balls notation is how
 *    every scorecard in cricket is written; 63 is not.
 *  - Strike rate and economy are computed for display. The API takes the raw figures and derives
 *    the rest, so nothing here is stored that could disagree with it.
 */

export interface BattingRow {
  personId: string
  runs: string
  ballsFaced: string
  fours: string
  sixes: string
  status: "OUT" | "NOT_OUT" | "DNB" | "ABSENT"
}

export interface BowlingRow {
  personId: string
  /** Over-balls, e.g. "10.3". Converted to legal deliveries on submit. */
  overs: string
  maidens: string
  runs: string
  wickets: string
}

export interface PlayerOption { id: string; fullName: string }

interface ScorecardRowsProps {
  people: PlayerOption[]
  batting: BattingRow[]
  onBattingChange: (rows: BattingRow[]) => void
  bowling: BowlingRow[]
  onBowlingChange: (rows: BowlingRow[]) => void
}

export const emptyBattingRow = (): BattingRow => ({ personId: "", runs: "", ballsFaced: "", fours: "", sixes: "", status: "OUT" })
export const emptyBowlingRow = (): BowlingRow => ({ personId: "", overs: "", maidens: "", runs: "", wickets: "" })

const OVERS_MAX = 50

/**
 * Overs to legal deliveries. "10.3" is ten overs and three balls, so 63.
 *
 * The second number counts balls within an over and cannot exceed five; 10.7 is not a notation
 * that exists, and silently accepting it would record a figure no scorecard could ever show.
 */
export function oversToLegalBalls(overs: string): number | null {
  const trimmed = overs.trim()
  if (trimmed === "") return null
  const match = /^(\d{1,2})(?:\.(\d{1}))?$/.exec(trimmed)
  if (!match) return null
  const completeOvers = Number(match[1])
  const balls = match[2] === undefined ? 0 : Number(match[2])
  if (balls > 5) return null
  if (completeOvers > OVERS_MAX) return null
  return completeOvers * 6 + balls
}

const strikeRate = (runs: number, balls: number): string =>
  balls > 0 ? ((runs / balls) * 100).toFixed(2) : "—"

const economy = (runs: number, legalBalls: number): string =>
  legalBalls > 0 ? (runs / (legalBalls / 6)).toFixed(2) : "—"

const cell = "h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm"

export function ScorecardRows({
  people,
  batting,
  onBattingChange,
  bowling,
  onBowlingChange,
}: ScorecardRowsProps) {
  const playerSelect = (value: string, onChange: (id: string) => void) => (
    <select value={value} onChange={(event) => onChange(event.target.value)} className={`${cell} pr-6`}>
      <option value="">Select player…</option>
      {people.map((person) => <option key={person.id} value={person.id}>{person.fullName}</option>)}
    </select>
  )

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <div>
          <Label className="text-sm">Batting</Label>
          <p className="text-xs text-muted-foreground">Strike rate is worked out for you.</p>
        </div>

        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="px-2 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Batter</th>
                <th className="px-2 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">How out</th>
                <th className="w-16 px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Runs</th>
                <th className="w-16 px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Balls</th>
                <th className="w-14 px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">4s</th>
                <th className="w-14 px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">6s</th>
                <th className="w-16 px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">SR</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {batting.map((row, index) => {
                const runs = Number(row.runs || 0)
                const balls = Number(row.ballsFaced || 0)
                return (
                  <tr key={index} className="border-t">
                    <td className="px-2 py-1.5">{playerSelect(row.personId, (id) => onBattingChange(batting.map((r, i) => i === index ? { ...r, personId: id } : r)))}</td>
                    <td className="px-2 py-1.5">
                      <select
                        value={row.status}
                        onChange={(event) => onBattingChange(batting.map((r, i) => i === index ? { ...r, status: event.target.value as BattingRow["status"] } : r))}
                        className={`${cell} pr-6`}
                      >
                        <option value="OUT">Out</option>
                        <option value="NOT_OUT">Not out</option>
                        <option value="DNB">Did not bat</option>
                        <option value="ABSENT">Absent</option>
                      </select>
                    </td>
                    <td className="px-2 py-1.5"><Input className={cell} type="number" min={0} max={500} value={row.runs} onChange={(e) => onBattingChange(batting.map((r, i) => i === index ? { ...r, runs: e.target.value } : r))} /></td>
                    <td className="px-2 py-1.5"><Input className={cell} type="number" min={0} max={1000} value={row.ballsFaced} onChange={(e) => onBattingChange(batting.map((r, i) => i === index ? { ...r, ballsFaced: e.target.value } : r))} /></td>
                    <td className="px-2 py-1.5"><Input className={cell} type="number" min={0} max={200} value={row.fours} onChange={(e) => onBattingChange(batting.map((r, i) => i === index ? { ...r, fours: e.target.value } : r))} /></td>
                    <td className="px-2 py-1.5"><Input className={cell} type="number" min={0} max={100} value={row.sixes} onChange={(e) => onBattingChange(batting.map((r, i) => i === index ? { ...r, sixes: e.target.value } : r))} /></td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-muted-foreground">{strikeRate(runs, balls)}</td>
                    <td className="px-1 py-1.5">
                      {batting.length > 1 ? (
                        <Button type="button" variant="ghost" size="icon" aria-label="Remove batter" onClick={() => onBattingChange(batting.filter((_, i) => i !== index))}>
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        <Button type="button" variant="outline" size="sm" onClick={() => onBattingChange([...batting, emptyBattingRow()])}>
          <Plus className="mr-1 h-3.5 w-3.5" />Add batter
        </Button>
      </section>

      <section className="space-y-2">
        <div>
          <Label className="text-sm">Bowling</Label>
          <p className="text-xs text-muted-foreground">Enter overs as 10.3 — ten overs and three balls.</p>
        </div>

        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="px-2 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Bowler</th>
                <th className="w-20 px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Overs</th>
                <th className="w-16 px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Mdns</th>
                <th className="w-16 px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Runs</th>
                <th className="w-16 px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Wkts</th>
                <th className="w-20 px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Econ</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {bowling.map((row, index) => {
                const legal = oversToLegalBalls(row.overs)
                const runs = Number(row.runs || 0)
                return (
                  <tr key={index} className="border-t">
                    <td className="px-2 py-1.5">{playerSelect(row.personId, (id) => onBowlingChange(bowling.map((r, i) => i === index ? { ...r, personId: id } : r)))}</td>
                    <td className="px-2 py-1.5">
                      <Input className={`${cell} text-right`} value={row.overs} inputMode="decimal" onChange={(e) => onBowlingChange(bowling.map((r, i) => i === index ? { ...r, overs: e.target.value } : r))} placeholder="10.0" />
                    </td>
                    <td className="px-2 py-1.5"><Input className={`${cell} text-right`} type="number" min={0} max={50} value={row.maidens} onChange={(e) => onBowlingChange(bowling.map((r, i) => i === index ? { ...r, maidens: e.target.value } : r))} /></td>
                    <td className="px-2 py-1.5"><Input className={`${cell} text-right`} type="number" min={0} max={500} value={row.runs} onChange={(e) => onBowlingChange(bowling.map((r, i) => i === index ? { ...r, runs: e.target.value } : r))} /></td>
                    <td className="px-2 py-1.5"><Input className={`${cell} text-right`} type="number" min={0} max={10} value={row.wickets} onChange={(e) => onBowlingChange(bowling.map((r, i) => i === index ? { ...r, wickets: e.target.value } : r))} /></td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-muted-foreground">{legal === null ? "—" : economy(runs, legal)}</td>
                    <td className="px-1 py-1.5">
                      {bowling.length > 1 ? (
                        <Button type="button" variant="ghost" size="icon" aria-label="Remove bowler" onClick={() => onBowlingChange(bowling.filter((_, i) => i !== index))}>
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {bowling.some((row) => row.overs.trim() !== "" && oversToLegalBalls(row.overs) === null) ? (
          <p className="text-xs text-destructive">
            Overs must be written as overs and balls, for example 10.3. The second number cannot be more than 5.
          </p>
        ) : null}

        <Button type="button" variant="outline" size="sm" onClick={() => onBowlingChange([...bowling, emptyBowlingRow()])}>
          <Plus className="mr-1 h-3.5 w-3.5" />Add bowler
        </Button>
      </section>
    </div>
  )
}