"use client"

import * as React from "react"
import { Trophy, ArrowLeftRight, MessageSquareMore } from "lucide-react"
import { useSession } from "@/hooks/use-session"
import { MainLayout } from "@/components/layout/main-layout"
import { PageHeader } from "@/components/operations/page-header"
import { DataState, EmptyState, TableSkeleton } from "@/components/operations/data-state"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { formatDateTime } from "@/lib/utils"

interface PersonRef { id: string; fullName: string; playerProfile: { playingRoles: string[]; battingHand: string | null; bowlingStyle: string | null; homeDistrict: string | null } | null }
interface SquadMember { role: string; person: PersonRef }
interface Squad { id: string; seasonId: string; seasonCode: string; seasonName: string; category: string; seasonYear: number; revision: number; publishedAt: string; members: SquadMember[] }
interface ReviewQuestion { id: string; issue: string; status: string; raisedAt: string; person: { id: string; fullName: string }; alternative: { id: string; fullName: string } | null }

interface Stat { value: number | null; reason: string | null }
interface Performance {
  batting: { innings: number; runs: number; average: Stat; strikeRate: Stat; hundreds: number; fifties: number; highest: number }
  bowling: { balls: number; runs: number; wickets: number; average: Stat; economy: Stat; strikeRate: Stat }
  fielding: { catches: number; stumpings: number; runOuts: number }
}

const ROLE_LABEL: Record<string, string> = { SELECTED: "Selected", RESERVE: "Reserve", REPLACEMENT: "Replacement" }

/** A role-grouped balance: how many selected players cover each playing role. */
function roleBalance(members: SquadMember[]): Record<string, number> {
  const balance: Record<string, number> = {}
  for (const m of members) {
    if (m.role !== "SELECTED") continue
    for (const role of m.person.playerProfile?.playingRoles ?? []) {
      balance[role] = (balance[role] ?? 0) + 1
    }
  }
  return balance
}

function fmt(stat: Stat): string {
  return stat.value === null ? (stat.reason ? `— (${stat.reason})` : "—") : String(stat.value)
}

export default function SquadReviewPage() {
  const { session } = useSession()
  const [squad, setSquad] = React.useState<Squad | null>(null)
  const [performances, setPerformances] = React.useState<Record<string, Performance>>({})
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [profile, setProfile] = React.useState<SquadMember | null>(null)
  const [compare, setCompare] = React.useState<SquadMember[]>([])
  const [questions, setQuestions] = React.useState<ReviewQuestion[]>([])
  const [raiseOpen, setRaiseOpen] = React.useState(false)
  const [raiseForm, setRaiseForm] = React.useState({ personId: "", alternativePersonId: "", issue: "" })
  const [raiseError, setRaiseError] = React.useState("")
  const [raising, setRaising] = React.useState(false)
  const [nominations, setNominations] = React.useState<Array<{ id: string; personId: string; status: string; district: string; person: { fullName: string } }>>([])
  const [drillFor, setDrillFor] = React.useState<SquadMember | null>(null)
  const [drillScorecards, setDrillScorecards] = React.useState<Array<Record<string, unknown>>>([])
  const [drillLoading, setDrillLoading] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("selection:read"))
  const canWrite = Boolean(session?.permissions.includes("selection:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    fetch("/api/selection/squads", { cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error("Unable to load squad"); return r.json() })
      .then(async (d) => {
        const latest: Squad | null = d.squads?.[0] ?? null
        if (!active) return
        setSquad(latest)
        if (latest) {
          // Load every member's performance in parallel.
          const entries = await Promise.all(latest.members.map(async (m) => {
            const res = await fetch(`/api/players/${m.person.id}/performance`, { cache: "no-store" })
            return res.ok ? [m.person.id, (await res.json()).performance] as const : [m.person.id, null] as const
          }))
          if (active) {
            const map: Record<string, Performance> = {}
            for (const [id, perf] of entries) if (perf) map[id] = perf
            setPerformances(map)
          }
          // Load review questions for this squad revision.
          const qres = await fetch(`/api/selection/review-questions?squadId=${latest.id}`, { cache: "no-store" })
          if (active && qres.ok) setQuestions((await qres.json()).questions ?? [])
          // Load the eligible/considered pool for this squad's season, to show alternatives.
          const nres = await fetch(`/api/selection/nominations?seasonId=${latest.seasonId}`, { cache: "no-store" })
          if (active && nres.ok) setNominations((await nres.json()).nominations ?? [])
        }
        setError("")
      })
      .catch((e) => { if (active) setError(e.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [canRead])

  const balance = squad ? roleBalance(squad.members) : {}

  // Eligible-but-not-selected players: nominated for the season but absent from the published
  // squad. Distinct from the selected members, so the secretary can see who was considered.
  const selectedIds = new Set((squad?.members ?? []).map((m) => m.person.id))
  const eligibleAlternatives = nominations.filter((n) => !selectedIds.has(n.personId))

  async function openDrill(m: SquadMember) {
    setDrillFor(m)
    setDrillLoading(true)
    setDrillScorecards([])
    try {
      const res = await fetch(`/api/players/${m.person.id}/scorecards`, { cache: "no-store" })
      if (res.ok) setDrillScorecards((await res.json()).scorecards ?? [])
    } catch { setDrillScorecards([]) } finally { setDrillLoading(false) }
  }

  function toggleCompare(m: SquadMember) {
    setCompare((current) => current.some((c) => c.person.id === m.person.id)
      ? current.filter((c) => c.person.id !== m.person.id)
      : current.length >= 4 ? current : [...current, m])
  }

  async function raiseQuestion(e: React.FormEvent) {
    e.preventDefault()
    if (!squad) return
    setRaiseError("")
    if (!raiseForm.personId) { setRaiseError("Choose the player the question is about"); return }
    if (raiseForm.issue.trim().length < 5) { setRaiseError("Describe the issue (at least 5 characters)"); return }
    setRaising(true)
    try {
      const res = await fetch("/api/selection/review-questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ squadId: squad.id, personId: raiseForm.personId, alternativePersonId: raiseForm.alternativePersonId || undefined, issue: raiseForm.issue }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "Unable to raise question")
      setRaiseOpen(false)
      setRaiseForm({ personId: "", alternativePersonId: "", issue: "" })
      const qres = await fetch(`/api/selection/review-questions?squadId=${squad.id}`, { cache: "no-store" })
      if (qres.ok) setQuestions((await qres.json()).questions ?? [])
    } catch (err) { setRaiseError(err instanceof Error ? err.message : "Unable to raise question") } finally { setRaising(false) }
  }

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Squad review"
        title="Squad review"
        description="The secretary's decision screen: who is selected, who is standby, and the evidence behind each choice."
      />

      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => undefined} skeleton={<TableSkeleton rows={5} />}>
            {!squad ? (
              <EmptyState icon={<Trophy className="h-8 w-8" />} title="No published squad" description="Sign a selection to publish the first squad revision." />
            ) : (
              <div className="p-4">
                <div className="mb-4 flex flex-wrap items-center gap-3">
                  <Badge variant="purple">{squad.category}</Badge>
                  <span className="font-semibold">{squad.seasonName}</span>
                  <span className="text-muted-foreground">Revision {squad.revision}</span>
                  <span className="ml-auto text-sm text-muted-foreground">Published {formatDateTime(squad.publishedAt)}</span>
                </div>

                {/* Role balance */}
                {Object.keys(balance).length > 0 && (
                  <div className="mb-4 flex flex-wrap gap-2">
                    {Object.entries(balance).map(([role, count]) => (
                      <span key={role} className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium">
                        {role} <span className="tabular-nums text-muted-foreground">{count}</span>
                      </span>
                    ))}
                  </div>
                )}

                <div className="mb-3 flex items-center justify-between">
                  <p className="text-sm font-medium">Members</p>
                  {compare.length > 0 && (
                    <Button size="sm" variant="outline" onClick={() => setCompare([])}>
                      <ArrowLeftRight className="mr-1 h-3.5 w-3.5" /> Clear comparison ({compare.length})
                    </Button>
                  )}
                </div>

                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Player</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Innings</TableHead>
                      <TableHead>Runs</TableHead>
                      <TableHead>Average</TableHead>
                      <TableHead>Strike rate</TableHead>
                      <TableHead>Wickets</TableHead>
                      <TableHead className="text-right">Review</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {squad.members.map((m) => {
                      const perf = performances[m.person.id]
                      return (
                        <TableRow key={m.person.id}>
                          <TableCell className="font-medium">{m.person.fullName}</TableCell>
                          <TableCell><Badge variant={m.role === "SELECTED" ? "success" : m.role === "RESERVE" ? "info" : "purple"}>{ROLE_LABEL[m.role] ?? m.role}</Badge></TableCell>
                          <TableCell className="text-muted-foreground">{perf ? perf.batting.innings : "…"}</TableCell>
                          <TableCell className="text-muted-foreground">{perf ? perf.batting.runs : "…"}</TableCell>
                          <TableCell className="text-muted-foreground">{perf ? fmt(perf.batting.average) : "…"}</TableCell>
                          <TableCell className="text-muted-foreground">{perf ? fmt(perf.batting.strikeRate) : "…"}</TableCell>
                          <TableCell className="text-muted-foreground">{perf ? perf.bowling.wickets : "…"}</TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-2">
                              <Button size="sm" variant="outline" onClick={() => setProfile(m)}>Profile</Button>
                              <Button size="sm" variant="ghost" onClick={() => openDrill(m)}>Evidence</Button>
                              <Button size="sm" variant="ghost" onClick={() => toggleCompare(m)} disabled={compare.length >= 4 && !compare.some((c) => c.person.id === m.person.id)}>
                                {compare.some((c) => c.person.id === m.person.id) ? "Remove" : "Compare"}
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </DataState>
        </CardContent>
      </Card>

      {/* Review questions */}
      {squad && (
        <Card className="mt-6">
          <CardContent className="p-0">
            <div className="flex items-center justify-between p-4">
              <div>
                <h2 className="font-semibold">Review questions</h2>
                <p className="text-sm text-muted-foreground">Version-linked queries a reviewer raised, routed to the chair.</p>
              </div>
              {canWrite && <Button size="sm" onClick={() => setRaiseOpen(true)}><MessageSquareMore className="mr-2 h-4 w-4" /> Raise question</Button>}
            </div>
            {questions.length === 0 ? (
              <p className="px-4 pb-4 text-sm text-muted-foreground">No questions raised for this revision.</p>
            ) : (
              <ul className="divide-y">
                {questions.map((q) => (
                  <li key={q.id} className="flex items-start justify-between gap-4 p-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{q.person.fullName}</p>
                      <p className="text-sm text-muted-foreground">{q.issue}</p>
                      {q.alternative && <p className="text-xs text-muted-foreground">Alternative: {q.alternative.fullName}</p>}
                    </div>
                    <Badge variant={q.status === "OPEN" ? "warning" : q.status === "ANSWERED" ? "info" : "secondary"}>{q.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {/* Eligible but not selected — the alternatives the committee considered */}
      {squad && eligibleAlternatives.length > 0 && (
        <Card className="mt-6">
          <CardContent className="p-0">
            <div className="p-4">
              <h2 className="font-semibold">Eligible, not in this squad</h2>
              <p className="text-sm text-muted-foreground">Players nominated for this season but not in the published squad.</p>
            </div>
            <ul className="divide-y">
              {eligibleAlternatives.slice(0, 20).map((n) => (
                <li key={n.id} className="flex items-center justify-between gap-4 p-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{n.person?.fullName ?? n.personId.slice(0, 12)}</p>
                    <p className="truncate text-xs text-muted-foreground">District: {n.district}</p>
                  </div>
                  <Badge variant={n.status === "ELIGIBLE" ? "success" : n.status === "INELIGIBLE" ? "destructive" : "secondary"}>{n.status}</Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Raise question */}
      <Dialog open={raiseOpen} onOpenChange={setRaiseOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Raise a review question</DialogTitle>
            <DialogDescription>Identify the player, the issue and, optionally, the alternative to consider.</DialogDescription>
          </DialogHeader>
          <form onSubmit={raiseQuestion} className="space-y-4">
            <div className="space-y-2">
              <Label>Player</Label>
              <select value={raiseForm.personId} onChange={(e) => setRaiseForm({ ...raiseForm, personId: e.target.value })} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                <option value="">Select a player…</option>
                {squad?.members.map((m) => <option key={m.person.id} value={m.person.id}>{m.person.fullName}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label>Alternative (optional)</Label>
              <select value={raiseForm.alternativePersonId} onChange={(e) => setRaiseForm({ ...raiseForm, alternativePersonId: e.target.value })} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                <option value="">None</option>
                {squad?.members.filter((m) => m.person.id !== raiseForm.personId).map((m) => <option key={m.person.id} value={m.person.id}>{m.person.fullName}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label>Issue</Label>
              <Textarea value={raiseForm.issue} onChange={(e) => setRaiseForm({ ...raiseForm, issue: e.target.value })} placeholder="Why was this player preferred over a higher-scoring alternative?" rows={3} />
            </div>
            {raiseError && <p className="text-sm text-destructive">{raiseError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setRaiseOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={raising}>{raising ? "Raising…" : "Raise question"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Profile drawer */}
      <Dialog open={profile !== null} onOpenChange={(v) => !v && setProfile(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{profile?.person.fullName}</DialogTitle>
            <DialogDescription>{profile?.person.playerProfile?.playingRoles.join(", ") || "No role listed"} · {profile?.person.playerProfile?.homeDistrict ?? "—"}</DialogDescription>
          </DialogHeader>
          {profile && performances[profile.person.id] && (
            <PerformanceDetail perf={performances[profile.person.id]} />
          )}
        </DialogContent>
      </Dialog>

      {/* Side-by-side comparison */}
      <Dialog open={compare.length >= 2} onOpenChange={(v) => !v && setCompare([])}>
        <DialogContent className="max-w-5xl">
          <DialogHeader>
            <DialogTitle>Compare players</DialogTitle>
            <DialogDescription>Side by side, defaulting to the same competition standard and observation window.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {compare.map((m) => (
              <Card key={m.person.id} className="shadow-none">
                <CardContent className="p-4">
                  <p className="font-medium">{m.person.fullName}</p>
                  <p className="text-xs text-muted-foreground">{m.person.playerProfile?.playingRoles.join(", ") || "—"}</p>
                  {performances[m.person.id] ? (
                    <dl className="mt-3 space-y-1 text-sm">
                      <CompareRow label="Innings" value={String(performances[m.person.id].batting.innings)} />
                      <CompareRow label="Runs" value={String(performances[m.person.id].batting.runs)} />
                      <CompareRow label="Average" value={fmt(performances[m.person.id].batting.average)} />
                      <CompareRow label="Strike rate" value={fmt(performances[m.person.id].batting.strikeRate)} />
                      <CompareRow label="Wickets" value={String(performances[m.person.id].bowling.wickets)} />
                      <CompareRow label="Economy" value={fmt(performances[m.person.id].bowling.economy)} />
                      <CompareRow label="Catches" value={String(performances[m.person.id].fielding.catches)} />
                    </dl>
                  ) : <p className="mt-3 text-sm text-muted-foreground">No signed-off evidence.</p>}
                </CardContent>
              </Card>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Scorecard evidence drill-down */}
      <Dialog open={drillFor !== null} onOpenChange={(v) => !v && setDrillFor(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Match evidence — {drillFor?.person.fullName}</DialogTitle>
            <DialogDescription>The signed-off scorecards behind this player&apos;s figures.</DialogDescription>
          </DialogHeader>
          {drillLoading ? (
            <p className="text-sm text-muted-foreground">Loading evidence…</p>
          ) : drillScorecards.length === 0 ? (
            <p className="text-sm text-muted-foreground">No signed-off match evidence for this player.</p>
          ) : (
            <ul className="divide-y">
              {drillScorecards.map((sc) => {
                const s = sc as { id: string; format: string; opposition: string | null; venue: string | null; playedOn: string; battingLines: Array<{ runs: number; ballsFaced: number; battingStatus: string; fours: number; sixes: number }>; bowlingLines: Array<{ legalBalls: number; runsConceded: number; wickets: number }> }
                return (
                  <li key={s.id} className="p-3">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium">{s.opposition ?? "Match"} · {s.format}</p>
                      <span className="text-xs text-muted-foreground">{formatDateTime(s.playedOn)}</span>
                    </div>
                    {s.battingLines.map((b, i) => (
                      <p key={i} className="text-xs text-muted-foreground">Batting: {b.runs} ({b.ballsFaced}) {b.battingStatus === "NOT_OUT" ? "not out" : ""} · {b.fours}×4 · {b.sixes}×6</p>
                    ))}
                    {s.bowlingLines.map((b, i) => (
                      <p key={i} className="text-xs text-muted-foreground">Bowling: {b.wickets}/{b.runsConceded} in {b.legalBalls} balls</p>
                    ))}
                  </li>
                )
              })}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}

function CompareRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  )
}

function PerformanceDetail({ perf }: { perf: Performance }) {
  return (
    <div className="grid gap-4 text-sm sm:grid-cols-3">
      <section>
        <h3 className="mb-2 font-semibold">Batting</h3>
        <dl className="space-y-1">
          <CompareRow label="Innings" value={String(perf.batting.innings)} />
          <CompareRow label="Runs" value={String(perf.batting.runs)} />
          <CompareRow label="Average" value={fmt(perf.batting.average)} />
          <CompareRow label="Strike rate" value={fmt(perf.batting.strikeRate)} />
          <CompareRow label="Hundreds" value={String(perf.batting.hundreds)} />
          <CompareRow label="Fifties" value={String(perf.batting.fifties)} />
          <CompareRow label="Highest" value={String(perf.batting.highest)} />
        </dl>
      </section>
      <section>
        <h3 className="mb-2 font-semibold">Bowling</h3>
        <dl className="space-y-1">
          <CompareRow label="Wickets" value={String(perf.bowling.wickets)} />
          <CompareRow label="Average" value={fmt(perf.bowling.average)} />
          <CompareRow label="Economy" value={fmt(perf.bowling.economy)} />
          <CompareRow label="Strike rate" value={fmt(perf.bowling.strikeRate)} />
        </dl>
      </section>
      <section>
        <h3 className="mb-2 font-semibold">Fielding</h3>
        <dl className="space-y-1">
          <CompareRow label="Catches" value={String(perf.fielding.catches)} />
          <CompareRow label="Stumpings" value={String(perf.fielding.stumpings)} />
          <CompareRow label="Run outs" value={String(perf.fielding.runOuts)} />
        </dl>
      </section>
    </div>
  )
}
