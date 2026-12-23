"use client"

import * as React from "react"
import { Plus, ArrowLeftRight } from "lucide-react"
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
interface OrgUnitRef { id: string; name: string; kind: string }
interface Transfer {
  id: string
  status: string
  nocReference: string | null
  createdAt: string
  person: PersonRef
  fromUnit: OrgUnitRef | null
  toUnit: OrgUnitRef
}

const STATUS_LABEL: Record<string, { label: string; variant: "success" | "info" | "warning" | "destructive" }> = {
  PENDING: { label: "Pending", variant: "warning" },
  APPROVED: { label: "Approved", variant: "success" },
  REJECTED: { label: "Rejected", variant: "destructive" },
}

const formSchema = z.object({
  personId: z.string().min(1),
  fromOrgUnitId: z.string().optional(),
  toOrgUnitId: z.string().min(1),
  nocReference: z.string().trim().max(120).optional(),
  reason: z.string().trim().max(1000).optional(),
})

export default function TransfersPage() {
  const { session } = useSession()
  const [transfers, setTransfers] = React.useState<Transfer[]>([])
  const [people, setPeople] = React.useState<PersonRef[]>([])
  const [units, setUnits] = React.useState<OrgUnitRef[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState({ personId: "", fromOrgUnitId: "", toOrgUnitId: "", nocReference: "", reason: "" })
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("person:read"))
  const canWrite = Boolean(session?.permissions.includes("person:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    const safe = async (url: string) => {
      try { const r = await fetch(url, { cache: "no-store" }); return r.ok ? await r.json() : null } catch { return null }
    }
    Promise.all([safe("/api/transfers"), safe("/api/selection/people"), safe("/api/org-units")])
      .then(([t, p, u]) => { if (active) { setTransfers(t?.transfers ?? []); setPeople(p?.people ?? []); setUnits(u?.units ?? []); setError(t === null ? "Unable to load transfers" : "") } })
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
      const res = await fetch("/api/transfers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...parsed.data, fromOrgUnitId: parsed.data.fromOrgUnitId || undefined, nocReference: parsed.data.nocReference || undefined, reason: parsed.data.reason || undefined }) })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to record transfer")
      setOpen(false)
      setForm({ personId: "", fromOrgUnitId: "", toOrgUnitId: "", nocReference: "", reason: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to record transfer") } finally { setSaving(false) }
  }

  const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Registration"
        title="Transfers"
        description="Dated player transfers between clubs. A transfer changes future affiliation only — historic matches and selections stay put."
        actions={canWrite && <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Record transfer</Button>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {transfers.length === 0 ? (
              <EmptyState icon={<ArrowLeftRight className="h-8 w-8" />} title="No transfers yet" description={canWrite ? "Record a player transfer between clubs to begin." : "No transfers have been recorded."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Player</TableHead>
                    <TableHead>From</TableHead>
                    <TableHead>To</TableHead>
                    <TableHead>NOC</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Recorded</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {transfers.map((t) => {
                    const st = STATUS_LABEL[t.status] ?? { label: t.status, variant: "secondary" as const }
                    return (
                      <TableRow key={t.id}>
                        <TableCell className="font-medium">{t.person.fullName}</TableCell>
                        <TableCell className="text-muted-foreground">{t.fromUnit?.name ?? "Direct"}</TableCell>
                        <TableCell className="font-medium">{t.toUnit.name}</TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">{t.nocReference ?? "—"}</TableCell>
                        <TableCell><Badge variant={st.variant}>{st.label}</Badge></TableCell>
                        <TableCell className="text-right text-muted-foreground">{formatDate(t.createdAt)}</TableCell>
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
            <DialogTitle>Record transfer</DialogTitle>
            <DialogDescription>Move a player between two clubs, optionally with a no-objection certificate.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label>Player</Label>
              <select value={form.personId} onChange={(e) => setForm({ ...form, personId: e.target.value })} className={selectClass}>
                <option value="">Select a player…</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
              </select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>From unit</Label>
                <select value={form.fromOrgUnitId} onChange={(e) => setForm({ ...form, fromOrgUnitId: e.target.value })} className={selectClass}>
                  <option value="">Direct / unregistered</option>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.kind})</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>To unit</Label>
                <select value={form.toOrgUnitId} onChange={(e) => setForm({ ...form, toOrgUnitId: e.target.value })} className={selectClass}>
                  <option value="">Select destination…</option>
                  {units.filter((u) => u.id !== form.fromOrgUnitId).map((u) => <option key={u.id} value={u.id}>{u.name} ({u.kind})</option>)}
                </select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>NOC reference</Label>
              <Input value={form.nocReference} onChange={(e) => setForm({ ...form, nocReference: e.target.value })} placeholder="NOC-2026-0042" />
            </div>
            <div className="space-y-2">
              <Label>Reason</Label>
              <Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Transfer request by the player" />
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Recording…" : "Record transfer"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
