"use client"

import * as React from "react"
import { explainRefusal, loadSource, summariseFailures } from "@/lib/load-sources"
import { Plus, CalendarDays } from "lucide-react"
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
import { formatDate } from "@/lib/utils"

interface Competition { id: string; code: string; name: string }
interface Season { id: string; code: string; name: string }
interface TeamRef { id: string; code: string; name: string }
interface EditionRef {
  id: string
  label: string
  competition: Competition
  season: Season
  entries: Array<{ id: string; status: string; team: TeamRef }>
}
interface Fixture {
  id: string
  round: string | null
  scheduledOn: string | null
  status: string
  edition: EditionRef
  homeTeam: TeamRef | null
  awayTeam: TeamRef | null
}

const STATUS_LABEL: Record<string, string> = { SCHEDULED: "Scheduled", COMPLETED: "Completed", POSTPONED: "Postponed", CANCELLED: "Cancelled" }

const formSchema = z.object({
  editionId: z.string().min(1),
  homeTeamId: z.string().optional(),
  awayTeamId: z.string().optional(),
  round: z.string().trim().max(40).optional(),
  scheduledOn: z.string().trim().optional(),
})

export default function FixturesPage() {
  const { session } = useSession()
  const [fixtures, setFixtures] = React.useState<Fixture[]>([])
  const [editions, setEditions] = React.useState<EditionRef[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState({ editionId: "", homeTeamId: "", awayTeamId: "", round: "", scheduledOn: "" })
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
      loadSource<Record<string, unknown>>("/api/fixtures"),
      loadSource<Record<string, unknown>>("/api/editions"),
    ])

    if (!active) return

    const problems: string[] = []
    if (src0.ok) setFixtures((src0.data as Record<string, unknown>)["fixtures"] as Parameters<typeof setFixtures>[0])
    else problems.push(explainRefusal("fixtures", src0.status))
    if (src1.ok) setEditions((src1.data as Record<string, unknown>)["editions"] as Parameters<typeof setEditions>[0])
    else problems.push(explainRefusal("editions", src1.status))

    setError(summariseFailures(problems))
    setLoading(false)
    })()

    return () => { active = false }
  }, [canRead, reloadKey])

  const selectedEdition = editions.find((ed) => ed.id === form.editionId)
  const enteredTeams = selectedEdition?.entries.filter((en) => en.status !== "WITHDRAWN").map((en) => en.team) ?? []

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setFormError("")
    const parsed = formSchema.safeParse(form)
    if (!parsed.success) { setFormError(parsed.error.issues[0]?.message ?? "Invalid input"); return }
    setSaving(true)
    try {
      const body = {
        editionId: parsed.data.editionId,
        homeTeamId: parsed.data.homeTeamId || undefined,
        awayTeamId: parsed.data.awayTeamId || undefined,
        round: parsed.data.round || undefined,
        scheduledOn: parsed.data.scheduledOn || undefined,
      }
      const res = await fetch("/api/fixtures", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to schedule fixture")
      setOpen(false)
      setForm({ editionId: "", homeTeamId: "", awayTeamId: "", round: "", scheduledOn: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to schedule fixture") } finally { setSaving(false) }
  }

  const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Competitions"
        title="Fixtures"
        description="Pair entered teams on a date and round. A fixture may link to a match for ticketing."
        actions={canWrite && <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Schedule fixture</Button>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {fixtures.length === 0 ? (
              <EmptyState icon={<CalendarDays className="h-8 w-8" />} title="No fixtures yet" description={canWrite ? "Schedule a fixture to pair two entered teams." : "No fixtures have been scheduled."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Edition</TableHead>
                    <TableHead>Round</TableHead>
                    <TableHead>Home</TableHead>
                    <TableHead>Away</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {fixtures.map((f) => (
                    <TableRow key={f.id}>
                      <TableCell><span className="font-medium">{f.edition.competition.name}</span> <span className="text-muted-foreground">· {f.edition.label}</span></TableCell>
                      <TableCell className="text-muted-foreground">{f.round ?? "—"}</TableCell>
                      <TableCell className="font-medium">{f.homeTeam?.name ?? "TBD"}</TableCell>
                      <TableCell className="font-medium">{f.awayTeam?.name ?? "TBD"}</TableCell>
                      <TableCell className="text-muted-foreground">{f.scheduledOn ? formatDate(f.scheduledOn) : "—"}</TableCell>
                      <TableCell><Badge variant={f.status === "SCHEDULED" ? "info" : f.status === "COMPLETED" ? "success" : "secondary"}>{STATUS_LABEL[f.status] ?? f.status}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </DataState>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Schedule fixture</DialogTitle>
            <DialogDescription>Pair two teams that have entered the edition, on a round and date.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="editionId">Edition</Label>
              <select id="editionId" value={form.editionId} onChange={(e) => setForm({ ...form, editionId: e.target.value, homeTeamId: "", awayTeamId: "" })} className={selectClass}>
                <option value="">Select an edition…</option>
                {editions.map((ed) => <option key={ed.id} value={ed.id}>{ed.competition.name} · {ed.label} ({ed.season.code})</option>)}
              </select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="homeTeamId">Home team</Label>
                <select id="homeTeamId" value={form.homeTeamId} onChange={(e) => setForm({ ...form, homeTeamId: e.target.value })} className={selectClass} disabled={!selectedEdition}>
                  <option value="">{selectedEdition ? "Select home team…" : "Select an edition first"}</option>
                  {enteredTeams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="awayTeamId">Away team</Label>
                <select id="awayTeamId" value={form.awayTeamId} onChange={(e) => setForm({ ...form, awayTeamId: e.target.value })} className={selectClass} disabled={!selectedEdition}>
                  <option value="">{selectedEdition ? "Select away team…" : "Select an edition first"}</option>
                  {enteredTeams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="round">Round</Label>
                <Input id="round" value={form.round} onChange={(e) => setForm({ ...form, round: e.target.value })} placeholder="Group A · Round 1" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="scheduledOn">Date</Label>
                <Input id="scheduledOn" type="date" value={form.scheduledOn} onChange={(e) => setForm({ ...form, scheduledOn: e.target.value })} />
              </div>
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Scheduling…" : "Schedule fixture"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
