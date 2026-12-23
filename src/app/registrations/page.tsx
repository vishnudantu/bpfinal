"use client"

import * as React from "react"
import { Plus, ContactRound } from "lucide-react"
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
interface SeasonRef { id: string; code: string; name: string; seasonYear: number }
interface OrgUnitRef { id: string; name: string; kind: string }
interface Registration {
  id: string
  status: string
  district: string | null
  category: string | null
  registrationNumber: string | null
  createdAt: string
  person: PersonRef
  season: SeasonRef
  orgUnit: OrgUnitRef | null
}

const STATUS_LABEL: Record<string, { label: string; variant: "success" | "info" | "warning" | "secondary" | "destructive" }> = {
  DRAFT: { label: "Draft", variant: "secondary" },
  SUBMITTED: { label: "Submitted", variant: "info" },
  VERIFIED: { label: "Verified", variant: "info" },
  APPROVED: { label: "Approved", variant: "success" },
  REJECTED: { label: "Rejected", variant: "destructive" },
  RENEWED: { label: "Renewed", variant: "success" },
  TRANSFERRED: { label: "Transferred", variant: "warning" },
  SUSPENDED: { label: "Suspended", variant: "destructive" },
}

const formSchema = z.object({
  personId: z.string().min(1),
  seasonId: z.string().min(1),
  orgUnitId: z.string().optional(),
  district: z.string().trim().max(80).optional(),
  category: z.string().trim().max(20).optional(),
  priorRegistrationIds: z.string().trim().optional(),
})

export default function RegistrationsPage() {
  const { session } = useSession()
  const [registrations, setRegistrations] = React.useState<Registration[]>([])
  const [people, setPeople] = React.useState<PersonRef[]>([])
  const [seasons, setSeasons] = React.useState<SeasonRef[]>([])
  const [units, setUnits] = React.useState<OrgUnitRef[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState({ personId: "", seasonId: "", orgUnitId: "", district: "", category: "", priorRegistrationIds: "" })
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("person:read"))
  const canWrite = Boolean(session?.permissions.includes("person:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    // Each lookup is independent: a missing `org:read` (which hides the unit picker) must not
    // blank the whole page. A failed optional lookup degrades to an empty list, not an error.
    const safe = async (url: string) => {
      try {
        const r = await fetch(url, { cache: "no-store" })
        return r.ok ? await r.json() : null
      } catch {
        return null
      }
    }
    Promise.all([
      safe("/api/registrations"),
      safe("/api/selection/people"),
      safe("/api/selection/seasons"),
      safe("/api/org-units"),
    ])
      .then(([rg, p, s, u]) => {
        if (!active) return
        setRegistrations(rg?.registrations ?? [])
        setPeople(p?.people ?? [])
        setSeasons(s?.seasons ?? [])
        setUnits(u?.units ?? [])
        // The page itself loaded; only a total failure of the primary list is an error.
        setError(rg === null ? "Unable to load registrations" : "")
      })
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
      const body = {
        personId: parsed.data.personId,
        seasonId: parsed.data.seasonId,
        orgUnitId: parsed.data.orgUnitId || undefined,
        district: parsed.data.district || undefined,
        category: parsed.data.category || undefined,
        priorRegistrationIds: parsed.data.priorRegistrationIds ? parsed.data.priorRegistrationIds.split(",").map((s) => s.trim()).filter(Boolean) : [],
      }
      const res = await fetch("/api/registrations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to register player")
      setOpen(false)
      setForm({ personId: "", seasonId: "", orgUnitId: "", district: "", category: "", priorRegistrationIds: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to register") } finally { setSaving(false) }
  }

  const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Registration"
        title="Registrations"
        description="One dated registration record per player per season. Registration, eligibility and selection are separate decisions."
        actions={canWrite && <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Register player</Button>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {registrations.length === 0 ? (
              <EmptyState icon={<ContactRound className="h-8 w-8" />} title="No registrations yet" description={canWrite ? "Register a player into a season to begin." : "No registrations have been made."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Player</TableHead>
                    <TableHead>Season</TableHead>
                    <TableHead>Club / Unit</TableHead>
                    <TableHead>District</TableHead>
                    <TableHead>Number</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Registered</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {registrations.map((r) => {
                    const st = STATUS_LABEL[r.status] ?? { label: r.status, variant: "secondary" as const }
                    return (
                      <TableRow key={r.id}>
                        <TableCell className="font-medium">{r.person.fullName}</TableCell>
                        <TableCell><Badge variant="purple">{r.season.code}</Badge> <span className="text-muted-foreground">{r.season.seasonYear}</span></TableCell>
                        <TableCell className="text-muted-foreground">{r.orgUnit?.name ?? "—"}</TableCell>
                        <TableCell className="text-muted-foreground">{r.district ?? "—"}</TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">{r.registrationNumber ?? "—"}</TableCell>
                        <TableCell><Badge variant={st.variant}>{st.label}</Badge></TableCell>
                        <TableCell className="text-right text-muted-foreground">{formatDate(r.createdAt)}</TableCell>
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
            <DialogTitle>Register player</DialogTitle>
            <DialogDescription>Register a player into a season under a club or district.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label>Player</Label>
              <select value={form.personId} onChange={(e) => setForm({ ...form, personId: e.target.value })} className={selectClass}>
                <option value="">Select a player…</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label>Season</Label>
              <select value={form.seasonId} onChange={(e) => setForm({ ...form, seasonId: e.target.value })} className={selectClass}>
                <option value="">Select a season…</option>
                {seasons.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name} ({s.seasonYear})</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label>Club / unit</Label>
              <select value={form.orgUnitId} onChange={(e) => setForm({ ...form, orgUnitId: e.target.value })} className={selectClass}>
                <option value="">Direct district / association entry</option>
                {units.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.kind})</option>)}
              </select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>District</Label>
                <Input value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} placeholder="Visakhapatnam" />
              </div>
              <div className="space-y-2">
                <Label>Category</Label>
                <Input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="U19" />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Prior registration ids (comma-separated)</Label>
              <Input value={form.priorRegistrationIds} onChange={(e) => setForm({ ...form, priorRegistrationIds: e.target.value })} placeholder="OLD-1234, PREV-5678" />
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Registering…" : "Register player"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
