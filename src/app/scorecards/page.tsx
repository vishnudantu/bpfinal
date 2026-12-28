"use client"

import * as React from "react"
import { explainRefusal, loadSource, summariseFailures } from "@/lib/load-sources"
import { Plus, ClipboardList } from "lucide-react"
import { z } from "zod"
import { useSession } from "@/hooks/use-session"
import { MainLayout } from "@/components/layout/main-layout"
import { PageHeader } from "@/components/operations/page-header"
import { DataState, EmptyState, TableSkeleton } from "@/components/operations/data-state"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ScorecardRows, emptyBattingRow, emptyBowlingRow, oversToLegalBalls, type BattingRow, type BowlingRow } from "@/components/scorecards/scorecard-rows"
import { formatDate } from "@/lib/utils"

interface FixtureRef { id: string; round: string | null; edition: { label: string; competition: { name: string } } }
interface TeamRef { id: string; code: string; name: string }
interface Scorecard {
  id: string
  format: string
  opposition: string | null
  venue: string | null
  playedOn: string
  status: string
  source: string
  fixture: FixtureRef | null
  team: TeamRef | null
  _count: { battingLines: number; bowlingLines: number; fieldingLines: number }
}

const FORMAT_LABEL: Record<string, string> = { RED_BALL: "Red ball", ONE_DAY: "One-day", T20: "T20" }
const STATUS_LABEL: Record<string, { label: string; variant: "success" | "info" | "warning" }> = {
  DRAFT: { label: "Draft", variant: "warning" },
  SUBMITTED: { label: "Submitted", variant: "info" },
  SIGNED_OFF: { label: "Signed off", variant: "success" },
}

// A batting line in CSV form: "personId,runs,balls,status,fours,sixes".
// The person id is selected from the people list; here a simple text entry is kept for the
// prototype, with the server validating person ids.
const formSchema = z.object({
  format: z.enum(["RED_BALL", "ONE_DAY", "T20"]),
  opposition: z.string().trim().max(120).optional(),
  venue: z.string().trim().max(120).optional(),
  playedOn: z.string().trim().min(1),
  source: z.enum(["SCORER", "CSV", "CONNECTOR"]),
  externalId: z.string().trim().max(120).optional(),


})

export default function ScorecardsPage() {
  const { session } = useSession()
  const [scorecards, setScorecards] = React.useState<Scorecard[]>([])
  const [people, setPeople] = React.useState<Array<{ id: string; fullName: string }>>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  // Structured scorecard rows. The submission converts them to the API's shape; the scorer never
  // sees an identifier, a legal-ball count or an enum.
  const [battingRows, setBattingRows] = React.useState<BattingRow[]>([emptyBattingRow()])
  const [bowlingRows, setBowlingRows] = React.useState<BowlingRow[]>([emptyBowlingRow()])

  const [form, setForm] = React.useState({ format: "ONE_DAY" as const, opposition: "", venue: "", playedOn: "", source: "SCORER" as const, externalId: "" })
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("selection:read"))
  const canWrite = Boolean(session?.permissions.includes("selection:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)

    void (async () => {
    const [src0, src1] = await Promise.all([
      loadSource<Record<string, unknown>>("/api/scorecards"),
      loadSource<Record<string, unknown>>("/api/selection/people"),
    ])

    if (!active) return

    const problems: string[] = []
    if (src0.ok) setScorecards((src0.data as Record<string, unknown>)["scorecards"] as Parameters<typeof setScorecards>[0])
    else problems.push(explainRefusal("scorecards", src0.status))
    if (src1.ok) setPeople((src1.data as Record<string, unknown>)["people"] as Parameters<typeof setPeople>[0])
    else problems.push(explainRefusal("people", src1.status))

    setError(summariseFailures(problems))
    setLoading(false)
    })()

    return () => { active = false }
  }, [canRead, reloadKey])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setFormError("")
    const parsed = formSchema.safeParse(form)
    if (!parsed.success) { setFormError(parsed.error.issues[0]?.message ?? "Invalid input"); return }
    // Convert before submitting, and refuse a row that cannot be converted. Sending a scorecard
    // with a silently dropped bowler is worse than refusing the save.
    const battingPayload = battingRows
      .filter((row) => row.personId && row.runs.trim() !== "")
      .map((row) => ({
        personId: row.personId,
        runs: Number(row.runs),
        ballsFaced: Number(row.ballsFaced || 0),
        fours: Number(row.fours || 0),
        sixes: Number(row.sixes || 0),
        battingStatus: row.status,
      }))

    const bowlingPayload = []
    for (const row of bowlingRows) {
      if (!row.personId || row.overs.trim() === "") continue
      const legalBalls = oversToLegalBalls(row.overs)
      if (legalBalls === null) {
        setFormError(`Overs for one bowler must be written as overs and balls, for example 10.3. The second number cannot be more than 5.`)
        setSaving(false)
        return
      }
      bowlingPayload.push({
        personId: row.personId,
        legalBalls,
        runsConceded: Number(row.runs || 0),
        wickets: Number(row.wickets || 0),
        maidens: Number(row.maidens || 0),
      })
    }

    setSaving(true)
    try {
      const body = {
        format: parsed.data.format,
        opposition: parsed.data.opposition || undefined,
        venue: parsed.data.venue || undefined,
        playedOn: parsed.data.playedOn,
        source: parsed.data.source,
        externalId: parsed.data.externalId || undefined,
        batting: battingPayload,
        bowling: bowlingPayload,
      }
      const res = await fetch("/api/scorecards", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to create scorecard")
      setOpen(false)
      setForm({ format: "ONE_DAY", opposition: "", venue: "", playedOn: "", source: "SCORER", externalId: "" })
      setBattingRows([emptyBattingRow()])
      setBowlingRows([emptyBowlingRow()])
      setReloadKey((k) => k + 1)
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to create scorecard") } finally { setSaving(false) }
  }

  const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Performance"
        title="Scorecards"
        description="Signed match scorecards are the source of every performance figure the selection screen compares."
        actions={canWrite && <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Record scorecard</Button>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {scorecards.length === 0 ? (
              <EmptyState icon={<ClipboardList className="h-8 w-8" />} title="No scorecards yet" description={canWrite ? "Record the first scorecard to begin building player evidence." : "No scorecards have been recorded."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Format</TableHead>
                    <TableHead>Opposition</TableHead>
                    <TableHead>Lines</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {scorecards.map((s) => {
                    const st = STATUS_LABEL[s.status] ?? { label: s.status, variant: "info" as const }
                    const totalLines = s._count.battingLines + s._count.bowlingLines + s._count.fieldingLines
                    return (
                      <TableRow key={s.id}>
                        <TableCell className="text-muted-foreground">{formatDate(s.playedOn)}</TableCell>
                        <TableCell><Badge variant="purple">{FORMAT_LABEL[s.format] ?? s.format}</Badge></TableCell>
                        <TableCell className="font-medium">{s.opposition ?? (s.fixture ? `${s.fixture.edition.competition.name} · ${s.fixture.edition.label}` : "—")}</TableCell>
                        <TableCell className="text-muted-foreground">{totalLines} lines</TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">{s.source}</TableCell>
                        <TableCell><Badge variant={st.variant}>{st.label}</Badge></TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
          </DataState>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Record scorecard</DialogTitle>
            <DialogDescription>Enter the match figures. Lines are comma-separated per row; the player id is the person record id shown on the People page.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="format">Format</Label>
                <select id="format" value={form.format} onChange={(e) => setForm({ ...form, format: e.target.value as typeof form.format })} className={selectClass}>
                  <option value="RED_BALL">Red ball</option>
                  <option value="ONE_DAY">One-day</option>
                  <option value="T20">T20</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="playedOn">Date</Label>
                <Input id="playedOn" type="date" value={form.playedOn} onChange={(e) => setForm({ ...form, playedOn: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="opposition">Opposition</Label>
                <Input id="opposition" value={form.opposition} onChange={(e) => setForm({ ...form, opposition: e.target.value })} placeholder="Andhra U19 XI" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="venue">Venue</Label>
                <Input id="venue" value={form.venue} onChange={(e) => setForm({ ...form, venue: e.target.value })} placeholder="ACA–VDCA Stadium" />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="source">Source</Label>
                <select id="source" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value as typeof form.source })} className={selectClass}>
                  <option value="SCORER">Scorer entry</option>
                  <option value="CSV">CSV import</option>
                  <option value="CONNECTOR">Approved connector</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="externalId">External identifier</Label>
                <Input id="externalId" value={form.externalId} onChange={(e) => setForm({ ...form, externalId: e.target.value })} placeholder="cric-1234 (rejects duplicates)" />
              </div>
            </div>
            <ScorecardRows
              people={people}
              batting={battingRows}
              onBattingChange={setBattingRows}
              bowling={bowlingRows}
              onBowlingChange={setBowlingRows}
            />
            {people.length > 0 && (
              <details className="rounded-md border p-2 text-xs text-muted-foreground">
                <summary className="cursor-pointer font-medium">Available player ids</summary>
                <ul className="mt-2 space-y-1">
                  {people.slice(0, 20).map((p) => <li key={p.id}><span className="font-mono">{p.id.slice(0, 12)}</span> · {p.fullName}</li>)}
                </ul>
              </details>
            )}
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Recording…" : "Record scorecard"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
