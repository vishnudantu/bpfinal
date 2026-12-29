"use client"

import * as React from "react"
import { Plus, UserCog } from "lucide-react"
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

interface Position { id: string; code: string; name: string; description: string | null; orgUnitId: string | null; isActive: boolean }

const formSchema = z.object({
  code: z.string().trim().min(2).max(16).regex(/^[A-Z0-9_]+$/, "Uppercase letters, digits and underscores only"),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional(),
})
type Form = z.infer<typeof formSchema>

export default function PositionsPage() {
  const { session } = useSession()
  const [positions, setPositions] = React.useState<Position[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState<Form>({ code: "", name: "", description: "" })
  // Non-null while correcting an existing position rather than creating one. One form serves both
  // modes, so the fields cannot drift apart into two dialogs.
  const [editingId, setEditingId] = React.useState<string | null>(null)
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("org:read"))
  const canWrite = Boolean(session?.permissions.includes("org:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    fetch("/api/positions", { cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error("Unable to load positions"); return r.json() })
      .then((d) => { if (active) { setPositions(d.positions ?? []); setError("") } })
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
        ? await fetch("/api/positions", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...parsed.data, id: editingId }) })
        : await fetch("/api/positions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data) })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? (editingId ? "This position could not be saved" : "Unable to create position"))
      setOpen(false)
      setEditingId(null)
      setForm({ code: "", name: "", description: "" })
      setReloadKey((k) => k + 1)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : (editingId ? "This position could not be saved" : "Unable to create position"))
    } finally {
      setSaving(false)
    }
  }

  /**
   * Retire or restore a position.
   *
   * Retiring rather than deleting, because an appointment records which position it was for and
   * removing it would leave those appointments pointing at nothing.
   */
  async function toggleActive(p: { id: string; code: string; name: string; description?: string | null; isActive: boolean }) {
    setFormError("")
    try {
      const res = await fetch("/api/positions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: p.id, code: p.code, name: p.name, isActive: !p.isActive }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "This position could not be changed")
      setReloadKey((k) => k + 1)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "This position could not be changed")
    }
  }

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Organisation"
        title="Positions"
        description="Authority attaches to a position, never to a person's name. Appoint people to these for a period."
        actions={canWrite && <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Add position</Button>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {positions.length === 0 ? (
              <EmptyState icon={<UserCog className="h-8 w-8" />} title="No positions yet" description={canWrite ? "Add positions like Treasurer or Head Coach." : "No positions have been created."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {positions.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-mono text-sm font-semibold">{p.code}</TableCell>
                      <TableCell className="font-medium">{p.name}</TableCell>
                      <TableCell className="max-w-md truncate text-muted-foreground">{p.description ?? "—"}</TableCell>
                      <TableCell><Badge variant={p.isActive ? "success" : "secondary"}>{p.isActive ? "Active" : "Inactive"}</Badge></TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {canWrite ? (
                          <>
                            <Button size="sm" variant="ghost" onClick={() => {
                              setEditingId(p.id)
                              setForm({ code: p.code, name: p.name, description: p.description ?? "" })
                              setFormError("")
                              setOpen(true)
                            }}>Edit</Button>
                            <Button size="sm" variant="ghost" onClick={() => void toggleActive(p)}>
                              {p.isActive ? "Retire" : "Restore"}
                            </Button>
                          </>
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
            <DialogTitle>Add position</DialogTitle>
            <DialogDescription>A job whose authority is independent of the person who holds it.</DialogDescription>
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
                  placeholder="TREASURER"
                  maxLength={20}
                  className="font-mono"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="name">Name</Label>
                <Input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Treasurer" />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Input id="description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Optional" />
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Creating…" : "Create position"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
