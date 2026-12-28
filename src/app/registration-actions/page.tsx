"use client"

import * as React from "react"
import { explainRefusal, loadSource, summariseFailures } from "@/lib/load-sources"
import { Plus, History } from "lucide-react"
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
import { formatDateTime } from "@/lib/utils"

interface RegistrationRef { id: string; registrationNumber: string | null; person: { id: string; fullName: string } }
interface Action {
  id: string
  action: string
  disposition: string
  reason: string | null
  reference: string | null
  actedAt: string
  registration: RegistrationRef
  actor: { id: string; fullName: string }
}

const ACTION_LABEL: Record<string, string> = {
  RENEW: "Renew", RELEASE: "Release", NOC: "NOC", OBJECTION: "Objection",
  HOLD: "Hold", SUSPEND: "Suspend", APPEAL: "Appeal",
}
const DISPOSITION_LABEL: Record<string, { label: string; variant: "success" | "info" | "warning" }> = {
  PENDING: { label: "Pending", variant: "warning" },
  GRANTED: { label: "Granted", variant: "success" },
  REFUSED: { label: "Refused", variant: "info" },
}

const formSchema = z.object({
  registrationId: z.string().min(1),
  action: z.enum(["RENEW", "RELEASE", "NOC", "OBJECTION", "HOLD", "SUSPEND", "APPEAL"]),
  disposition: z.enum(["PENDING", "GRANTED", "REFUSED"]).default("GRANTED"),
  reason: z.string().trim().max(1000).optional(),
  reference: z.string().trim().max(120).optional(),
})

export default function RegistrationActionsPage() {
  const { session } = useSession()
  const [actions, setActions] = React.useState<Action[]>([])
  const [registrations, setRegistrations] = React.useState<Array<{ id: string; registrationNumber: string | null; person: { fullName: string } }>>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState({ registrationId: "", action: "RENEW" as const, disposition: "GRANTED" as const, reason: "", reference: "" })
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("person:read"))
  const canWrite = Boolean(session?.permissions.includes("person:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)

    void (async () => {
    const [src0, src1] = await Promise.all([
      loadSource<Record<string, unknown>>("/api/registration-actions"),
      loadSource<Record<string, unknown>>("/api/registrations"),
    ])

    if (!active) return

    const problems: string[] = []
    if (src0.ok) setActions((src0.data as Record<string, unknown>)["actions"] as Parameters<typeof setActions>[0])
    else problems.push(explainRefusal("actions", src0.status))
    if (src1.ok) setRegistrations((src1.data as Record<string, unknown>)["registrations"] as Parameters<typeof setRegistrations>[0])
    else problems.push(explainRefusal("registrations", src1.status))

    setError(summariseFailures(problems))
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
      const res = await fetch("/api/registration-actions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...parsed.data, reason: parsed.data.reason || undefined, reference: parsed.data.reference || undefined }) })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to record action")
      setOpen(false)
      setForm({ registrationId: "", action: "RENEW", disposition: "GRANTED", reason: "", reference: "" })
      setReloadKey((k) => k + 1)
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to record action") } finally { setSaving(false) }
  }

  const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Registration"
        title="Registration actions"
        description="The dated lifecycle of a registration: renewals, releases, NOCs, objections, holds, suspensions and appeals."
        actions={canWrite && <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Record action</Button>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {actions.length === 0 ? (
              <EmptyState icon={<History className="h-8 w-8" />} title="No actions yet" description={canWrite ? "Record the first renewal, NOC or appeal." : "No actions have been recorded."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Player</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Disposition</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead className="text-right">Recorded</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {actions.map((a) => {
                    const d = DISPOSITION_LABEL[a.disposition] ?? { label: a.disposition, variant: "info" as const }
                    return (
                      <TableRow key={a.id}>
                        <TableCell className="font-medium">{a.registration?.person?.fullName ?? "—"}</TableCell>
                        <TableCell><Badge variant="purple">{ACTION_LABEL[a.action] ?? a.action}</Badge></TableCell>
                        <TableCell><Badge variant={d.variant}>{d.label}</Badge></TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">{a.reference ?? "—"}</TableCell>
                        <TableCell className="text-right text-muted-foreground">{formatDateTime(a.actedAt)}</TableCell>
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
            <DialogTitle>Record action</DialogTitle>
            <DialogDescription>Record a renewal, NOC, objection, hold, suspension or appeal on a registration.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label>Registration</Label>
              <select value={form.registrationId} onChange={(e) => setForm({ ...form, registrationId: e.target.value })} className={selectClass}>
                <option value="">Select a registration…</option>
                {registrations.map((r) => <option key={r.id} value={r.id}>{r.person.fullName}{r.registrationNumber ? ` · ${r.registrationNumber}` : ""}</option>)}
              </select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Action</Label>
                <select value={form.action} onChange={(e) => setForm({ ...form, action: e.target.value as typeof form.action })} className={selectClass}>
                  {Object.entries(ACTION_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>Decision</Label>
                <select value={form.disposition} onChange={(e) => setForm({ ...form, disposition: e.target.value as typeof form.disposition })} className={selectClass}>
                  <option value="PENDING">Pending</option>
                  <option value="GRANTED">Granted</option>
                  <option value="REFUSED">Refused</option>
                </select>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Reference</Label>
                <Input value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} placeholder="NOC-2026-0042" />
              </div>
              <div className="space-y-2">
                <Label>Reason</Label>
                <Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Reason for this action" />
              </div>
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Recording…" : "Record action"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
