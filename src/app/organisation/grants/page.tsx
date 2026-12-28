"use client"

import * as React from "react"
import { Plus, ShieldCheck, X } from "lucide-react"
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

interface User { id: string; fullName: string; email: string }
interface Role { id: string; name: string; displayName: string }
interface OrgUnit { id: string; code: string; name: string }
interface Grant { id: string; userId: string; roleId: string; orgUnitId: string | null; startsOn: string; endsOn: string | null; reason: string | null }

const formSchema = z.object({
  userId: z.string().min(1, "Select a person"),
  roleId: z.string().min(1, "Select a role"),
  orgUnitId: z.string().optional(),
  startsOn: z.string().optional(),
  endsOn: z.string().optional(),
  reason: z.string().trim().max(1000).optional(),
})

export default function GrantsPage() {
  const { session } = useSession()
  const [grants, setGrants] = React.useState<Grant[]>([])
  const [users, setUsers] = React.useState<User[]>([])
  const [roles, setRoles] = React.useState<Role[]>([])
  const [units, setUnits] = React.useState<OrgUnit[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState({ userId: "", roleId: "", orgUnitId: "", startsOn: "", endsOn: "", reason: "" })
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("org:read"))
  const canWrite = Boolean(session?.permissions.includes("org:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)

    void (async () => {
    // Each source is fetched independently, so one refusal limits the form instead of blanking
    // the page. An association administrator may hold org:read without users:read; taking all
    // three down together turned that into a dead screen and said nothing about why.
    const load = async <T,>(url: string): Promise<{ ok: true; data: T } | { ok: false; status: number }> => {
      try {
        const response = await fetch(url, { cache: "no-store" })
        if (!response.ok) return { ok: false, status: response.status }
        return { ok: true, data: await response.json() }
      } catch {
        return { ok: false, status: 0 }
      }
    }

    const [grants, users, units] = await Promise.all([
      load<{ grants: Grant[] }>("/api/grants"),
      // Fetched once. It was requested twice — once for the people and again for the assignable
      // roles — and the second response carries both.
      load<{ users: User[]; roles: Role[] }>("/api/admin/users"),
      load<{ units: OrgUnit[] }>("/api/org-units"),
    ])

    if (!active) return

    const problems: string[] = []
    if (grants.ok) setGrants(grants.data.grants ?? [])
    else problems.push(grants.status === 403 ? "access grants are not available to your role" : "access grants could not be loaded")

    if (users.ok) { setUsers(users.data.users ?? []); setRoles(users.data.roles ?? []) }
    else if (users.status === 403) problems.push("you cannot see user accounts, so access cannot be assigned to a person yet — ask your association administrator for access")
    else problems.push("user accounts could not be loaded")

    if (units.ok) setUnits(units.data.units ?? [])
    else problems.push("organisational units could not be loaded")

    setError(problems.length > 0 ? problems.join(". ") + "." : "")
    setLoading(false)
    })()

    return () => { active = false }
  }, [canRead, reloadKey])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setFormError("")
    const parsed = formSchema.safeParse(form)
    if (!parsed.success) { setFormError(parsed.error.issues[0]?.message ?? "Invalid input"); return }
    setSaving(true)
    try {
      const res = await fetch("/api/grants", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...parsed.data, orgUnitId: parsed.data.orgUnitId || undefined, startsOn: parsed.data.startsOn || undefined, endsOn: parsed.data.endsOn || undefined }) })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "Unable to grant role")
      setOpen(false)
      setForm({ userId: "", roleId: "", orgUnitId: "", startsOn: "", endsOn: "", reason: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to grant role") } finally { setSaving(false) }
  }

  async function revoke(id: string) {
    try {
      const res = await fetch("/api/grants", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) })
      if (!res.ok) { const b = await res.json().catch(() => null); throw new Error(b?.error ?? "Unable to revoke") }
      setReloadKey((k) => k + 1)
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to revoke") }
  }

  const userName = (id: string) => users.find((u) => u.id === id)?.fullName ?? id.slice(0, 8)
  const roleName = (id: string) => roles.find((r) => r.id === id)?.displayName ?? id.slice(0, 8)
  const unitName = (id: string | null) => id ? (units.find((u) => u.id === id)?.name ?? id.slice(0, 8)) : "Whole organisation"

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Organisation"
        title="Role grants"
        description="A dated, scoped grant of a role to a person. Scoped to the whole organisation or one unit."
        actions={canWrite && <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Grant role</Button>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {grants.length === 0 ? (
              <EmptyState icon={<ShieldCheck className="h-8 w-8" />} title="No grants yet" description={canWrite ? "Grant a role to a person to start." : "No grants have been made."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Person</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Scope</TableHead>
                    <TableHead>Starts</TableHead>
                    <TableHead>Ends</TableHead>
                    <TableHead className="text-right">Revoke</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {grants.map((g) => (
                    <TableRow key={g.id}>
                      <TableCell className="font-medium">{userName(g.userId)}</TableCell>
                      <TableCell><Badge variant="purple">{roleName(g.roleId)}</Badge></TableCell>
                      <TableCell className="text-muted-foreground">{unitName(g.orgUnitId)}</TableCell>
                      <TableCell className="text-muted-foreground">{formatDate(g.startsOn)}</TableCell>
                      <TableCell className="text-muted-foreground">{g.endsOn ? formatDate(g.endsOn) : "Open-ended"}</TableCell>
                      <TableCell className="text-right">
                        {canWrite && <Button size="sm" variant="ghost" onClick={() => revoke(g.id)} aria-label="Revoke grant"><X className="h-4 w-4" /></Button>}
                      </TableCell>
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
            <DialogTitle>Grant a role</DialogTitle>
            <DialogDescription>A dated grant, optionally scoped to one organisation unit.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="userId">Person</Label>
              <select id="userId" value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                <option value="">Select a person…</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.fullName} ({u.email})</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="roleId">Role</Label>
              <select id="roleId" value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                <option value="">Select a role…</option>
                {roles.map((r) => <option key={r.id} value={r.id}>{r.displayName}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="orgUnitId">Scope (optional — blank = whole organisation)</Label>
              <select id="orgUnitId" value={form.orgUnitId} onChange={(e) => setForm({ ...form, orgUnitId: e.target.value })} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                <option value="">Whole organisation</option>
                {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="startsOn">Starts (optional)</Label>
                <Input id="startsOn" type="date" value={form.startsOn} onChange={(e) => setForm({ ...form, startsOn: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="endsOn">Ends (optional)</Label>
                <Input id="endsOn" type="date" value={form.endsOn} onChange={(e) => setForm({ ...form, endsOn: e.target.value })} />
              </div>
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Grant role"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
