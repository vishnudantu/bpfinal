"use client"

import * as React from "react"
import { Plus, Users } from "lucide-react"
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

interface Team { id: string; code: string; name: string; kind: string | null; homeGround: string | null }

const KIND_LABEL: Record<string, string> = { CLUB: "Club", ACADEMY: "Academy", DISTRICT: "District", FRANCHISE: "Franchise" }

const formSchema = z.object({
  code: z.string().trim().min(2).max(20).regex(/^[A-Z0-9_-]+$/, "Uppercase letters, digits, underscores and hyphens"),
  name: z.string().trim().min(2).max(120),
  kind: z.string().trim().max(20).optional(),
  homeGround: z.string().trim().max(120).optional(),
})

export default function TeamsPage() {
  const { session } = useSession()
  const [teams, setTeams] = React.useState<Team[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState({ code: "", name: "", kind: "", homeGround: "" })
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("selection:read"))
  const canWrite = Boolean(session?.permissions.includes("selection:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    fetch("/api/teams", { cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error("Unable to load teams"); return r.json() })
      .then((d) => { if (active) { setTeams(d.teams ?? []); setError("") } })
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
      const res = await fetch("/api/teams", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...parsed.data, kind: parsed.data.kind || undefined, homeGround: parsed.data.homeGround || undefined }) })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "Unable to create team")
      setOpen(false)
      setForm({ code: "", name: "", kind: "", homeGround: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to create team") } finally { setSaving(false) }
  }

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Competitions"
        title="Teams"
        description="Clubs, academies, district sides and franchises that enter your competitions."
        actions={canWrite && <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Add team</Button>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {teams.length === 0 ? (
              <EmptyState icon={<Users className="h-8 w-8" />} title="No teams yet" description={canWrite ? "Create a team to enter it into an edition." : "No teams have been created."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Kind</TableHead>
                    <TableHead>Home ground</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {teams.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="font-mono text-sm font-semibold">{t.code}</TableCell>
                      <TableCell className="font-medium">{t.name}</TableCell>
                      <TableCell>{t.kind ? <Badge variant="info">{KIND_LABEL[t.kind] ?? t.kind}</Badge> : <span className="text-muted-foreground">—</span>}</TableCell>
                      <TableCell className="text-muted-foreground">{t.homeGround ?? "—"}</TableCell>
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
            <DialogTitle>Add team</DialogTitle>
            <DialogDescription>A club, academy, district side or franchise that can enter editions.</DialogDescription>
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
                  placeholder="VISHAKA-CC"
                  maxLength={20}
                  className="font-mono"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="kind">Kind</Label>
                <select id="kind" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                  <option value="">Select kind…</option>
                  {Object.entries(KIND_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Vishakapatnam Cricket Club" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="homeGround">Home ground</Label>
              <Input id="homeGround" value={form.homeGround} onChange={(e) => setForm({ ...form, homeGround: e.target.value })} placeholder="ACA–VDCA Stadium" />
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Creating…" : "Create team"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
