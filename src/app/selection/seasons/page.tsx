"use client"

import * as React from "react"
import { Plus, CalendarRange } from "lucide-react"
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

interface Season { id: string; code: string; name: string; category: string; seasonYear: number; isActive: boolean }

const formSchema = z.object({
  code: z.string().trim().min(2).max(20).regex(/^[A-Z0-9_-]+$/, "Uppercase letters, digits, underscores and hyphens"),
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(20),
  seasonYear: z.coerce.number().int().min(2000).max(2100),
})
type Form = z.infer<typeof formSchema>

export default function SeasonsPage() {
  const { session } = useSession()
  const [seasons, setSeasons] = React.useState<Season[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState<Form>({ code: "", name: "", category: "U19", seasonYear: 2026 })
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("selection:read"))
  const canWrite = Boolean(session?.permissions.includes("selection:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    fetch("/api/selection/seasons", { cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error("Unable to load seasons"); return r.json() })
      .then((d) => { if (active) { setSeasons(d.seasons ?? []); setError("") } })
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
      const res = await fetch("/api/selection/seasons", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data) })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "Unable to create season")
      setOpen(false)
      setForm({ code: "", name: "", category: "U19", seasonYear: 2026 })
      setReloadKey((k) => k + 1)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Unable to create season")
    } finally {
      setSaving(false)
    }
  }

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Selection"
        title="Seasons"
        description="The season a player is nominated, assessed and selected into, with its eligibility rule."
        actions={canWrite && <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Add season</Button>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {seasons.length === 0 ? (
              <EmptyState icon={<CalendarRange className="h-8 w-8" />} title="No seasons yet" description={canWrite ? "Create a season to begin nominations." : "No seasons have been created."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead className="text-right">Year</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {seasons.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-mono text-sm font-semibold">{s.code}</TableCell>
                      <TableCell className="font-medium">{s.name}</TableCell>
                      <TableCell><Badge variant="purple">{s.category}</Badge></TableCell>
                      <TableCell className="text-right">{s.seasonYear}</TableCell>
                      <TableCell><Badge variant={s.isActive ? "success" : "secondary"}>{s.isActive ? "Active" : "Closed"}</Badge></TableCell>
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
            <DialogTitle>Add season</DialogTitle>
            <DialogDescription>A season carries an eligibility rule the registrar verifies against.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="code">Code</Label>
                <Input
                  id="code"
                  // Uppercased as it is typed, so the rule cannot be got wrong. The input already
                  // displayed uppercase via CSS, which made the mismatch invisible: what you saw
                  // was not what was sent.
                  value={form.code.toUpperCase()}
                  onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                  placeholder="U19-26"
                  maxLength={20}
                  className="font-mono"
                />
                <p className="text-xs text-muted-foreground">
                  A short code for the season, e.g. U19-26. Letters, digits, hyphens and underscores.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="category">Category</Label>
                <Input id="category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="U19" />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="U19 2026-27" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="seasonYear">Year</Label>
              <Input id="seasonYear" type="number" value={form.seasonYear} onChange={(e) => setForm({ ...form, seasonYear: Number(e.target.value) })} />
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Creating…" : "Create season"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
