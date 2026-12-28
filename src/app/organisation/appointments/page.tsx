"use client"

import * as React from "react"
import { Plus, Briefcase } from "lucide-react"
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

interface Position { id: string; code: string; name: string }
interface User { id: string; fullName: string; email: string }
interface Appointment { id: string; positionId: string; userId: string; startsOn: string; endsOn: string | null; isActing: boolean; justification: string | null }

const formSchema = z.object({
  positionId: z.string().min(1, "Select a position"),
  userId: z.string().min(1, "Select a person"),
  startsOn: z.string().min(1, "Start date is required"),
  endsOn: z.string().optional(),
  isActing: z.boolean().optional(),
  justification: z.string().trim().max(1000).optional(),
})

export default function AppointmentsPage() {
  const { session } = useSession()
  const [appointments, setAppointments] = React.useState<Appointment[]>([])
  const [positions, setPositions] = React.useState<Position[]>([])
  const [users, setUsers] = React.useState<User[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState({ positionId: "", userId: "", startsOn: "", endsOn: "", isActing: false, justification: "" })
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("org:read"))
  const canWrite = Boolean(session?.permissions.includes("org:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)

    void (async () => {
    // Each source is fetched independently. A single refusal must not blank the page: the
    // appointments themselves are readable with org:read, but choosing who to appoint them to
    // needs users:read, which an association administrator may not hold. Failing all three
    // together turned a missing picker into a dead screen and told the user nothing.
    const load = async <T,>(url: string): Promise<{ ok: true; data: T } | { ok: false; status: number }> => {
      try {
        const response = await fetch(url, { cache: "no-store" })
        if (!response.ok) return { ok: false, status: response.status }
        return { ok: true, data: await response.json() }
      } catch {
        return { ok: false, status: 0 }
      }
    }

    const [appointments, positions, users] = await Promise.all([
      load<{ appointments: Appointment[] }>("/api/appointments"),
      load<{ positions: Position[] }>("/api/positions"),
      load<{ users: User[] }>("/api/admin/users"),
    ])

    if (!active) return

    const problems: string[] = []
    if (appointments.ok) setAppointments(appointments.data.appointments ?? [])
    else problems.push(appointments.status === 403 ? "appointments are not available to your role" : "appointments could not be loaded")

    if (positions.ok) setPositions(positions.data.positions ?? [])
    else problems.push("positions could not be loaded")

    // A refused user list is expected for roles without users:read. It limits the picker, not
    // the register, so it is reported as a limitation rather than as an error that hides the page.
    if (users.ok) setUsers(users.data.users ?? [])
    else if (users.status === 403) problems.push("you cannot see user accounts, so appointments cannot name a person yet — ask your association administrator for access")
    else problems.push("user accounts could not be loaded")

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
      const res = await fetch("/api/appointments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...parsed.data, endsOn: parsed.data.endsOn || undefined }) })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "Unable to create appointment")
      setOpen(false)
      setForm({ positionId: "", userId: "", startsOn: "", endsOn: "", isActing: false, justification: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to create appointment") } finally { setSaving(false) }
  }

  const posName = (id: string) => positions.find((p) => p.id === id)?.name ?? id.slice(0, 8)
  const userName = (id: string) => users.find((u) => u.id === id)?.fullName ?? id.slice(0, 8)

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Organisation"
        title="Appointments"
        description="Who holds which position, and for how long. An acting appointment covers a leave or vacancy."
        actions={canWrite && <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Appoint</Button>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {appointments.length === 0 ? (
              <EmptyState icon={<Briefcase className="h-8 w-8" />} title="No appointments yet" description={canWrite ? "Appoint a person to a position to start." : "No appointments have been made."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Position</TableHead>
                    <TableHead>Person</TableHead>
                    <TableHead>Starts</TableHead>
                    <TableHead>Ends</TableHead>
                    <TableHead>Type</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {appointments.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="font-medium">{posName(a.positionId)}</TableCell>
                      <TableCell>{userName(a.userId)}</TableCell>
                      <TableCell className="text-muted-foreground">{formatDate(a.startsOn)}</TableCell>
                      <TableCell className="text-muted-foreground">{a.endsOn ? formatDate(a.endsOn) : "Open-ended"}</TableCell>
                      <TableCell><Badge variant={a.isActing ? "warning" : "info"}>{a.isActing ? "Acting" : "Appointed"}</Badge></TableCell>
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
            <DialogTitle>Appoint to a position</DialogTitle>
            <DialogDescription>Overlapping holders are refused unless marked acting.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="positionId">Position</Label>
              <select id="positionId" value={form.positionId} onChange={(e) => setForm({ ...form, positionId: e.target.value })} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                <option value="">Select a position…</option>
                {positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="userId">Person</Label>
              <select id="userId" value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                <option value="">Select a person…</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.fullName} ({u.email})</option>)}
              </select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="startsOn">Starts</Label>
                <Input id="startsOn" type="date" value={form.startsOn} onChange={(e) => setForm({ ...form, startsOn: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="endsOn">Ends (optional)</Label>
                <Input id="endsOn" type="date" value={form.endsOn} onChange={(e) => setForm({ ...form, endsOn: e.target.value })} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.isActing} onChange={(e) => setForm({ ...form, isActing: e.target.checked })} />
              Acting appointment (covers a leave or vacancy)
            </label>
            <div className="space-y-2">
              <Label htmlFor="justification">Justification</Label>
              <Input id="justification" value={form.justification} onChange={(e) => setForm({ ...form, justification: e.target.value })} placeholder="Optional" />
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Appoint"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
