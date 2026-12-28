"use client"

import * as React from "react"
import { explainRefusal, loadSource, summariseFailures } from "@/lib/load-sources"
import { Plus, ScrollText, ShieldCheck, ClipboardCheck, Eye } from "lucide-react"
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
import { Textarea } from "@/components/ui/textarea"
import { formatDate } from "@/lib/utils"

interface Nomination { id: string; personId: string; seasonId: string; district: string; status: string; createdAt: string }
interface Person { id: string; fullName: string }
interface Season { id: string; code: string; name: string }

const STATUS: Record<string, { label: string; variant: "success" | "info" | "warning" | "destructive" | "secondary" }> = {
  SUBMITTED: { label: "Submitted", variant: "info" },
  UNDER_REVIEW: { label: "Under review", variant: "warning" },
  ELIGIBLE: { label: "Eligible", variant: "success" },
  INELIGIBLE: { label: "Ineligible", variant: "destructive" },
  WITHDRAWN: { label: "Withdrawn", variant: "secondary" },
}
const OUTCOMES = ["VERIFIED_ELIGIBLE", "INELIGIBLE", "PROOF_UNREADABLE", "PENDING_REPLACEMENT"]

const nomSchema = z.object({ personId: z.string().min(1), seasonId: z.string().min(1), district: z.string().trim().min(2).max(80) })
const eligibilitySchema = z.object({ nominationId: z.string().min(1), outcome: z.enum(["VERIFIED_ELIGIBLE", "INELIGIBLE", "PROOF_UNREADABLE", "PENDING_REPLACEMENT"]), reason: z.string().trim().max(1000).optional() })

export default function NominationsPage() {
  const { session } = useSession()
  const [nominations, setNominations] = React.useState<Nomination[]>([])
  const [people, setPeople] = React.useState<Person[]>([])
  const [seasons, setSeasons] = React.useState<Season[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState({ personId: "", seasonId: "", district: "" })
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [eligibilityFor, setEligibilityFor] = React.useState<Nomination | null>(null)
  const [eligOutcome, setEligOutcome] = React.useState("VERIFIED_ELIGIBLE")
  const [eligReason, setEligReason] = React.useState("")
  const [eligError, setEligError] = React.useState("")
  const [eligSaving, setEligSaving] = React.useState(false)
  const [assessFor, setAssessFor] = React.useState<Nomination | null>(null)
  const [assessForm, setAssessForm] = React.useState({ session: "", conditions: "", opinion: "" })
  const [assessError, setAssessError] = React.useState("")
  const [assessSaving, setAssessSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("selection:read"))
  const canWrite = Boolean(session?.permissions.includes("selection:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)

    void (async () => {
    const [src0, src1, src2] = await Promise.all([
      loadSource<Record<string, unknown>>("/api/selection/nominations"),
      loadSource<Record<string, unknown>>("/api/selection/people"),
      loadSource<Record<string, unknown>>("/api/selection/seasons"),
    ])

    if (!active) return

    const problems: string[] = []
    if (src0.ok) setNominations((src0.data as Record<string, unknown>)["noms"] as Parameters<typeof setNominations>[0])
    else problems.push(explainRefusal("noms", src0.status))
    if (src1.ok) setPeople((src1.data as Record<string, unknown>)["people"] as Parameters<typeof setPeople>[0])
    else problems.push(explainRefusal("people", src1.status))
    if (src2.ok) setSeasons((src2.data as Record<string, unknown>)["seasons"] as Parameters<typeof setSeasons>[0])
    else problems.push(explainRefusal("seasons", src2.status))

    setError(summariseFailures(problems))
    setLoading(false)
    })()

    return () => { active = false }
  }, [canRead, reloadKey])

  async function submitNomination(e: React.FormEvent) {
    e.preventDefault()
    setFormError("")
    const parsed = nomSchema.safeParse(form)
    if (!parsed.success) { setFormError(parsed.error.issues[0]?.message ?? "Invalid input"); return }
    setSaving(true)
    try {
      const res = await fetch("/api/selection/nominations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data) })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "Unable to submit nomination")
      setOpen(false)
      setForm({ personId: "", seasonId: "", district: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to submit") } finally { setSaving(false) }
  }

  async function submitAssessment() {
    if (!assessFor) return
    setAssessError("")
    setAssessSaving(true)
    try {
      const res = await fetch("/api/selection/assessments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nominationId: assessFor.id, session: assessForm.session, conditions: assessForm.conditions, opinion: assessForm.opinion }) })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "Unable to record assessment")
      setAssessFor(null)
      setAssessForm({ session: "", conditions: "", opinion: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setAssessError(err instanceof Error ? err.message : "Unable to record") } finally { setAssessSaving(false) }
  }

  async function submitEligibility() {
    if (!eligibilityFor) return
    setEligError("")
    setEligSaving(true)
    try {
      const res = await fetch("/api/selection/eligibility", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nominationId: eligibilityFor.id, outcome: eligOutcome, reason: eligReason }) })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "Unable to record eligibility")
      setEligibilityFor(null)
      setReloadKey((k) => k + 1)
    } catch (err) { setEligError(err instanceof Error ? err.message : "Unable to record") } finally { setEligSaving(false) }
  }

  const personName = (id: string) => people.find((p) => p.id === id)?.fullName ?? id.slice(0, 8)
  const seasonName = (id: string) => seasons.find((s) => s.id === id)?.code ?? id.slice(0, 8)

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Selection"
        title="Nominations"
        description="A district nominates a player; a registrar verifies eligibility against the season rule."
        actions={canWrite && <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Nominate</Button>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {nominations.length === 0 ? (
              <EmptyState icon={<ScrollText className="h-8 w-8" />} title="No nominations yet" description={canWrite ? "Nominate a player from a district to begin." : "No nominations have been made."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Player</TableHead>
                    <TableHead>Season</TableHead>
                    <TableHead>District</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Submitted</TableHead>
                    <TableHead className="text-right">Review</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {nominations.map((n) => {
                    const st = STATUS[n.status] ?? { label: n.status, variant: "secondary" as const }
                    return (
                      <TableRow key={n.id}>
                        <TableCell className="font-medium">{personName(n.personId)}</TableCell>
                        <TableCell className="text-muted-foreground">{seasonName(n.seasonId)}</TableCell>
                        <TableCell className="text-muted-foreground">{n.district}</TableCell>
                        <TableCell><Badge variant={st.variant}>{st.label}</Badge></TableCell>
                        <TableCell className="text-right text-muted-foreground">{formatDate(n.createdAt)}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            {canWrite && n.status !== "ELIGIBLE" && n.status !== "INELIGIBLE" && (
                              <Button size="sm" variant="outline" onClick={() => setEligibilityFor(n)}><ShieldCheck className="mr-1 h-3.5 w-3.5" /> Review</Button>
                            )}
                            {canWrite && n.status === "ELIGIBLE" && (
                              <Button size="sm" variant="outline" onClick={() => setAssessFor(n)}><Eye className="mr-1 h-3.5 w-3.5" /> Assess</Button>
                            )}
                          </div>
                        </TableCell>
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
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nominate a player</DialogTitle>
            <DialogDescription>Submit one nomination per player, per season, per district.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitNomination} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="personId">Player</Label>
              <select id="personId" value={form.personId} onChange={(e) => setForm({ ...form, personId: e.target.value })} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                <option value="">Select a person…</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="seasonId">Season</Label>
              <select id="seasonId" value={form.seasonId} onChange={(e) => setForm({ ...form, seasonId: e.target.value })} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                <option value="">Select a season…</option>
                {seasons.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="district">District</Label>
              <Input id="district" value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} placeholder="Visakhapatnam" />
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Submitting…" : "Submit nomination"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={assessFor !== null} onOpenChange={(v) => !v && setAssessFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record assessment</DialogTitle>
            <DialogDescription>{assessFor ? `Independent observation for ${personName(assessFor.personId)}.` : ""}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Session</Label>
              <Input value={assessForm.session} onChange={(e) => setAssessForm({ ...assessForm, session: e.target.value })} placeholder="Trial session" />
            </div>
            <div className="space-y-2">
              <Label>Conditions</Label>
              <Input value={assessForm.conditions} onChange={(e) => setAssessForm({ ...assessForm, conditions: e.target.value })} placeholder="Overcast, spinning track" />
            </div>
            <div className="space-y-2">
              <Label>Scout opinion</Label>
              <Textarea value={assessForm.opinion} onChange={(e) => setAssessForm({ ...assessForm, opinion: e.target.value })} placeholder="Independent of the committee's decision" />
            </div>
            {assessError && <p className="text-sm text-destructive">{assessError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setAssessFor(null)}>Cancel</Button>
              <Button onClick={submitAssessment} disabled={assessSaving}>{assessSaving ? "Recording…" : "Record assessment"}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={eligibilityFor !== null} onOpenChange={(v) => !v && setEligibilityFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Verify eligibility</DialogTitle>
            <DialogDescription>{eligibilityFor ? `Review ${personName(eligibilityFor.personId)} against the season rule.` : ""}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Outcome</Label>
              <select value={eligOutcome} onChange={(e) => setEligOutcome(e.target.value)} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                {OUTCOMES.map((o) => <option key={o} value={o}>{o.replace(/_/g, " ")}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label>Reason</Label>
              <Input value={eligReason} onChange={(e) => setEligReason(e.target.value)} placeholder="Optional" />
            </div>
            {eligError && <p className="text-sm text-destructive">{eligError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setEligibilityFor(null)}>Cancel</Button>
              <Button onClick={submitEligibility} disabled={eligSaving}><ClipboardCheck className="mr-2 h-4 w-4" /> {eligSaving ? "Recording…" : "Record decision"}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
