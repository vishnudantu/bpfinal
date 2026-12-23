"use client"

import * as React from "react"
import { Plus, Link2 } from "lucide-react"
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

interface OrgUnitRef { id: string; name: string; kind: string }
interface Affiliation {
  id: string
  status: string
  startsOn: string
  applicationReference: string | null
  parentUnit: OrgUnitRef
  childUnit: OrgUnitRef
}

const STATUS_LABEL: Record<string, { label: string; variant: "success" | "info" | "warning" | "secondary" | "destructive" }> = {
  PENDING: { label: "Pending", variant: "warning" },
  ACTIVE: { label: "Active", variant: "success" },
  SUSPENDED: { label: "Suspended", variant: "destructive" },
  REVOKED: { label: "Revoked", variant: "destructive" },
  APPEALED: { label: "Appealed", variant: "info" },
  EXPIRED: { label: "Expired", variant: "secondary" },
}

const formSchema = z.object({
  parentOrgUnitId: z.string().min(1),
  childOrgUnitId: z.string().min(1),
  applicationReference: z.string().trim().max(120).optional(),
})

export default function AffiliationsPage() {
  const { session } = useSession()
  const [affiliations, setAffiliations] = React.useState<Affiliation[]>([])
  const [units, setUnits] = React.useState<OrgUnitRef[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState({ parentOrgUnitId: "", childOrgUnitId: "", applicationReference: "" })
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("org:read"))
  const canWrite = Boolean(session?.permissions.includes("org:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    const safe = async (url: string) => {
      try { const r = await fetch(url, { cache: "no-store" }); return r.ok ? await r.json() : null } catch { return null }
    }
    Promise.all([safe("/api/affiliations"), safe("/api/org-units")])
      .then(([a, u]) => { if (active) { setAffiliations(a?.affiliations ?? []); setUnits(u?.units ?? []); setError(a === null ? "Unable to load affiliations" : "") } })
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
      const res = await fetch("/api/affiliations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...parsed.data, applicationReference: parsed.data.applicationReference || undefined }) })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to record affiliation")
      setOpen(false)
      setForm({ parentOrgUnitId: "", childOrgUnitId: "", applicationReference: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to record affiliation") } finally { setSaving(false) }
  }

  const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Organisation"
        title="Affiliations"
        description="Dated affiliation edges between clubs, districts and the association, separate from the ticket requester directory."
        actions={canWrite && <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Record affiliation</Button>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {affiliations.length === 0 ? (
              <EmptyState icon={<Link2 className="h-8 w-8" />} title="No affiliations yet" description={canWrite ? "Record the first club-to-district or district-to-association affiliation." : "No affiliations have been recorded."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Parent</TableHead>
                    <TableHead>Child</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Since</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {affiliations.map((a) => {
                    const st = STATUS_LABEL[a.status] ?? { label: a.status, variant: "secondary" as const }
                    return (
                      <TableRow key={a.id}>
                        <TableCell className="font-medium">{a.parentUnit.name}</TableCell>
                        <TableCell className="font-medium">{a.childUnit.name}</TableCell>
                        <TableCell><Badge variant={st.variant}>{st.label}</Badge></TableCell>
                        <TableCell className="text-right text-muted-foreground">{formatDate(a.startsOn)}</TableCell>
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
            <DialogTitle>Record affiliation</DialogTitle>
            <DialogDescription>Affiliate a club to a district, or a district to the association.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label>Parent unit</Label>
              <select value={form.parentOrgUnitId} onChange={(e) => setForm({ ...form, parentOrgUnitId: e.target.value })} className={selectClass}>
                <option value="">Select parent…</option>
                {units.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.kind})</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label>Child unit</Label>
              <select value={form.childOrgUnitId} onChange={(e) => setForm({ ...form, childOrgUnitId: e.target.value })} className={selectClass}>
                <option value="">Select child…</option>
                {units.filter((u) => u.id !== form.parentOrgUnitId).map((u) => <option key={u.id} value={u.id}>{u.name} ({u.kind})</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label>Application reference</Label>
              <Input value={form.applicationReference} onChange={(e) => setForm({ ...form, applicationReference: e.target.value })} placeholder="AFF-2026-001" />
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Recording…" : "Record affiliation"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
