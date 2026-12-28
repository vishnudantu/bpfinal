"use client"

import * as React from "react"
import { explainRefusal, loadSource, summariseFailures } from "@/lib/load-sources"
import { Plus, CalendarRange } from "lucide-react"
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

interface Competition { id: string; code: string; name: string }
interface Season { id: string; code: string; name: string; seasonYear: number }
interface TeamRef { id: string; code: string; name: string }
interface EntryRef { id: string; status: string; team: TeamRef }
interface Edition {
  id: string
  label: string
  startsOn: string | null
  endsOn: string | null
  playingConditionsVersion: string | null
  competition: Competition
  season: Season
  entries: EntryRef[]
  _count: { fixtures: number }
}

const formSchema = z.object({
  competitionId: z.string().min(1),
  seasonId: z.string().min(1),
  label: z.string().trim().min(2).max(40),
  playingConditionsVersion: z.string().trim().max(40).optional(),
})

export default function EditionsPage() {
  const { session } = useSession()
  const [editions, setEditions] = React.useState<Edition[]>([])
  const [competitions, setCompetitions] = React.useState<Competition[]>([])
  const [seasons, setSeasons] = React.useState<Season[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState({ competitionId: "", seasonId: "", label: "", playingConditionsVersion: "" })
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("selection:read"))
  const canWrite = Boolean(session?.permissions.includes("selection:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)

    void (async () => {
    const [src0, src1, src2] = await Promise.all([
      loadSource<Record<string, unknown>>("/api/editions"),
      loadSource<Record<string, unknown>>("/api/competitions"),
      loadSource<Record<string, unknown>>("/api/selection/seasons"),
    ])

    if (!active) return

    const problems: string[] = []
    if (src0.ok) setEditions((src0.data as Record<string, unknown>)["editions"] as Parameters<typeof setEditions>[0])
    else problems.push(explainRefusal("editions", src0.status))
    if (src1.ok) setCompetitions((src1.data as Record<string, unknown>)["competitions"] as Parameters<typeof setCompetitions>[0])
    else problems.push(explainRefusal("competitions", src1.status))
    if (src2.ok) setSeasons((src2.data as Record<string, unknown>)["seasons"] as Parameters<typeof setSeasons>[0])
    else problems.push(explainRefusal("seasons", src2.status))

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
    setSaving(true)
    try {
      const res = await fetch("/api/editions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...parsed.data, playingConditionsVersion: parsed.data.playingConditionsVersion || undefined }) })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "Unable to create edition")
      setOpen(false)
      setForm({ competitionId: "", seasonId: "", label: "", playingConditionsVersion: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to create edition") } finally { setSaving(false) }
  }

  const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Competitions"
        title="Editions"
        description="One edition of a competition per season, with its playing conditions and entered teams."
        actions={canWrite && <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Add edition</Button>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {editions.length === 0 ? (
              <EmptyState icon={<CalendarRange className="h-8 w-8" />} title="No editions yet" description={canWrite ? "Create an edition to bind a competition to a season." : "No editions have been created."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Label</TableHead>
                    <TableHead>Competition</TableHead>
                    <TableHead>Season</TableHead>
                    <TableHead>Teams</TableHead>
                    <TableHead className="text-right">Fixtures</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {editions.map((ed) => (
                    <TableRow key={ed.id}>
                      <TableCell className="font-mono text-sm font-semibold">{ed.label}</TableCell>
                      <TableCell className="font-medium">{ed.competition.name}</TableCell>
                      <TableCell><Badge variant="purple">{ed.season.code}</Badge> <span className="text-muted-foreground">{ed.season.seasonYear}</span></TableCell>
                      <TableCell className="text-muted-foreground">{ed.entries.length ? ed.entries.map((en) => en.team.code).join(", ") : "None"}</TableCell>
                      <TableCell className="text-right text-muted-foreground">{ed._count.fixtures}</TableCell>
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
            <DialogTitle>Add edition</DialogTitle>
            <DialogDescription>Bind a competition to a season. One edition per competition per season label.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="competitionId">Competition</Label>
              <select id="competitionId" value={form.competitionId} onChange={(e) => setForm({ ...form, competitionId: e.target.value })} className={selectClass}>
                <option value="">Select a competition…</option>
                {competitions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="seasonId">Season</Label>
              <select id="seasonId" value={form.seasonId} onChange={(e) => setForm({ ...form, seasonId: e.target.value })} className={selectClass}>
                <option value="">Select a season…</option>
                {seasons.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name} ({s.seasonYear})</option>)}
              </select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="label">Edition label</Label>
                <Input id="label" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="2026-27" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="playingConditionsVersion">Playing conditions</Label>
                <Input id="playingConditionsVersion" value={form.playingConditionsVersion} onChange={(e) => setForm({ ...form, playingConditionsVersion: e.target.value })} placeholder="PC 2.1" />
              </div>
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Creating…" : "Create edition"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
