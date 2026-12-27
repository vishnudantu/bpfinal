"use client"

import * as React from "react"
import { Plus, Trophy } from "lucide-react"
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

interface Competition { id: string; code: string; name: string; gender: string | null; category: string | null; editions: Array<{ id: string; label: string }> }

const formSchema = z.object({
  code: z.string().trim().min(2).max(20).regex(/^[A-Z0-9_-]+$/, "Uppercase letters, digits, underscores and hyphens"),
  name: z.string().trim().min(2).max(120),
  gender: z.string().trim().max(10).optional(),
  category: z.string().trim().max(20).optional(),
})

export default function CompetitionsPage() {
  const { session } = useSession()
  const [competitions, setCompetitions] = React.useState<Competition[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState({ code: "", name: "", gender: "", category: "" })
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("selection:read"))
  const canWrite = Boolean(session?.permissions.includes("selection:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    fetch("/api/competitions", { cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error("Unable to load competitions"); return r.json() })
      .then((d) => { if (active) { setCompetitions(d.competitions ?? []); setError("") } })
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
      const res = await fetch("/api/competitions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...parsed.data, gender: parsed.data.gender || undefined, category: parsed.data.category || undefined }) })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "Unable to create competition")
      setOpen(false)
      setForm({ code: "", name: "", gender: "", category: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to create competition") } finally { setSaving(false) }
  }

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Season administration"
        title="Competitions"
        description="Tournaments and leagues, each with editions per season. Teams enter editions and fixtures pair them."
        actions={canWrite && <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Add competition</Button>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {competitions.length === 0 ? (
              <EmptyState icon={<Trophy className="h-8 w-8" />} title="No competitions yet" description={canWrite ? "Create a tournament or league to begin season administration." : "No competitions have been created."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Gender</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Editions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {competitions.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-mono text-sm font-semibold">{c.code}</TableCell>
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell className="text-muted-foreground">{c.gender ?? "—"}</TableCell>
                      <TableCell><Badge variant="purple">{c.category ?? "—"}</Badge></TableCell>
                      <TableCell className="text-muted-foreground">{c.editions.length ? c.editions.map((e) => e.label).join(", ") : "None"}</TableCell>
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
            <DialogTitle>Add competition</DialogTitle>
            <DialogDescription>A named tournament or league, e.g. &quot;U19 Inter-District&quot;.</DialogDescription>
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
                  placeholder="U19-INTER"
                  maxLength={20}
                  className="font-mono"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="name">Name</Label>
                <Input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="U19 Inter-District" />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="gender">Gender</Label>
                <Input id="gender" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} placeholder="MEN" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="category">Category</Label>
                <Input id="category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="U19" />
              </div>
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Creating…" : "Create competition"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
