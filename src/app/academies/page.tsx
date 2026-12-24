"use client"

import * as React from "react"
import { Plus, GraduationCap, Users, CalendarDays } from "lucide-react"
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

interface PersonRef { id: string; fullName: string }
interface SeasonRef { id: string; name: string; seasonYear: number }
interface UnitRef { id: string; name: string; kind: string }
interface OfficialRef { id: string; person: PersonRef }
interface Cohort {
  id: string
  code: string
  name: string
  season: SeasonRef
  orgUnit: { id: string; name: string } | null
  headCoach: { id: string; person: PersonRef } | null
  members: Array<{ id: string }>
  netSessions: Array<{ id: string; scheduledOn: string }>
}

const MEMBER_LABEL: Record<string, { label: string; variant: "success" | "warning" | "info" | "secondary" }> = {
  ACTIVE: { label: "Active", variant: "success" },
  PROGRESSED: { label: "Progressed", variant: "info" },
  RELEASED: { label: "Released", variant: "secondary" },
}

const cohortFormSchema = z.object({
  code: z.string().trim().min(2).max(20).regex(/^[A-Z0-9_-]+$/, "Uppercase letters, digits, underscores and hyphens"),
  name: z.string().trim().min(2).max(120),
  seasonId: z.string().min(1),
  orgUnitId: z.string().optional(),
  headCoachId: z.string().optional(),
})

export default function AcademiesPage() {
  const { session } = useSession()
  const [cohorts, setCohorts] = React.useState<Cohort[]>([])
  const [seasons, setSeasons] = React.useState<SeasonRef[]>([])
  const [units, setUnits] = React.useState<UnitRef[]>([])
  const [officials, setOfficials] = React.useState<OfficialRef[]>([])
  const [people, setPeople] = React.useState<PersonRef[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState({ code: "", name: "", seasonId: "", orgUnitId: "", headCoachId: "" })
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [memberOpen, setMemberOpen] = React.useState(false)
  const [memberForm, setMemberForm] = React.useState({ cohortId: "", personId: "" })
  const [memberError, setMemberError] = React.useState("")
  const [memberSaving, setMemberSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("person:read"))
  const canWrite = Boolean(session?.permissions.includes("person:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    const safe = async (url: string) => {
      try { const r = await fetch(url, { cache: "no-store" }); return r.ok ? await r.json() : null } catch { return null }
    }
    Promise.all([safe("/api/academies/cohorts"), safe("/api/selection/seasons"), safe("/api/org-units"), safe("/api/officials"), safe("/api/selection/people")])
      .then(([c, s, u, o, p]) => {
        if (!active) return
        setCohorts(c?.cohorts ?? [])
        setSeasons(s?.seasons ?? [])
        setUnits((u?.units ?? []).filter((x: UnitRef) => x.kind === "ACADEMY"))
        setOfficials((o?.officials ?? []).filter((x: OfficialRef) => x.person))
        setPeople(p?.people ?? [])
        setError(c === null ? "Unable to load cohorts" : "")
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [canRead, reloadKey])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setFormError("")
    const parsed = cohortFormSchema.safeParse(form)
    if (!parsed.success) { setFormError(parsed.error.issues[0]?.message ?? "Invalid input"); return }
    setSaving(true)
    try {
      const res = await fetch("/api/academies/cohorts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...parsed.data, orgUnitId: parsed.data.orgUnitId || undefined, headCoachId: parsed.data.headCoachId || undefined }),
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to create cohort")
      setOpen(false)
      setForm({ code: "", name: "", seasonId: "", orgUnitId: "", headCoachId: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to create cohort") } finally { setSaving(false) }
  }

  async function submitMember(e: React.FormEvent) {
    e.preventDefault()
    setMemberError("")
    if (!memberForm.cohortId) { setMemberError("Choose a cohort"); return }
    if (!memberForm.personId) { setMemberError("Choose a player"); return }
    setMemberSaving(true)
    try {
      const res = await fetch("/api/academies/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(memberForm),
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to add member")
      setMemberOpen(false)
      setMemberForm({ cohortId: "", personId: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setMemberError(err instanceof Error ? err.message : "Unable to add member") } finally { setMemberSaving(false) }
  }

  const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Development"
        title="Academies & development"
        description="Cohorts, net sessions, skills baselines and per-player development plans, reviewed over the season."
        actions={canWrite && <>
          <Button variant="outline" onClick={() => setMemberOpen(true)}><Users className="mr-2 h-4 w-4" aria-hidden="true" /> Add member</Button>
          <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Create cohort</Button>
        </>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {cohorts.length === 0 ? (
              <EmptyState icon={<GraduationCap className="h-8 w-8" />} title="No cohorts yet" description={canWrite ? "Create a cohort to begin." : "No academy cohorts have been created."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Cohort</TableHead>
                    <TableHead>Season</TableHead>
                    <TableHead>Academy</TableHead>
                    <TableHead>Head coach</TableHead>
                    <TableHead className="text-right">Members</TableHead>
                    <TableHead className="text-right">Net sessions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {cohorts.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell>
                        <div className="font-medium">{c.name}</div>
                        <div className="text-xs text-muted-foreground">{c.code}</div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{c.season.name} · {c.season.seasonYear}</TableCell>
                      <TableCell className="text-muted-foreground">{c.orgUnit?.name ?? "—"}</TableCell>
                      <TableCell className="text-muted-foreground">{c.headCoach?.person.fullName ?? "—"}</TableCell>
                      <TableCell className="text-right"><Badge variant="purple">{c.members.length}</Badge></TableCell>
                      <TableCell className="text-right text-muted-foreground">
                        <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />{c.netSessions.length}</span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </DataState>
        </CardContent>
      </Card>

      {/* Create cohort */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create cohort</DialogTitle>
            <DialogDescription>An academy cohort in a season, with an optional academy unit and head coach.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Code</Label>
                <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="U19-ACADEMY-2026" />
              </div>
              <div className="space-y-2">
                <Label>Name</Label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="U19 Academy Cohort 2026" />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Season</Label>
              <select value={form.seasonId} onChange={(e) => setForm({ ...form, seasonId: e.target.value })} className={selectClass}>
                <option value="">Select a season…</option>
                {seasons.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.seasonYear}</option>)}
              </select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Academy unit (optional)</Label>
                <select value={form.orgUnitId} onChange={(e) => setForm({ ...form, orgUnitId: e.target.value })} className={selectClass}>
                  <option value="">None…</option>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>Head coach (optional)</Label>
                <select value={form.headCoachId} onChange={(e) => setForm({ ...form, headCoachId: e.target.value })} className={selectClass}>
                  <option value="">None…</option>
                  {officials.filter((o) => o.person).map((o) => <option key={o.id} value={o.id}>{o.person.fullName}</option>)}
                </select>
              </div>
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Creating…" : "Create cohort"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add member */}
      <Dialog open={memberOpen} onOpenChange={setMemberOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add member</DialogTitle>
            <DialogDescription>Add a player to a cohort as an active member.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitMember} className="space-y-4">
            <div className="space-y-2">
              <Label>Cohort</Label>
              <select value={memberForm.cohortId} onChange={(e) => setMemberForm({ ...memberForm, cohortId: e.target.value })} className={selectClass}>
                <option value="">Select a cohort…</option>
                {cohorts.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label>Player</Label>
              <select value={memberForm.personId} onChange={(e) => setMemberForm({ ...memberForm, personId: e.target.value })} className={selectClass}>
                <option value="">Select a player…</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
              </select>
            </div>
            {memberError && <p className="text-sm text-destructive">{memberError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setMemberOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={memberSaving}>{memberSaving ? "Adding…" : "Add member"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
