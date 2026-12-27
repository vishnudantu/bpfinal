import { z } from "zod"

/**
 * Shared types, constants and validation for the governance screens.
 *
 * These live outside page.tsx because the App Router only permits a page module to export page
 * fields — a page cannot also serve as the home of the types its own components need. Keeping
 * them here also keeps the page thin: it composes, it does not define.
 */

export interface PersonRef { id: string; fullName: string }

export interface DecisionRef {
  id: string
  disposition: string
  resolution: string
  conditions: string | null
  resolutionReference: string | null
  agendaItemId: string | null
  takenOn: string
}

export interface AgendaRow {
  id: string
  position: number
  title: string
  purpose: string
  matter: string | null
  outcome: string
  decisions: DecisionRef[]
}

export interface ActionRow {
  id: string
  title: string
  status: string
  dueOn: string | null
  closureNote: string | null
  owner: PersonRef | null
}

export interface AttendeeRow {
  id: string
  capacity: string
  attendance: string
  conflictDeclared: string | null
  person: PersonRef
}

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

export interface OpenAction extends ActionRow {
  meeting: { id: string; title: string; heldOn: string | null; reference: string | null }
}

export const MEETING_KINDS = ["APEX_COUNCIL", "EXECUTIVE", "COMMITTEE", "SUB_COMMITTEE", "OTHER"]
export const MEETING_STATUSES = ["SCHEDULED", "MINUTES_DRAFTED", "MINUTES_ADOPTED", "CANCELLED"]

type Tone = "default" | "secondary" | "destructive" | "outline"

export const STATUS_TONE: Record<string, Tone> = {
  SCHEDULED: "secondary",
  MINUTES_DRAFTED: "outline",
  MINUTES_ADOPTED: "default",
  CANCELLED: "destructive",
}

export const DISPOSITION_TONE: Record<string, Tone> = {
  APPROVED: "default",
  REJECTED: "destructive",
  DEFERRED: "secondary",
  NOTED: "outline",
}

export const ACTION_TONE: Record<string, Tone> = {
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

/** A closed action can no longer be reopened from the screen. */
export const isClosed = (status: string): boolean => status === "DONE" || status === "CANCELLED"

export const isOverdue = (dueOn: string | null, status: string): boolean =>
  !isClosed(status) && Boolean(dueOn) && new Date(dueOn as string).getTime() < Date.now()