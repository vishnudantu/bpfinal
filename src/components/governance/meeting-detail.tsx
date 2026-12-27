"use client"

import * as React from "react"
import { Gavel, Users, FileText, Plus, CheckCircle2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { formatDate } from "@/lib/utils"
import {
  ACTION_TONE, DISPOSITION_TONE, actionSchema, closeSchema, decisionSchema,
  type Meeting,
} from "@/app/meetings/page"

interface MeetingDetailProps {
  meeting: Meeting
  onChanged: () => Promise<void>
  canWrite: boolean
}

type Panel = "decision" | "action" | "close" | null

const post = async (url: string, payload: unknown): Promise<void> => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  })
  const body = await response.json()
  if (!response.ok || !body.success) throw new Error(body.error ?? "The request failed")
}

const patch = async (url: string, payload: unknown): Promise<void> => {
  const response = await fetch(url, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  })
  const body = await response.json()
  if (!response.ok || !body.success) throw new Error(body.error ?? "The request failed")
}

export function MeetingDetail({ meeting, onChanged, canWrite }: MeetingDetailProps) {
  const [panel, setPanel] = React.useState<Panel>(null)
  const [closingId, setClosingId] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [failure, setFailure] = React.useState<string | null>(null)

  const [resolution, setResolution] = React.useState("")
  const [disposition, setDisposition] = React.useState("APPROVED")
  const [resolutionRef, setResolutionRef] = React.useState("")

  const [actionTitle, setActionTitle] = React.useState("")
  const [actionOwner, setActionOwner] = React.useState("")
  const [actionDue, setActionDue] = React.useState("")

  const [closureStatus, setClosureStatus] = React.useState("DONE")
  const [closureNote, setClosureNote] = React.useState("")

  const people = React.useMemo(() => {
    const seen = new Map<string, string>()
    for (const attendee of meeting.attendees) seen.set(attendee.person.id, attendee.person.fullName)
    for (const action of meeting.actions) if (action.owner) seen.set(action.owner.id, action.owner.fullName)
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [meeting])

  const reset = (): void => {
    setPanel(null)
    setClosingId(null)
    setFailure(null)
    setResolution(""); setDisposition("APPROVED"); setResolutionRef("")
    setActionTitle(""); setActionOwner(""); setActionDue("")
    setClosureStatus("DONE"); setClosureNote("")
  }

  async function run(work: () => Promise<void>): Promise<void> {
    setBusy(true)
    setFailure(null)
    try {
      await work()
      reset()
      await onChanged()
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "The request failed")
    } finally {
      setBusy(false)
    }
  }

  const submitDecision = (event: React.FormEvent): void => {
    event.preventDefault()
    const parsed = decisionSchema.safeParse({ resolution, disposition, resolutionReference: resolutionRef })
    if (!parsed.success) { setFailure(parsed.error.issues[0]?.message ?? "Check the details"); return }
    void run(() => post(`/api/meetings/${meeting.id}/decisions`, {
      resolution: parsed.data.resolution,
      disposition: parsed.data.disposition,
      ...(parsed.data.resolutionReference ? { resolutionReference: parsed.data.resolutionReference } : {}),
    }))
  }

  const submitAction = (event: React.FormEvent): void => {
    event.preventDefault()
    const parsed = actionSchema.safeParse({ title: actionTitle, ownerId: actionOwner, dueOn: actionDue })
    if (!parsed.success) { setFailure(parsed.error.issues[0]?.message ?? "Check the details"); return }
    void run(() => post(`/api/meetings/${meeting.id}/actions`, {
      title: parsed.data.title,
      ...(parsed.data.ownerId ? { ownerId: parsed.data.ownerId } : {}),
      ...(parsed.data.dueOn ? { dueOn: parsed.data.dueOn } : {}),
    }))
  }

  const submitClosure = (event: React.FormEvent): void => {
    event.preventDefault()
    const parsed = closeSchema.safeParse({ status: closureStatus, closureNote })
    if (!parsed.success) { setFailure(parsed.error.issues[0]?.message ?? "Check the details"); return }
    void run(() => patch(`/api/meetings/${meeting.id}/actions/${closingId}`, {
      status: parsed.data.status, closureNote: parsed.data.closureNote,
    }))
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-3 gap-3">
        <Card><CardContent className="p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground"><FileText className="h-3.5 w-3.5" />Agenda</div>
          <div className="mt-1 text-2xl font-semibold">{meeting.agendaItems.length}</div>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground"><Gavel className="h-3.5 w-3.5" />Decisions</div>
          <div className="mt-1 text-2xl font-semibold">{meeting.decisions.length}</div>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground"><Users className="h-3.5 w-3.5" />Attended</div>
          <div className="mt-1 text-2xl font-semibold">
            {meeting.attendees.filter((a) => a.attendance === "PRESENT").length}
          </div>
          <div className="text-xs text-muted-foreground">of {meeting.attendees.length} recorded</div>
        </CardContent></Card>
      </div>

      {meeting.uncertainty ? (
        <Card className="border-amber-500/40"><CardContent className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-500">
            Recorded uncertainty
          </p>
          <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{meeting.uncertainty}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            Kept deliberately. A date or approval that is not certain is more useful stated than smoothed over.
          </p>
        </CardContent></Card>
      ) : null}

      {meeting.agendaItems.length > 0 ? (
        <section>
          <h3 className="text-sm font-semibold">Agenda</h3>
          <ol className="mt-2 space-y-2">
            {meeting.agendaItems.map((item) => (
              <li key={item.id} className="flex items-start gap-3 rounded-md border p-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">
                  {item.position}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{item.title}</span>
                    <Badge variant="outline">{item.purpose}</Badge>
                    {item.outcome !== "PENDING" ? <Badge variant="secondary">{item.outcome}</Badge> : null}
                  </div>
                  {item.decisions.length > 0 ? (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {item.decisions.map((decision) => (
                        <Badge key={decision.id} variant={DISPOSITION_TONE[decision.disposition] ?? "secondary"}>
                          {decision.disposition}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {meeting.decisions.length > 0 ? (
        <section>
          <h3 className="text-sm font-semibold">Decisions</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Immutable. A decision that changes is superseded by a new one, never edited.
          </p>
          <ul className="mt-2 space-y-2">
            {meeting.decisions.map((decision) => (
              <li key={decision.id} className="rounded-md border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={DISPOSITION_TONE[decision.disposition] ?? "secondary"}>{decision.disposition}</Badge>
                  {decision.resolutionReference ? (
                    <span className="font-mono text-xs text-muted-foreground">{decision.resolutionReference}</span>
                  ) : null}
                  <span className="text-xs text-muted-foreground">{formatDate(decision.takenOn)}</span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm">{decision.resolution}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Actions</h3>
          {canWrite ? (
            <Button size="sm" variant="outline" onClick={() => { reset(); setPanel("action") }}>
              <Plus className="mr-1 h-3.5 w-3.5" />Assign
            </Button>
          ) : null}
        </div>
        {meeting.actions.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">None recorded.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {meeting.actions.map((action) => {
              const closed = action.status === "DONE" || action.status === "CANCELLED"
              const overdue = !closed && action.dueOn ? new Date(action.dueOn).getTime() < Date.now() : false
              return (
                <li key={action.id} className="rounded-md border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium">{action.title}</span>
                    <div className="flex items-center gap-2">
                      <Badge variant={ACTION_TONE[action.status] ?? "secondary"}>{action.status}</Badge>
                      {canWrite && !closed ? (
                        <Button size="sm" variant="ghost" onClick={() => { reset(); setClosingId(action.id) }}>
                          <CheckCircle2 className="mr-1 h-3.5 w-3.5" />Close
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>{action.owner?.fullName ?? <span className="text-destructive">Unassigned</span>}</span>
                    {action.dueOn ? (
                      <span className={overdue ? "font-medium text-destructive" : undefined}>
                        Due {formatDate(action.dueOn)}{overdue ? " · overdue" : ""}
                      </span>
                    ) : null}
                  </div>
                  {action.closureNote ? (
                    <p className="mt-2 rounded bg-muted/50 p-2 text-xs">{action.closureNote}</p>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {meeting.attendees.length > 0 ? (
        <section>
          <h3 className="text-sm font-semibold">Attendance</h3>
          <ul className="mt-2 space-y-1">
            {meeting.attendees.map((attendee) => (
              <li key={attendee.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span>{attendee.person.fullName}</span>
                <Badge variant="outline">{attendee.attendance}</Badge>
                {attendee.capacity !== "MEMBER" ? <Badge variant="secondary">{attendee.capacity}</Badge> : null}
                {attendee.conflictDeclared ? (
                  <span className="text-xs text-amber-600 dark:text-amber-500">Conflict declared: {attendee.conflictDeclared}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {meeting.minutes ? (
        <section>
          <h3 className="text-sm font-semibold">Minutes</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {meeting.status === "MINUTES_ADOPTED"
              ? `Adopted${meeting.adoptedOn ? ` on ${formatDate(meeting.adoptedOn)}` : ""}.`
              : "Draft — not yet adopted, and not authority."}
          </p>
          <p className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md border p-3 text-sm">
            {meeting.minutes}
          </p>
        </section>
      ) : null}

      {canWrite ? (
        <Button variant="outline" onClick={() => { reset(); setPanel("decision") }}>
          <Gavel className="mr-2 h-4 w-4" />Record a decision
        </Button>
      ) : null}

      {failure ? <p className="text-sm text-destructive">{failure}</p> : null}

      <Dialog open={panel === "decision"} onOpenChange={(open) => { if (!open) reset() }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record a decision</DialogTitle>
            <DialogDescription>
              It cannot be edited afterwards. If the position changes, record a new decision — the file keeps both.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitDecision} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="resolution">Resolution</Label>
              <Textarea id="resolution" rows={4} value={resolution} onChange={(event) => setResolution(event.target.value)}
                placeholder="That the district receive four sets of practice nets." />
            </div>
            <div className="space-y-2">
              <Label htmlFor="disposition">Disposition</Label>
              <select id="disposition" value={disposition} onChange={(event) => setDisposition(event.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm">
                {["APPROVED", "REJECTED", "DEFERRED", "NOTED"].map((option) => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="resolutionRef">Resolution reference</Label>
              <Input id="resolutionRef" value={resolutionRef} onChange={(event) => setResolutionRef(event.target.value)} placeholder="RES/2026/112" />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={reset}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? "Recording…" : "Record"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={panel === "action"} onOpenChange={(open) => { if (!open) reset() }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign an action</DialogTitle>
            <DialogDescription>
              Name a person, not a role. An action nobody is named against is an action nobody does.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitAction} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="actionTitle">What has to happen</Label>
              <Input id="actionTitle" value={actionTitle} onChange={(event) => setActionTitle(event.target.value)}
                placeholder="Obtain quotations for four sets of nets" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="actionOwner">Responsible</Label>
              <select id="actionOwner" value={actionOwner} onChange={(event) => setActionOwner(event.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm">
                <option value="">Unassigned</option>
                {people.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="actionDue">Due</Label>
              <Input id="actionDue" type="date" value={actionDue} onChange={(event) => setActionDue(event.target.value)} />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={reset}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? "Assigning…" : "Assign"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={closingId !== null} onOpenChange={(open) => { if (!open) reset() }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Close the action</DialogTitle>
            <DialogDescription>
              Say what was actually done. This is the only part of an action a future reader can rely on once
              the person who owned it has left.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitClosure} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="closureStatus">Outcome</Label>
              <select id="closureStatus" value={closureStatus} onChange={(event) => setClosureStatus(event.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm">
                <option value="DONE">Done</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="closureNote">What was done</Label>
              <Textarea id="closureNote" rows={3} value={closureNote} onChange={(event) => setClosureNote(event.target.value)}
                placeholder="Four quotations received and filed." />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={reset}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? "Closing…" : "Close"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}