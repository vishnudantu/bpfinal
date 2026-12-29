"use client"

import * as React from "react"
import { Plus, UserCog, Calendar } from "lucide-react"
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

interface PersonRef { id: string; fullName: string }
interface Official {
  id: string
  kind: string
  grade: string | null
  fitnessStatus: string
  certificationValidUntil: string | null
  district: string | null
  person: PersonRef
  appointments: Array<{ id: string; startsOn: string; endsOn: string | null; role: string | null }>
}

const KIND_LABEL: Record<string, string> = { COACH: "Coach", UMPIRE: "Umpire", REFEREE: "Referee" }
const FITNESS_LABEL: Record<string, { label: string; variant: "success" | "warning" | "destructive" | "secondary" }> = {
  CLEARED: { label: "Cleared", variant: "success" },
  RESTRICTED: { label: "Restricted", variant: "warning" },
  PENDING: { label: "Pending", variant: "warning" },
  EXPIRED: { label: "Expired", variant: "destructive" },
}

const formSchema = z.object({
  personId: z.string().min(1),
  kind: z.enum(["COACH", "UMPIRE", "REFEREE"]),
  grade: z.string().trim().max(80).optional(),
  fitnessStatus: z.enum(["CLEARED", "RESTRICTED", "PENDING", "EXPIRED"]).default("PENDING"),
  district: z.string().trim().max(80).optional(),
})

interface FixtureRef { id: string; round: string | null; edition: { label: string; competition: { name: string } } }
interface UnitRef { id: string; name: string; kind: string }

export default function OfficialsPage() {
  const { session } = useSession()
  const [officials, setOfficials] = React.useState<Official[]>([])
  const [people, setPeople] = React.useState<PersonRef[]>([])
  const [fixtures, setFixtures] = React.useState<FixtureRef[]>([])
  const [units, setUnits] = React.useState<UnitRef[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState({ personId: "", kind: "UMPIRE" as const, grade: "", fitnessStatus: "PENDING" as const, district: "" })
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [apptOpen, setApptOpen] = React.useState(false)
  const [apptForm, setApptForm] = React.useState({ officialId: "", fixtureId: "", orgUnitId: "", role: "", startsOn: "", endsOn: "" })
  const [apptError, setApptError] = React.useState("")
  const [apptSaving, setApptSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("person:read"))
  const canWrite = Boolean(session?.permissions.includes("person:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    const safe = async (url: string) => {
      try { const r = await fetch(url, { cache: "no-store" }); return r.ok ? await r.json() : null } catch { return null }
    }
    Promise.all([safe("/api/officials"), safe("/api/persons"), safe("/api/fixtures"), safe("/api/org-units")])
      .then(([o, p, f, u]) => { if (active) { setOfficials(o?.officials ?? []); setPeople(p?.people ?? []); setFixtures(f?.fixtures ?? []); setUnits(u?.units ?? []); setError(o === null ? "Unable to load officials" : "") } })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [canRead, reloadKey])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setFormError("")
    const parsed = formSchema.safeParse(form)
    if (!parsed.success) { setFormError(parsed.error.issues[0]?.message ?? "Invalid input"); return }
    setSaving(true)
    try {
      const res = await fetch("/api/officials", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...parsed.data, grade: parsed.data.grade || undefined, district: parsed.data.district || undefined }) })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to register official")
      setOpen(false)
      setForm({ personId: "", kind: "UMPIRE", grade: "", fitnessStatus: "PENDING", district: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to register official") } finally { setSaving(false) }
  }

  async function submitAppointment(e: React.FormEvent) {
    e.preventDefault()
    setApptError("")
    if (!apptForm.officialId) { setApptError("Choose an official"); return }
    if (!apptForm.fixtureId && !apptForm.orgUnitId) { setApptError("Appoint to a fixture or a unit"); return }
    if (!apptForm.startsOn) { setApptError("Choose a start date"); return }
    setApptSaving(true)
    try {
      const res = await fetch("/api/official-appointments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ officialId: apptForm.officialId, fixtureId: apptForm.fixtureId || undefined, orgUnitId: apptForm.orgUnitId || undefined, role: apptForm.role || undefined, startsOn: apptForm.startsOn, endsOn: apptForm.endsOn || undefined }) })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to appoint official")
      setApptOpen(false)
      setApptForm({ officialId: "", fixtureId: "", orgUnitId: "", role: "", startsOn: "", endsOn: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setApptError(err instanceof Error ? err.message : "Unable to appoint official") } finally { setApptSaving(false) }
  }

  const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · State monitoring"
        title="Officials & coaches"
        description="A single register of coaches, umpires and referees, with fitness clearance and certification validity."
        actions={canWrite && <>
          <Button variant="outline" onClick={() => setApptOpen(true)}><Calendar className="mr-2 h-4 w-4" aria-hidden="true" /> Appoint official</Button>
          <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Register official</Button>
        </>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {officials.length === 0 ? (
              <EmptyState icon={<UserCog className="h-8 w-8" />} title="No officials yet" description={canWrite ? "Register a coach, umpire or referee to begin." : "No officials have been registered."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Kind</TableHead>
                    <TableHead>Grade</TableHead>
                    <TableHead>Fitness</TableHead>
                    <TableHead>Certification</TableHead>
                    <TableHead className="text-right">Appointments</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {officials.map((o) => {
                    const fit = FITNESS_LABEL[o.fitnessStatus] ?? { label: o.fitnessStatus, variant: "secondary" as const }
                    return (
                      <TableRow key={o.id}>
                        <TableCell className="font-medium">{o.person.fullName}</TableCell>
                        <TableCell><Badge variant="purple">{KIND_LABEL[o.kind] ?? o.kind}</Badge></TableCell>
                        <TableCell className="text-muted-foreground">{o.grade ?? "—"}</TableCell>
                        <TableCell><Badge variant={fit.variant}>{fit.label}</Badge></TableCell>
                        <TableCell className="text-muted-foreground">{o.certificationValidUntil ? formatDate(o.certificationValidUntil) : "—"}</TableCell>
                        <TableCell className="text-right text-muted-foreground">{o.appointments.length}</TableCell>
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
            <DialogTitle>Register official</DialogTitle>
            <DialogDescription>Add a coach, umpire or referee to the register.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label>Person</Label>
              <select value={form.personId} onChange={(e) => setForm({ ...form, personId: e.target.value })} className={selectClass}>
                <option value="">Select a person…</option>
                {/* Every person, not only players. This list came from the players register, which
                    after the player/profile split returns just those with a profile — so an umpire
                    who had never played could not be registered at all. An official is not a
                    player and must not have to be one to appear here. */}
                {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
              </select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Kind</Label>
                <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as typeof form.kind })} className={selectClass}>
                  <option value="COACH">Coach</option>
                  <option value="UMPIRE">Umpire</option>
                  <option value="REFEREE">Referee</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label>Fitness</Label>
                <select value={form.fitnessStatus} onChange={(e) => setForm({ ...form, fitnessStatus: e.target.value as typeof form.fitnessStatus })} className={selectClass}>
                  <option value="CLEARED">Cleared</option>
                  <option value="RESTRICTED">Restricted</option>
                  <option value="PENDING">Pending</option>
                  <option value="EXPIRED">Expired</option>
                </select>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Grade</Label>
                <Input value={form.grade} onChange={(e) => setForm({ ...form, grade: e.target.value })} placeholder="State Panel" />
              </div>
              <div className="space-y-2">
                <Label>District</Label>
                <Input value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} placeholder="Visakhapatnam" />
              </div>
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Registering…" : "Register official"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Appoint official */}
      <Dialog open={apptOpen} onOpenChange={setApptOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Appoint official</DialogTitle>
            <DialogDescription>Assign an official to a fixture or a centre. Overlapping appointments are refused.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitAppointment} className="space-y-4">
            <div className="space-y-2">
              <Label>Official</Label>
              <select value={apptForm.officialId} onChange={(e) => setApptForm({ ...apptForm, officialId: e.target.value })} className={selectClass}>
                <option value="">Select an official…</option>
                {officials.map((o) => <option key={o.id} value={o.id}>{o.person.fullName} ({KIND_LABEL[o.kind] ?? o.kind})</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label>Fixture</Label>
              <select value={apptForm.fixtureId} onChange={(e) => setApptForm({ ...apptForm, fixtureId: e.target.value, orgUnitId: "" })} className={selectClass}>
                <option value="">Appoint to a centre instead…</option>
                {fixtures.map((f) => <option key={f.id} value={f.id}>{f.edition.competition.name} · {f.edition.label}{f.round ? ` · ${f.round}` : ""}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label>Centre / unit</Label>
              <select value={apptForm.orgUnitId} onChange={(e) => setApptForm({ ...apptForm, orgUnitId: e.target.value, fixtureId: "" })} className={selectClass}>
                <option value="">Appoint to a fixture instead…</option>
                {units.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.kind})</option>)}
              </select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Role</Label>
                <Input value={apptForm.role} onChange={(e) => setApptForm({ ...apptForm, role: e.target.value })} placeholder="On-field umpire" />
              </div>
              <div className="space-y-2">
                <Label>Starts on</Label>
                <Input type="date" value={apptForm.startsOn} onChange={(e) => setApptForm({ ...apptForm, startsOn: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Ends on (optional)</Label>
                <Input type="date" value={apptForm.endsOn} onChange={(e) => setApptForm({ ...apptForm, endsOn: e.target.value })} />
              </div>
            </div>
            {apptError && <p className="text-sm text-destructive">{apptError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setApptOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={apptSaving}>{apptSaving ? "Appointing…" : "Appoint official"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
