"use client"

import * as React from "react"
import { Plus, Calendar, Users, Wallet, X } from "lucide-react"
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
import { OptionSelect, type PickOption } from "@/components/pickers/person-picker"

interface ParticipantSummary { id: string; capacity: string; attendance: string }
interface ResourceSummary { id: string; kind: string; cost: string | number | null }
interface ActivityRow {
  id: string
  kind: string
  name: string
  status: string
  startsOn: string
  endsOn: string | null
  budgetSanctioned: string | null
  orgUnit: { id: string; name: string } | null
  venue: { id: string; name: string } | null
  season: { id: string; name: string } | null
  participants: ParticipantSummary[]
  resources: ResourceSummary[]
}

interface Impact extends ActivityRow {
  completionReport: string | null
  summary: {
    participants: number
    byCapacity: Record<string, number>
    attended: number
    committedCost: number
  }
}

const KINDS = ["CAMP", "TRIAL", "TOURNAMENT", "TOUR", "TRAINING", "OTHER"]
const STATUS_TONE: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  PLANNED: "secondary",
  APPROVED: "default",
  IN_PROGRESS: "default",
  COMPLETED: "outline",
  CANCELLED: "destructive",
  POSTPONED: "secondary",
}

const scheduleSchema = z.object({
  kind: z.enum(KINDS as [string, ...string[]]),
  name: z.string().trim().min(3, "Give the activity a name"),
  startsOn: z.string().min(1, "A start date is required"),
  endsOn: z.string().optional(),
  venueId: z.string().trim().optional(),
})

const money = (value: string | number | null | undefined): string => {
  const amount = Number(value ?? 0)
  return Number.isFinite(amount) ? `₹${amount.toLocaleString("en-IN")}` : "—"
}

export default function ActivitiesPage() {
  const { session } = useSession()
  const canWrite = Boolean(session?.permissions.includes("org:write"))

  const [activities, setActivities] = React.useState<ActivityRow[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const [creating, setCreating] = React.useState(false)
  const [form, setForm] = React.useState({ kind: "CAMP", name: "", startsOn: "", endsOn: "", venueId: "" })
  const [venues, setVenues] = React.useState<PickOption[]>([])
  const [formError, setFormError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)

  const [openId, setOpenId] = React.useState<string | null>(null)
  const [impact, setImpact] = React.useState<Impact | null>(null)
  const [impactLoading, setImpactLoading] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch("/api/activities", { cache: "no-store" })
      const body = await response.json()
      if (!response.ok || !body.success) throw new Error(body.error ?? "Could not load activities")
      setActivities(body.activities as ActivityRow[])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load activities")
    } finally {
      setLoading(false)
    }
  }, [])

  // Venues are loaded once so the field offers names rather than an identifier.
  React.useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const response = await fetch("/api/venues", { cache: "no-store" })
        const body = await response.json()
        if (cancelled || !response.ok || !body.success) return
        setVenues((body.venues as Array<{ id: string; name: string }>)
          .map((venue) => ({ id: venue.id, label: venue.name })))
      } catch {
        // An empty list leaves the field on "No venue", which is a valid choice.
      }
    })()
    return () => { cancelled = true }
  }, [])

  React.useEffect(() => { void load() }, [load])

  const openDetail = React.useCallback(async (id: string) => {
    setOpenId(id)
    setImpactLoading(true)
    try {
      const response = await fetch(`/api/activities/${id}`, { cache: "no-store" })
      const body = await response.json()
      if (!response.ok || !body.success) throw new Error(body.error ?? "Could not load the activity")
      setImpact(body.activity as Impact)
    } catch {
      setImpact(null)
    } finally {
      setImpactLoading(false)
    }
  }, [])

  async function create(event: React.FormEvent) {
    event.preventDefault()
    const parsed = scheduleSchema.safeParse(form)
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Check the details")
      return
    }
    setSaving(true)
    setFormError(null)
    try {
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: parsed.data.kind,
          name: parsed.data.name,
          startsOn: parsed.data.startsOn,
          ...(parsed.data.endsOn ? { endsOn: parsed.data.endsOn } : {}),
          ...(parsed.data.venueId ? { venueId: parsed.data.venueId } : {}),
        }),
      })
      const body = await response.json()
      if (!response.ok || !body.success) throw new Error(body.error ?? "Could not schedule the activity")
      setCreating(false)
      setForm({ kind: "CAMP", name: "", startsOn: "", endsOn: "", venueId: "" })
      await load()
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Could not schedule the activity")
    } finally {
      setSaving(false)
    }
  }

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket"
        title="Activities"
        description="Camps, trials, tournaments and tours — with the people, resources and cost committed to each."
        onRefresh={load}
        actions={canWrite ? (
          <Button onClick={() => setCreating(true)}>
            <Plus className="mr-2 h-4 w-4" />
            Schedule
          </Button>
        ) : undefined}
      />

      <DataState loading={loading} error={error} onRetry={load} skeleton={<Card><TableSkeleton /></Card>}>
        {activities.length === 0 ? (
          <EmptyState
            icon={<Calendar className="h-8 w-8" />}
            title="No activities yet"
            description="An activity carries its participants, committed resources and completion report, so the relationships survive the event."
          />
        ) : (
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Activity</TableHead>
                    <TableHead>Kind</TableHead>
                    <TableHead>From</TableHead>
                    <TableHead>Unit</TableHead>
                    <TableHead>People</TableHead>
                    <TableHead>Committed</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {activities.map((activity) => {
                    const committed = activity.resources.reduce((total, resource) => total + Number(resource.cost ?? 0), 0)
                    return (
                      <TableRow
                        key={activity.id}
                        className="cursor-pointer"
                        onClick={() => void openDetail(activity.id)}
                      >
                        <TableCell className="font-medium">{activity.name}</TableCell>
                        <TableCell className="text-muted-foreground">{activity.kind}</TableCell>
                        <TableCell>{formatDate(activity.startsOn)}</TableCell>
                        <TableCell>{activity.orgUnit?.name ?? activity.venue?.name ?? "—"}</TableCell>
                        <TableCell>{activity.participants.length}</TableCell>
                        <TableCell>{money(committed)}</TableCell>
                        <TableCell>
                          <Badge variant={STATUS_TONE[activity.status] ?? "secondary"}>{activity.status}</Badge>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </DataState>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Schedule an activity</DialogTitle>
            <DialogDescription>
              It starts as planned. Approving it, adding people and committing resources are separate steps.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={create} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="kind">Kind</Label>
              <select
                id="kind"
                value={form.kind}
                onChange={(event) => setForm({ ...form, kind: event.target.value })}
                className="flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm"
              >
                {KINDS.map((kind) => <option key={kind} value={kind}>{kind}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input id="name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="South District Camp" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="startsOn">Starts</Label>
                <Input id="startsOn" type="date" value={form.startsOn} onChange={(event) => setForm({ ...form, startsOn: event.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="endsOn">Ends</Label>
                <Input id="endsOn" type="date" value={form.endsOn} onChange={(event) => setForm({ ...form, endsOn: event.target.value })} />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="venueId">Venue</Label>
              <OptionSelect
                value={form.venueId}
                onChange={(id) => setForm({ ...form, venueId: id })}
                options={venues}
                placeholder="No venue (optional)"
                emptyLabel="No venues recorded yet."
              />
            </div>
            {formError ? <p className="text-sm text-destructive">{formError}</p> : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCreating(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Scheduling…" : "Schedule"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={openId !== null} onOpenChange={(open) => { if (!open) { setOpenId(null); setImpact(null) } }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {impact?.name ?? "Activity"}
              {impact ? <Badge variant={STATUS_TONE[impact.status] ?? "secondary"}>{impact.status}</Badge> : null}
            </DialogTitle>
            <DialogDescription>
              What this activity involves. Read this before moving a date or cancelling — it is what the change would touch.
            </DialogDescription>
          </DialogHeader>

          {impactLoading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : impact ? (
            <div className="space-y-5">
              <div className="grid grid-cols-3 gap-3">
                <Card><CardContent className="p-4">
                  <div className="flex items-center gap-2 text-muted-foreground text-xs"><Users className="h-3.5 w-3.5" />Participants</div>
                  <div className="mt-1 text-2xl font-semibold">{impact.summary.participants}</div>
                  <div className="text-xs text-muted-foreground">{impact.summary.attended} attended</div>
                </CardContent></Card>
                <Card><CardContent className="p-4">
                  <div className="flex items-center gap-2 text-muted-foreground text-xs"><Wallet className="h-3.5 w-3.5" />Committed</div>
                  <div className="mt-1 text-2xl font-semibold">{money(impact.summary.committedCost)}</div>
                  <div className="text-xs text-muted-foreground">across {impact.resources.length} commitments</div>
                </CardContent></Card>
                <Card><CardContent className="p-4">
                  <div className="text-muted-foreground text-xs">Sanctioned</div>
                  <div className="mt-1 text-2xl font-semibold">{money(impact.budgetSanctioned)}</div>
                </CardContent></Card>
              </div>

              {impact.completionReport ? (
                <div>
                  <h3 className="text-sm font-semibold">Completion report</h3>
                  <p className="mt-1 text-sm text-muted-foreground whitespace-pre-wrap">{impact.completionReport}</p>
                </div>
              ) : null}

              {impact.resources.length > 0 ? (
                <div>
                  <h3 className="text-sm font-semibold">Committed resources</h3>
                  <ul className="mt-2 space-y-1 text-sm">
                    {impact.resources.map((resource) => (
                      <li key={resource.id} className="flex justify-between">
                        <span>{resource.kind}</span>
                        <span className="text-muted-foreground">{money(resource.cost)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {Object.keys(impact.summary.byCapacity).length > 0 ? (
                <div>
                  <h3 className="text-sm font-semibold">By capacity</h3>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {Object.entries(impact.summary.byCapacity).map(([capacity, count]) => (
                      <Badge key={capacity} variant="outline">{capacity} · {count}</Badge>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-destructive">Could not load this activity.</p>
          )}

          <div className="flex justify-end pt-2">
            <Button variant="outline" onClick={() => { setOpenId(null); setImpact(null) }}>
              <X className="mr-2 h-4 w-4" />Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}