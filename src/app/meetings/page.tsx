"use client"

import * as React from "react"
import { Plus, Gavel, ListChecks, X } from "lucide-react"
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { formatDate } from "@/lib/utils"
import { MeetingDetail } from "@/components/governance/meeting-detail"

interface PersonRef { id: string; fullName: string }
interface DecisionRef {
  id: string
  disposition: string
  resolution: string
  conditions: string | null
  resolutionReference: string | null
  agendaItemId: string | null
  takenOn: string
}
interface AgendaRow {
  id: string
  position: number
  title: string
  purpose: string
  matter: string | null
  outcome: string
  decisions: DecisionRef[]
}
interface ActionRow { id: string; title: string; status: string; dueOn: string | null; closureNote: string | null; owner: PersonRef | null }
interface AttendeeRow { id: string; capacity: string; attendance: string; conflictDeclared: string | null; person: PersonRef }

export interface Meeting {
  id: string
  kind: string
  title: string
  reference: string | null
  heldOn: string | null
  venue: string | null
  status: string
  minutes: string | null
  adoptedOn: string | null
  uncertainty: string | null
  orgUnit: { id: string; name: string } | null
  agendaItems: AgendaRow[]
  decisions: DecisionRef[]
  actions: ActionRow[]
  attendees: AttendeeRow[]
}

interface OpenAction extends ActionRow {
  meeting: { id: string; title: string; heldOn: string | null; reference: string | null }
}

export const MEETING_KINDS = ["APEX_COUNCIL", "EXECUTIVE", "COMMITTEE", "SUB_COMMITTEE", "OTHER"]
export const MEETING_STATUSES = ["SCHEDULED", "MINUTES_DRAFTED", "MINUTES_ADOPTED", "CANCELLED"]

export const STATUS_TONE: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  SCHEDULED: "secondary",
  MINUTES_DRAFTED: "outline",
  MINUTES_ADOPTED: "default",
  CANCELLED: "destructive",
}

export const DISPOSITION_TONE: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  APPROVED: "default",
  REJECTED: "destructive",
  DEFERRED: "secondary",
  NOTED: "outline",
}

export const ACTION_TONE: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  OPEN: "secondary",
  IN_PROGRESS: "default",
  DONE: "outline",
  CANCELLED: "destructive",
}

export const conveneSchema = z.object({
  kind: z.enum(MEETING_KINDS as [string, ...string[]]),
  title: z.string().trim().min(3, "Give the meeting a title"),
  heldOn: z.string().optional(),
  venue: z.string().trim().optional(),
  reference: z.string().trim().optional(),
})

export const decisionSchema = z.object({
  resolution: z.string().trim().min(10, "A resolution needs at least a sentence"),
  disposition: z.enum(["APPROVED", "REJECTED", "DEFERRED", "NOTED"]),
  resolutionReference: z.string().trim().optional(),
})

export const actionSchema = z.object({
  title: z.string().trim().min(5, "Say what has to happen"),
  ownerId: z.string().trim().optional(),
  dueOn: z.string().optional(),
})

export const closeSchema = z.object({
  status: z.enum(["DONE", "CANCELLED"]),
  closureNote: z.string().trim().min(3, "Record what was done before closing"),
})

const openApi = async <T,>(url: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(url, { cache: "no-store", ...init })
  const body = await response.json()
  if (!response.ok || !body.success) throw new Error(body.error ?? "The request failed")
  return body as T
}

export default function MeetingsPage() {
  const { session } = useSession()
  const canWrite = Boolean(session?.permissions.includes("org:write"))

  const [tab, setTab] = React.useState("meetings")
  const [meetings, setMeetings] = React.useState<Meeting[]>([])
  const [openActions, setOpenActions] = React.useState<OpenAction[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const [creating, setCreating] = React.useState(false)
  const [form, setForm] = React.useState({ kind: "APEX_COUNCIL", title: "", heldOn: "", venue: "", reference: "" })
  const [formError, setFormError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)

  const [openId, setOpenId] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [listed, outstanding] = await Promise.all([
        openApi<{ meetings: Meeting[] }>("/api/meetings"),
        openApi<{ actions: OpenAction[] }>("/api/meetings/open-actions"),
      ])
      setMeetings(listed.meetings)
      setOpenActions(outstanding.actions)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load meetings")
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { void load() }, [load])

  async function convene(event: React.FormEvent) {
    event.preventDefault()
    const parsed = conveneSchema.safeParse(form)
    if (!parsed.success) { setFormError(parsed.error.issues[0]?.message ?? "Check the details"); return }
    setSaving(true)
    setFormError(null)
    try {
      await openApi("/api/meetings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: parsed.data.kind,
          title: parsed.data.title,
          ...(parsed.data.heldOn ? { heldOn: parsed.data.heldOn } : {}),
          ...(parsed.data.venue ? { venue: parsed.data.venue } : {}),
          ...(parsed.data.reference ? { reference: parsed.data.reference } : {}),
        }),
      })
      setCreating(false)
      setForm({ kind: "APEX_COUNCIL", title: "", heldOn: "", venue: "", reference: "" })
      await load()
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Could not convene the meeting")
    } finally {
      setSaving(false)
    }
  }

  const current = React.useMemo(
    () => meetings.find((meeting) => meeting.id === openId) ?? null,
    [meetings, openId],
  )

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Governance"
        title="Meetings & decisions"
        description="The record of what the association decided, by whom, and what it still owes. A decision is never edited — it is superseded, so the file shows both."
        onRefresh={load}
        actions={canWrite ? (
          <Button onClick={() => setCreating(true)}>
            <Plus className="mr-2 h-4 w-4" />
            Convene
          </Button>
        ) : undefined}
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="meetings">Meetings</TabsTrigger>
          <TabsTrigger value="actions">
            Open actions
            {openActions.length > 0 ? <Badge variant="secondary" className="ml-2">{openActions.length}</Badge> : null}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="meetings">
          <DataState loading={loading} error={error} onRetry={load} skeleton={<Card><TableSkeleton /></Card>}>
            {meetings.length === 0 ? (
              <EmptyState
                icon={<Gavel className="h-8 w-8" />}
                title="No meetings recorded"
                description="Convene the first sitting. Minutes are drafted and adopted as separate acts, so an unadopted draft is never mistaken for authority."
              />
            ) : (
              <Card>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Meeting</TableHead>
                        <TableHead>Kind</TableHead>
                        <TableHead>Held</TableHead>
                        <TableHead>Agenda</TableHead>
                        <TableHead>Decisions</TableHead>
                        <TableHead>Open actions</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {meetings.map((meeting) => {
                        const outstanding = meeting.actions.filter((a) => a.status === "OPEN" || a.status === "IN_PROGRESS").length
                        return (
                          <TableRow key={meeting.id} className="cursor-pointer" onClick={() => setOpenId(meeting.id)}>
                            <TableCell className="font-medium">
                              {meeting.title}
                              {meeting.reference ? <span className="ml-2 text-xs text-muted-foreground">{meeting.reference}</span> : null}
                            </TableCell>
                            <TableCell className="text-muted-foreground">{meeting.kind}</TableCell>
                            <TableCell>{meeting.heldOn ? formatDate(meeting.heldOn) : "—"}</TableCell>
                            <TableCell>{meeting.agendaItems.length}</TableCell>
                            <TableCell>{meeting.decisions.length}</TableCell>
                            <TableCell>{outstanding > 0 ? <Badge variant="outline">{outstanding}</Badge> : "—"}</TableCell>
                            <TableCell>
                              <Badge variant={STATUS_TONE[meeting.status] ?? "secondary"}>{meeting.status}</Badge>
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
        </TabsContent>

        <TabsContent value="actions">
          {openActions.length === 0 ? (
            <EmptyState
              icon={<ListChecks className="h-8 w-8" />}
              title="Nothing outstanding"
              description="Every action recorded against every meeting has been closed. This list is what a new office holder reads on arriving."
            />
          ) : (
            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Action</TableHead>
                      <TableHead>From</TableHead>
                      <TableHead>Responsible</TableHead>
                      <TableHead>Due</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {openActions.map((action) => {
                      const overdue = action.dueOn ? new Date(action.dueOn).getTime() < Date.now() : false
                      return (
                        <TableRow key={action.id} className="cursor-pointer" onClick={() => setOpenId(action.meeting.id)}>
                          <TableCell className="font-medium">{action.title}</TableCell>
                          <TableCell className="text-muted-foreground">
                            {action.meeting.title}
                            {action.meeting.heldOn ? <span className="ml-2 text-xs">· {formatDate(action.meeting.heldOn)}</span> : null}
                          </TableCell>
                          <TableCell>{action.owner?.fullName ?? <span className="text-destructive">Unassigned</span>}</TableCell>
                          <TableCell>
                            {action.dueOn ? (
                              <span className={overdue ? "text-destructive font-medium" : undefined}>{formatDate(action.dueOn)}</span>
                            ) : "—"}
                          </TableCell>
                          <TableCell><Badge variant={ACTION_TONE[action.status] ?? "secondary"}>{action.status}</Badge></TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Convene a meeting</DialogTitle>
            <DialogDescription>
              It starts as scheduled. Recording decisions, drafting minutes and adopting them are separate acts.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={convene} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="kind">Kind</Label>
              <select
                id="kind"
                value={form.kind}
                onChange={(event) => setForm({ ...form, kind: event.target.value })}
                className="flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm"
              >
                {MEETING_KINDS.map((kind) => <option key={kind} value={kind}>{kind}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="title">Title</Label>
              <Input id="title" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Apex Council — March 2026" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="heldOn">Held on</Label>
                <Input id="heldOn" type="date" value={form.heldOn} onChange={(event) => setForm({ ...form, heldOn: event.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="reference">Reference</Label>
                <Input id="reference" value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} placeholder="AC/2026/04" />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="venue">Venue</Label>
              <Input id="venue" value={form.venue} onChange={(event) => setForm({ ...form, venue: event.target.value })} placeholder="Optional" />
            </div>
            {formError ? <p className="text-sm text-destructive">{formError}</p> : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCreating(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Convening…" : "Convene"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={openId !== null} onOpenChange={(open) => { if (!open) setOpenId(null) }}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {current?.title ?? "Meeting"}
              {current ? <Badge variant={STATUS_TONE[current.status] ?? "secondary"}>{current.status}</Badge> : null}
            </DialogTitle>
            <DialogDescription>
              The full file: agenda, decisions, actions and who attended.
            </DialogDescription>
          </DialogHeader>
          {current ? <MeetingDetail meeting={current} onChanged={load} canWrite={canWrite} /> : null}
          <div className="flex justify-end pt-2">
            <Button variant="outline" onClick={() => setOpenId(null)}>
              <X className="mr-2 h-4 w-4" />Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}