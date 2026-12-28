"use client"

import * as React from "react"
import { Plus, GraduationCap, Users, CalendarDays, ClipboardList, Target, CheckCircle2 } from "lucide-react"
import { z } from "zod"
import { useSession } from "@/hooks/use-session"
import { MainLayout } from "@/components/layout/main-layout"
import { PageHeader } from "@/components/operations/page-header"
import { DataState, EmptyState, TableSkeleton } from "@/components/operations/data-state"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

/**
 * One assessed skill. Previous and Current are 0-10; the observation is what makes the score
 * defensible months later, when the coach who recorded it has moved on.
 */
interface SkillRow { skill: string; previous: string; current: string; observation: string }
const emptySkillRow = (): SkillRow => ({ skill: "", previous: "", current: "", observation: "" })

interface PersonRef { id: string; fullName: string }
interface SeasonRef { id: string; name: string; seasonYear: number }
interface UnitRef { id: string; name: string; kind: string }
interface OfficialRef { id: string; person: PersonRef }
interface Cohort {
  id: string; code: string; name: string; season: SeasonRef
  orgUnit: { id: string; name: string } | null
  headCoach: { id: string; person: PersonRef } | null
  members: Array<{ id: string }>
  netSessions: Array<{ id: string; scheduledOn: string }>
}
interface NetSession {
  id: string; title: string | null; scheduledOn: string; venue: string | null
  cohort: { id: string; name: string }
  coach: { id: string; person: PersonRef }
  attendance: Array<{ personId: string; status: string }>
}
interface SkillBaseline {
  id: string; cohortId: string; personId: string; recordedOn: string
  person: PersonRef
}
interface DevelopmentPlan {
  id: string; cohortId: string; personId: string; reviewDate: string | null
  person: PersonRef
  reviews: Array<{ id: string; disposition: string; reviewedOn: string; reason: string | null }>
}
interface CohortMember {
  id: string; personId: string; status: string
  person: PersonRef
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
  const [sessions, setSessions] = React.useState<NetSession[]>([])
  const [baselines, setBaselines] = React.useState<SkillBaseline[]>([])
  const [plans, setPlans] = React.useState<DevelopmentPlan[]>([])
  const [members, setMembers] = React.useState<CohortMember[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [selectedCohort, setSelectedCohort] = React.useState<string>("")

  // Dialog states
  const [cohortOpen, setCohortOpen] = React.useState(false)
  const [cohortForm, setCohortForm] = React.useState({ code: "", name: "", seasonId: "", orgUnitId: "", headCoachId: "" })
  const [cohortError, setCohortError] = React.useState("")
  const [cohortSaving, setCohortSaving] = React.useState(false)

  const [memberOpen, setMemberOpen] = React.useState(false)
  const [memberForm, setMemberForm] = React.useState({ cohortId: "", personId: "" })
  const [memberError, setMemberError] = React.useState("")
  const [memberSaving, setMemberSaving] = React.useState(false)

  const [sessionOpen, setSessionOpen] = React.useState(false)
  const [sessionForm, setSessionForm] = React.useState({ cohortId: "", coachId: "", title: "", scheduledOn: "", venue: "" })
  const [sessionError, setSessionError] = React.useState("")
  const [sessionSaving, setSessionSaving] = React.useState(false)

  const [baselineOpen, setBaselineOpen] = React.useState(false)
  const [baselineForm, setBaselineForm] = React.useState({ cohortId: "", personId: "" })
  // The assessment rows. The service already accepts a `baseline` payload — the form simply never
  // offered anywhere to put one, so the column went unwritten and the screen recorded that a coach
  // had looked at a player without recording what they saw.
  const [skillRows, setSkillRows] = React.useState<SkillRow[]>([emptySkillRow()])
  const [baselineError, setBaselineError] = React.useState("")
  const [baselineSaving, setBaselineSaving] = React.useState(false)

  const [planOpen, setPlanOpen] = React.useState(false)
  const [planForm, setPlanForm] = React.useState({ cohortId: "", personId: "", goals: "", reviewDate: "" })
  const [planError, setPlanError] = React.useState("")
  const [planSaving, setPlanSaving] = React.useState(false)

  const [reviewOpen, setReviewOpen] = React.useState(false)
  const [reviewForm, setReviewForm] = React.useState({ planId: "", disposition: "ON_TRACK", reason: "" })
  const [reviewError, setReviewError] = React.useState("")
  const [reviewSaving, setReviewSaving] = React.useState(false)

  const [attendanceOpen, setAttendanceOpen] = React.useState(false)
  const [attendanceForm, setAttendanceForm] = React.useState({ sessionId: "", personId: "", status: "PRESENT" })
  const [attendanceError, setAttendanceError] = React.useState("")
  const [attendanceSaving, setAttendanceSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("person:read"))
  const canWrite = Boolean(session?.permissions.includes("person:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    const safe = async (url: string) => {
      try { const r = await fetch(url, { cache: "no-store" }); return r.ok ? await r.json() : null } catch { return null }
    }
    Promise.all([
      safe("/api/academies/cohorts"),
      safe("/api/selection/seasons"),
      safe("/api/org-units"),
      safe("/api/officials"),
      safe("/api/selection/people"),
      safe("/api/academies/sessions"),
      safe("/api/academies/plans"),
      safe("/api/academies/members"),
    ]).then(([c, s, u, o, p, sess, pl, mem]) => {
      if (!active) return
      setCohorts(c?.cohorts ?? [])
      setSeasons(s?.seasons ?? [])
      setUnits((u?.units ?? []).filter((x: UnitRef) => x.kind === "ACADEMY"))
      setOfficials((o?.officials ?? []).filter((x: OfficialRef) => x.person))
      setPeople(p?.people ?? [])
      setSessions(sess?.sessions ?? [])
      setPlans(pl?.plans ?? [])
      setMembers(mem?.members ?? [])
      setError(c === null ? "Unable to load data" : "")
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [canRead, reloadKey])

  async function submitCohort(e: React.FormEvent) {
    e.preventDefault()
    setCohortError("")
    const parsed = cohortFormSchema.safeParse(cohortForm)
    if (!parsed.success) { setCohortError(parsed.error.issues[0]?.message ?? "Invalid input"); return }
    setCohortSaving(true)
    try {
      const res = await fetch("/api/academies/cohorts", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...parsed.data, orgUnitId: parsed.data.orgUnitId || undefined, headCoachId: parsed.data.headCoachId || undefined }),
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to create cohort")
      setCohortOpen(false)
      setCohortForm({ code: "", name: "", seasonId: "", orgUnitId: "", headCoachId: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setCohortError(err instanceof Error ? err.message : "Unable to create cohort") } finally { setCohortSaving(false) }
  }

  async function submitMember(e: React.FormEvent) {
    e.preventDefault()
    setMemberError("")
    if (!memberForm.cohortId) { setMemberError("Choose a cohort"); return }
    if (!memberForm.personId) { setMemberError("Choose a player"); return }
    setMemberSaving(true)
    try {
      const res = await fetch("/api/academies/members", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(memberForm),
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to add member")
      setMemberOpen(false)
      setMemberForm({ cohortId: "", personId: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setMemberError(err instanceof Error ? err.message : "Unable to add member") } finally { setMemberSaving(false) }
  }

  async function submitSession(e: React.FormEvent) {
    e.preventDefault()
    setSessionError("")
    if (!sessionForm.cohortId) { setSessionError("Choose a cohort"); return }
    if (!sessionForm.coachId) { setSessionError("Choose a coach"); return }
    if (!sessionForm.scheduledOn) { setSessionError("Choose a date"); return }
    setSessionSaving(true)
    try {
      const res = await fetch("/api/academies/sessions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cohortId: sessionForm.cohortId, coachId: sessionForm.coachId, title: sessionForm.title || undefined, scheduledOn: sessionForm.scheduledOn, venue: sessionForm.venue || undefined }),
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to schedule session")
      setSessionOpen(false)
      setSessionForm({ cohortId: "", coachId: "", title: "", scheduledOn: "", venue: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setSessionError(err instanceof Error ? err.message : "Unable to schedule session") } finally { setSessionSaving(false) }
  }

  async function submitBaseline(e: React.FormEvent) {
    e.preventDefault()
    setBaselineError("")
    if (!baselineForm.cohortId) { setBaselineError("Choose a cohort"); return }
    if (!baselineForm.personId) { setBaselineError("Choose a player"); return }

    // Only rows with a skill and a current score are kept; a half-filled row is noise rather than
    // an assessment.
    const assessed = skillRows
      .filter((row) => row.skill.trim() && row.current.trim() !== "")
      .map((row) => ({
        skill: row.skill.trim(),
        previous: row.previous.trim() === "" ? null : Number(row.previous),
        current: Number(row.current),
        ...(row.observation.trim() ? { observation: row.observation.trim() } : {}),
      }))
    if (assessed.length === 0) {
      setBaselineError("Record at least one skill with a current score");
      return
    }
    setBaselineSaving(true)
    try {
      const res = await fetch("/api/academies/baselines", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...baselineForm, baseline: { skills: assessed } }),
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to record baseline")
      setBaselineOpen(false)
      setBaselineForm({ cohortId: "", personId: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setBaselineError(err instanceof Error ? err.message : "Unable to record baseline") } finally { setBaselineSaving(false) }
  }

  async function submitPlan(e: React.FormEvent) {
    e.preventDefault()
    setPlanError("")
    if (!planForm.cohortId) { setPlanError("Choose a cohort"); return }
    if (!planForm.personId) { setPlanError("Choose a player"); return }
    setPlanSaving(true)
    try {
      const goals = planForm.goals ? { notes: planForm.goals } : undefined
      const res = await fetch("/api/academies/plans", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cohortId: planForm.cohortId, personId: planForm.personId, goals, reviewDate: planForm.reviewDate || undefined }),
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to create plan")
      setPlanOpen(false)
      setPlanForm({ cohortId: "", personId: "", goals: "", reviewDate: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setPlanError(err instanceof Error ? err.message : "Unable to create plan") } finally { setPlanSaving(false) }
  }

  async function submitReview(e: React.FormEvent) {
    e.preventDefault()
    setReviewError("")
    if (!reviewForm.planId) { setReviewError("Choose a plan"); return }
    setReviewSaving(true)
    try {
      const res = await fetch("/api/academies/reviews", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: reviewForm.planId, disposition: reviewForm.disposition, reason: reviewForm.reason || undefined }),
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to record review")
      setReviewOpen(false)
      setReviewForm({ planId: "", disposition: "ON_TRACK", reason: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setReviewError(err instanceof Error ? err.message : "Unable to record review") } finally { setReviewSaving(false) }
  }

  async function submitAttendance(e: React.FormEvent) {
    e.preventDefault()
    setAttendanceError("")
    if (!attendanceForm.sessionId) { setAttendanceError("Choose a session"); return }
    if (!attendanceForm.personId) { setAttendanceError("Choose a player"); return }
    setAttendanceSaving(true)
    try {
      const res = await fetch("/api/academies/attendance", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(attendanceForm),
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to record attendance")
      setAttendanceOpen(false)
      setAttendanceForm({ sessionId: "", personId: "", status: "PRESENT" })
      setReloadKey((k) => k + 1)
    } catch (err) { setAttendanceError(err instanceof Error ? err.message : "Unable to record attendance") } finally { setAttendanceSaving(false) }
  }

  const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
  const coachOfficials = officials.filter((o) => o.person)

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Development"
        title="Academies & development"
        description="Cohorts, net sessions, attendance, skills baselines and per-player development plans, reviewed over the season."
        actions={canWrite && <>
          <Button variant="outline" onClick={() => setAttendanceOpen(true)}><CheckCircle2 className="mr-2 h-4 w-4" /> Attendance</Button>
          <Button variant="outline" onClick={() => setReviewOpen(true)}><ClipboardList className="mr-2 h-4 w-4" /> Review</Button>
          <Button variant="outline" onClick={() => setPlanOpen(true)}><Target className="mr-2 h-4 w-4" /> Plan</Button>
          <Button variant="outline" onClick={() => setBaselineOpen(true)}><ClipboardList className="mr-2 h-4 w-4" /> Baseline</Button>
          <Button variant="outline" onClick={() => setSessionOpen(true)}><CalendarDays className="mr-2 h-4 w-4" /> Session</Button>
          <Button variant="outline" onClick={() => setMemberOpen(true)}><Users className="mr-2 h-4 w-4" /> Member</Button>
          <Button onClick={() => setCohortOpen(true)}><Plus className="mr-2 h-4 w-4" /> Cohort</Button>
        </>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />

      {/* Cohorts */}
      <Card className="mt-6">
        <CardHeader><CardTitle>Cohorts</CardTitle></CardHeader>
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={3} />}>
            {cohorts.length === 0 ? (
              <EmptyState icon={<GraduationCap className="h-8 w-8" />} title="No cohorts yet" description={canWrite ? "Create a cohort to begin." : "No academy cohorts have been created."} />
            ) : (
              <Table>
                <TableHeader><TableRow><TableHead>Training group</TableHead><TableHead>Season</TableHead><TableHead>Academy</TableHead><TableHead>Head coach</TableHead><TableHead className="text-right">Members</TableHead><TableHead className="text-right">Sessions</TableHead></TableRow></TableHeader>
                <TableBody>
                  {cohorts.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell><div className="font-medium">{c.name}</div><div className="text-xs text-muted-foreground">{c.code}</div></TableCell>
                      <TableCell className="text-muted-foreground">{c.season.name} · {c.season.seasonYear}</TableCell>
                      <TableCell className="text-muted-foreground">{c.orgUnit?.name ?? "—"}</TableCell>
                      <TableCell className="text-muted-foreground">{c.headCoach?.person.fullName ?? "—"}</TableCell>
                      <TableCell className="text-right"><Badge variant="purple">{c.members.length}</Badge></TableCell>
                      <TableCell className="text-right text-muted-foreground">{c.netSessions.length}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </DataState>
        </CardContent>
      </Card>

      {/* Net Sessions */}
      <Card className="mt-6">
        <CardHeader><CardTitle>Net & training sessions</CardTitle></CardHeader>
        <CardContent className="p-0">
          {sessions.length === 0 ? (
            <EmptyState icon={<CalendarDays className="h-8 w-8" />} title="No sessions scheduled" description="Schedule a net session to begin tracking attendance." />
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Session</TableHead><TableHead>Training group</TableHead><TableHead>Coach</TableHead><TableHead>Venue</TableHead><TableHead className="text-right">Attendance</TableHead></TableRow></TableHeader>
              <TableBody>
                {sessions.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="text-muted-foreground">{new Date(s.scheduledOn).toLocaleDateString()}</TableCell>
                    <TableCell className="font-medium">{s.title ?? "Training session"}</TableCell>
                    <TableCell className="text-muted-foreground">{s.cohort.name}</TableCell>
                    <TableCell className="text-muted-foreground">{s.coach.person.fullName}</TableCell>
                    <TableCell className="text-muted-foreground">{s.venue ?? "—"}</TableCell>
                    <TableCell className="text-right"><Badge variant="secondary">{s.attendance.length} recorded</Badge></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Development Plans */}
      <Card className="mt-6">
        <CardHeader><CardTitle>Development plans & reviews</CardTitle></CardHeader>
        <CardContent className="p-0">
          {plans.length === 0 ? (
            <EmptyState icon={<Target className="h-8 w-8" />} title="No development plans" description="Create a plan to track player progress." />
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Player</TableHead><TableHead>Review date</TableHead><TableHead className="text-right">Reviews</TableHead><TableHead>Latest disposition</TableHead></TableRow></TableHeader>
              <TableBody>
                {plans.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">{p.person.fullName}</TableCell>
                    <TableCell className="text-muted-foreground">{p.reviewDate ? new Date(p.reviewDate).toLocaleDateString() : "—"}</TableCell>
                    <TableCell className="text-right">{p.reviews.length}</TableCell>
                    <TableCell>{p.reviews[0] ? <Badge variant="info">{p.reviews[0].disposition}</Badge> : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Cohort Members */}
      <Card className="mt-6">
        <CardHeader><CardTitle>Cohort members</CardTitle></CardHeader>
        <CardContent className="p-0">
          {members.length === 0 ? (
            <EmptyState icon={<Users className="h-8 w-8" />} title="No members" description="Add players to cohorts to begin tracking." />
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Player</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
              <TableBody>
                {members.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium">{m.person.fullName}</TableCell>
                    <TableCell><Badge variant={m.status === "ACTIVE" ? "success" : m.status === "PROGRESSED" ? "info" : "secondary"}>{m.status}</Badge></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Create cohort dialog */}
      <Dialog open={cohortOpen} onOpenChange={setCohortOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create cohort</DialogTitle><DialogDescription>An academy cohort in a season.</DialogDescription></DialogHeader>
          <form onSubmit={submitCohort} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label>Code</Label><Input value={cohortForm.code} onChange={(e) => setCohortForm({ ...cohortForm, code: e.target.value.toUpperCase() })} placeholder="U19-ACADEMY-2026" /></div>
              <div className="space-y-2"><Label>Name</Label><Input value={cohortForm.name} onChange={(e) => setCohortForm({ ...cohortForm, name: e.target.value })} placeholder="U19 Academy Cohort 2026" /></div>
            </div>
            <div className="space-y-2"><Label>Season</Label><select value={cohortForm.seasonId} onChange={(e) => setCohortForm({ ...cohortForm, seasonId: e.target.value })} className={selectClass}><option value="">Select…</option>{seasons.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.seasonYear}</option>)}</select></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label>Academy (optional)</Label><select value={cohortForm.orgUnitId} onChange={(e) => setCohortForm({ ...cohortForm, orgUnitId: e.target.value })} className={selectClass}><option value="">None…</option>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
              <div className="space-y-2"><Label>Head coach (optional)</Label><select value={cohortForm.headCoachId} onChange={(e) => setCohortForm({ ...cohortForm, headCoachId: e.target.value })} className={selectClass}><option value="">None…</option>{coachOfficials.map((o) => <option key={o.id} value={o.id}>{o.person.fullName}</option>)}</select></div>
            </div>
            {cohortError && <p className="text-sm text-destructive">{cohortError}</p>}
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setCohortOpen(false)}>Cancel</Button><Button type="submit" disabled={cohortSaving}>{cohortSaving ? "Creating…" : "Create"}</Button></div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add member dialog */}
      <Dialog open={memberOpen} onOpenChange={setMemberOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add member</DialogTitle><DialogDescription>Add a player to a cohort.</DialogDescription></DialogHeader>
          <form onSubmit={submitMember} className="space-y-4">
            <div className="space-y-2"><Label>Training group</Label><select value={memberForm.cohortId} onChange={(e) => setMemberForm({ ...memberForm, cohortId: e.target.value })} className={selectClass}><option value="">Select…</option>{cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div className="space-y-2"><Label>Player</Label><select value={memberForm.personId} onChange={(e) => setMemberForm({ ...memberForm, personId: e.target.value })} className={selectClass}><option value="">Select…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</select></div>
            {memberError && <p className="text-sm text-destructive">{memberError}</p>}
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setMemberOpen(false)}>Cancel</Button><Button type="submit" disabled={memberSaving}>{memberSaving ? "Adding…" : "Add"}</Button></div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Schedule session dialog */}
      <Dialog open={sessionOpen} onOpenChange={setSessionOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Schedule net session</DialogTitle><DialogDescription>Schedule a training session with a named coach.</DialogDescription></DialogHeader>
          <form onSubmit={submitSession} className="space-y-4">
            <div className="space-y-2"><Label>Training group</Label><select value={sessionForm.cohortId} onChange={(e) => setSessionForm({ ...sessionForm, cohortId: e.target.value })} className={selectClass}><option value="">Select…</option>{cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div className="space-y-2"><Label>Coach</Label><select value={sessionForm.coachId} onChange={(e) => setSessionForm({ ...sessionForm, coachId: e.target.value })} className={selectClass}><option value="">Select…</option>{coachOfficials.map((o) => <option key={o.id} value={o.id}>{o.person.fullName}</option>)}</select></div>
            <div className="space-y-2"><Label>Title (optional)</Label><Input value={sessionForm.title} onChange={(e) => setSessionForm({ ...sessionForm, title: e.target.value })} placeholder="Batting practice" /></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label>Date</Label><Input type="date" value={sessionForm.scheduledOn} onChange={(e) => setSessionForm({ ...sessionForm, scheduledOn: e.target.value })} /></div>
              <div className="space-y-2"><Label>Venue (optional)</Label><Input value={sessionForm.venue} onChange={(e) => setSessionForm({ ...sessionForm, venue: e.target.value })} placeholder="Academy grounds" /></div>
            </div>
            {sessionError && <p className="text-sm text-destructive">{sessionError}</p>}
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setSessionOpen(false)}>Cancel</Button><Button type="submit" disabled={sessionSaving}>{sessionSaving ? "Scheduling…" : "Schedule"}</Button></div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record baseline dialog */}
      <Dialog open={baselineOpen} onOpenChange={(open) => { setBaselineOpen(open); if (!open) setSkillRows([emptySkillRow()]) }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Record a first assessment</DialogTitle><DialogDescription>Record a player&apos;s skills baseline for a cohort.</DialogDescription></DialogHeader>
          <form onSubmit={submitBaseline} className="space-y-4">
            <div className="space-y-2"><Label>Training group</Label><select value={baselineForm.cohortId} onChange={(e) => setBaselineForm({ ...baselineForm, cohortId: e.target.value })} className={selectClass}><option value="">Select…</option>{cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div className="space-y-2"><Label>Player</Label><select value={baselineForm.personId} onChange={(e) => setBaselineForm({ ...baselineForm, personId: e.target.value })} className={selectClass}><option value="">Select…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</select></div>

            <div className="space-y-3">
              <div>
                <Label>Skills assessed</Label>
                <p className="mt-1 text-xs text-muted-foreground">
                  Score each out of 10. Add the skills your academy assesses — nothing is fixed.
                </p>
              </div>

              {skillRows.map((row, index) => (
                <div key={index} className="rounded-md border p-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="col-span-2 space-y-1">
                      <Label htmlFor={`skill-${index}`} className="text-xs">Skill</Label>
                      <Input
                        id={`skill-${index}`}
                        value={row.skill}
                        onChange={(e) => setSkillRows(skillRows.map((r, i) => i === index ? { ...r, skill: e.target.value } : r))}
                        placeholder="Playing fast bowling"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`prev-${index}`} className="text-xs">Previous</Label>
                      <Input
                        id={`prev-${index}`}
                        type="number" min={0} max={10} step={0.5}
                        value={row.previous}
                        onChange={(e) => setSkillRows(skillRows.map((r, i) => i === index ? { ...r, previous: e.target.value } : r))}
                        placeholder="6"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`cur-${index}`} className="text-xs">Current</Label>
                      <Input
                        id={`cur-${index}`}
                        type="number" min={0} max={10} step={0.5}
                        value={row.current}
                        onChange={(e) => setSkillRows(skillRows.map((r, i) => i === index ? { ...r, current: e.target.value } : r))}
                        placeholder="8"
                      />
                    </div>
                    <div className="col-span-2 space-y-1">
                      <Label htmlFor={`obs-${index}`} className="text-xs">Coach&apos;s observation</Label>
                      <Input
                        id={`obs-${index}`}
                        value={row.observation}
                        onChange={(e) => setSkillRows(skillRows.map((r, i) => i === index ? { ...r, observation: e.target.value } : r))}
                        placeholder="Improved back-foot movement"
                      />
                    </div>
                  </div>
                  {skillRows.length > 1 ? (
                    <Button
                      type="button" variant="ghost" size="sm"
                      className="mt-2"
                      onClick={() => setSkillRows(skillRows.filter((_, i) => i !== index))}
                    >
                      Remove this skill
                    </Button>
                  ) : null}
                </div>
              ))}

              <Button type="button" variant="outline" size="sm" onClick={() => setSkillRows([...skillRows, emptySkillRow()])}>
                Add another skill
              </Button>
            </div>

            {baselineError && <p className="text-sm text-destructive">{baselineError}</p>}
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setBaselineOpen(false)}>Cancel</Button><Button type="submit" disabled={baselineSaving}>{baselineSaving ? "Recording…" : "Record"}</Button></div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create plan dialog */}
      <Dialog open={planOpen} onOpenChange={setPlanOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create development plan</DialogTitle><DialogDescription>Create a development plan for a cohort member.</DialogDescription></DialogHeader>
          <form onSubmit={submitPlan} className="space-y-4">
            <div className="space-y-2"><Label>Training group</Label><select value={planForm.cohortId} onChange={(e) => setPlanForm({ ...planForm, cohortId: e.target.value })} className={selectClass}><option value="">Select…</option>{cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div className="space-y-2"><Label>Player</Label><select value={planForm.personId} onChange={(e) => setPlanForm({ ...planForm, personId: e.target.value })} className={selectClass}><option value="">Select…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</select></div>
            <div className="space-y-2"><Label>Goals (optional)</Label><Input value={planForm.goals} onChange={(e) => setPlanForm({ ...planForm, goals: e.target.value })} placeholder="Batting technique, fitness" /></div>
            <div className="space-y-2"><Label>Review date (optional)</Label><Input type="date" value={planForm.reviewDate} onChange={(e) => setPlanForm({ ...planForm, reviewDate: e.target.value })} /></div>
            {planError && <p className="text-sm text-destructive">{planError}</p>}
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setPlanOpen(false)}>Cancel</Button><Button type="submit" disabled={planSaving}>{planSaving ? "Creating…" : "Create"}</Button></div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record review dialog */}
      <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Record development review</DialogTitle><DialogDescription>Record a dated review of a development plan.</DialogDescription></DialogHeader>
          <form onSubmit={submitReview} className="space-y-4">
            <div className="space-y-2"><Label>Plan</Label><select value={reviewForm.planId} onChange={(e) => setReviewForm({ ...reviewForm, planId: e.target.value })} className={selectClass}><option value="">Select…</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.person.fullName}</option>)}</select></div>
            <div className="space-y-2"><Label>Decision</Label><select value={reviewForm.disposition} onChange={(e) => setReviewForm({ ...reviewForm, disposition: e.target.value })} className={selectClass}><option value="ON_TRACK">On track</option><option value="PROGRESSED">Progressed</option><option value="RELEASED">Released</option><option value="NO_CHANGE">No change</option></select></div>
            <div className="space-y-2"><Label>Reason (optional)</Label><Input value={reviewForm.reason} onChange={(e) => setReviewForm({ ...reviewForm, reason: e.target.value })} placeholder="Strong net form" /></div>
            {reviewError && <p className="text-sm text-destructive">{reviewError}</p>}
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setReviewOpen(false)}>Cancel</Button><Button type="submit" disabled={reviewSaving}>{reviewSaving ? "Recording…" : "Record"}</Button></div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record attendance dialog */}
      <Dialog open={attendanceOpen} onOpenChange={setAttendanceOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Record attendance</DialogTitle><DialogDescription>Mark a player&apos;s attendance at a net session.</DialogDescription></DialogHeader>
          <form onSubmit={submitAttendance} className="space-y-4">
            <div className="space-y-2"><Label>Session</Label><select value={attendanceForm.sessionId} onChange={(e) => setAttendanceForm({ ...attendanceForm, sessionId: e.target.value })} className={selectClass}><option value="">Select…</option>{sessions.map((s) => <option key={s.id} value={s.id}>{s.cohort.name} · {new Date(s.scheduledOn).toLocaleDateString()}</option>)}</select></div>
            <div className="space-y-2"><Label>Player</Label><select value={attendanceForm.personId} onChange={(e) => setAttendanceForm({ ...attendanceForm, personId: e.target.value })} className={selectClass}><option value="">Select…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</select></div>
            <div className="space-y-2"><Label>Status</Label><select value={attendanceForm.status} onChange={(e) => setAttendanceForm({ ...attendanceForm, status: e.target.value })} className={selectClass}><option value="PRESENT">Present</option><option value="ABSENT">Absent</option><option value="EXCUSED">Excused</option></select></div>
            {attendanceError && <p className="text-sm text-destructive">{attendanceError}</p>}
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setAttendanceOpen(false)}>Cancel</Button><Button type="submit" disabled={attendanceSaving}>{attendanceSaving ? "Recording…" : "Record"}</Button></div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
