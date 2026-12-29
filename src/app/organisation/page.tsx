"use client"

import * as React from "react"
import { Building2, Plus, Users, Network } from "lucide-react"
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

const KINDS = ["OFFICE", "DEPARTMENT", "DISTRICT", "CLUB", "ACADEMY", "VENUE", "PROGRAMME", "ASSOCIATION"] as const
const KIND_LABEL: Record<string, string> = {
  OFFICE: "Office", DEPARTMENT: "Department", DISTRICT: "District", CLUB: "Club",
  ACADEMY: "Academy", VENUE: "Venue", PROGRAMME: "Programme", ASSOCIATION: "Association",
}

interface OrgUnit {
  id: string
  code: string
  name: string
  kind: string
  parentId: string | null
  isActive: boolean
  createdAt: string
}

const formSchema = z.object({
  code: z.string().trim().min(2).max(16).regex(/^[A-Z0-9_]+$/, "Uppercase letters, digits and underscores only"),
  name: z.string().trim().min(2).max(120),
  kind: z.enum(KINDS),
  parentId: z.string().optional(),
})
type Form = z.infer<typeof formSchema>

export default function OrganisationPage() {
  const { session, loading: sessionLoading } = useSession()
  const [units, setUnits] = React.useState<OrgUnit[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState<Form>({ code: "", name: "", kind: "DEPARTMENT" })
  // Non-null while the dialog is correcting an existing unit rather than creating one. One form,
  // two modes: a second dialog would duplicate the fields and drift from this one.
  const [editingId, setEditingId] = React.useState<string | null>(null)
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("org:read"))
  const canWrite = Boolean(session?.permissions.includes("org:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    fetch("/api/org-units", { cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error("Unable to load organisation units"); return r.json() })
      .then((d) => { if (active) { setUnits(d.units ?? []); setError("") } })
      .catch((e) => { if (active) setError(e.message) })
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
      const res = editingId
        ? await fetch("/api/org-units", {
            method: "PATCH", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...parsed.data, id: editingId }),
          })
        : await fetch("/api/org-units", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data),
          })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? (editingId ? "This unit could not be saved" : "Unable to create unit"))
      setOpen(false)
      setEditingId(null)
      setForm({ code: "", name: "", kind: "DEPARTMENT" })
      setReloadKey((k) => k + 1)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : (editingId ? "This unit could not be saved" : "Unable to create unit"))
    } finally {
      setSaving(false)
    }
  }

  const byKind = (kind: string) => units.filter((u) => u.kind === kind).length
  const parentMap = React.useMemo(() => {
    const m = new Map<string, string>()
    for (const u of units) if (u.parentId) m.set(u.parentId, units.find((p) => p.id === u.parentId)?.name ?? "")
    return m
  }, [units])

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Organisation"
        title="Organisation structure"
        description="Offices, districts, clubs and academies — the units a grant or membership is scoped to."
        actions={canWrite && (
          <Button onClick={() => setOpen(true)}>
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Add unit
          </Button>
        )}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        {KINDS.slice(0, 3).map((kind) => (
          <Card key={kind}>
            <CardContent className="flex items-center gap-3 p-4">
              <div className="rounded-lg bg-cricket-blue/10 p-2 text-cricket-blue"><Building2 className="h-5 w-5" /></div>
              <div>
                <p className="text-sm text-muted-foreground">{KIND_LABEL[kind]}s</p>
                <p className="text-xl font-bold">{byKind(kind)}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {units.length === 0 ? (
              <EmptyState
                icon={<Network className="h-8 w-8" />}
                title="No organisation units yet"
                description={canWrite ? "Add your first office, district or club to start building the structure." : "No units have been created."}
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Kind</TableHead>
                    <TableHead>Parent</TableHead>
                    <TableHead className="text-right">Created</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {units.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell className="font-mono text-sm font-semibold">{u.code}</TableCell>
                      <TableCell>{u.name}</TableCell>
                      <TableCell><Badge variant="purple">{KIND_LABEL[u.kind] ?? u.kind}</Badge></TableCell>
                      <TableCell className="text-muted-foreground">{u.parentId ? (parentMap.get(u.parentId) || "—") : "—"}</TableCell>
                      <TableCell className="text-right text-muted-foreground">{formatDate(u.createdAt)}</TableCell>
                      <TableCell className="text-right">
                        {canWrite ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setEditingId(u.id)
                              setForm({ code: u.code, name: u.name, kind: u.kind as Form["kind"] })
                              setFormError("")
                              setOpen(true)
                            }}
                          >
                            Edit
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </DataState>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) setEditingId(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit organisation unit" : "Add organisation unit"}</DialogTitle>
            <DialogDescription>Create an office, department, district, club, academy, venue, programme or association.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="code">Code</Label>
                <Input
                  id="code"
                  // Uppercased on entry, not merely styled: the input previously
                  // displayed uppercase via CSS while sending lowercase, so what the
                  // user saw was not what the validator received.
                  value={form.code.toUpperCase()}
                  onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                  placeholder="FIN"
                  maxLength={20}
                  className="font-mono"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="name">Name</Label>
                <Input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Finance" />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="kind">Kind</Label>
              <select id="kind" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Form["kind"] })} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                {KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select>
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Creating…" : "Create unit"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
