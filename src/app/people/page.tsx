"use client"

import * as React from "react"
import { Plus, Users, Landmark, MapPin } from "lucide-react"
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
import { OptionSelect, PersonPicker, type PickOption } from "@/components/pickers/person-picker"

interface PersonRef { id: string; fullName: string }
interface UnitRef { id: string; name: string; kind: string }
interface Membership {
  id: string
  role: string
  status: string
  position: string | null
  startsOn: string
  endsOn: string | null
  person: PersonRef
  orgUnit: UnitRef
}

const TABS = [
  { key: "APEX_MEMBER", label: "Apex members", icon: Landmark },
  { key: "DISTRICT_MEMBER", label: "District members", icon: MapPin },
] as const

const STATUS_TONE: Record<string, "default" | "secondary" | "destructive"> = {
  ACTIVE: "default",
  ENDED: "secondary",
  SUSPENDED: "destructive",
}

const membershipFormSchema = z.object({
  personId: z.string().min(1, "Choose a person"),
  orgUnitId: z.string().min(1, "Choose a unit"),
  position: z.string().trim().max(120).optional(),
  startsOn: z.string().min(1, "A start date is required"),
})

export default function PeoplePage() {
  const { session } = useSession()
  const canWrite = Boolean(session?.permissions.includes("org:write"))

  const [tab, setTab] = React.useState<(typeof TABS)[number]["key"]>("APEX_MEMBER")
  const [memberships, setMemberships] = React.useState<Membership[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState({ personId: "", orgUnitId: "", position: "", startsOn: "" })
  const [units, setUnits] = React.useState<PickOption[]>([])
  const [formError, setFormError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch(`/api/memberships?role=${tab}`, { cache: "no-store" })
      const body = await response.json()
      if (!response.ok || !body.success) throw new Error(body.error ?? "Memberships could not be loaded.")
      setMemberships(body.memberships as Membership[])
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Memberships could not be loaded. Check your connection and try again, or sign in and back in if this continues.",
      )
    } finally {
      setLoading(false)
    }
  }, [tab])

  // Units are loaded once for the picker: a form must offer names, not ask for an identifier.
  React.useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const response = await fetch("/api/org-units", { cache: "no-store" })
        const body = await response.json()
        if (cancelled || !response.ok || !body.success) return
        setUnits((body.units as Array<{ id: string; name: string; kind: string }>)
          .map((unit) => ({ id: unit.id, label: `${unit.name} (${unit.kind})` })))
      } catch {
        // A picker that fails to load its list leaves the field empty, which the form then
        // refuses. That is a better failure than silently offering an identifier box.
      }
    })()
    return () => { cancelled = true }
  }, [])

  React.useEffect(() => { void load() }, [load])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    const parsed = membershipFormSchema.safeParse(form)
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Check the details")
      return
    }
    setSaving(true)
    setFormError(null)
    try {
      const response = await fetch("/api/memberships", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          personId: parsed.data.personId,
          orgUnitId: parsed.data.orgUnitId,
          role: tab,
          startsOn: parsed.data.startsOn,
          position: parsed.data.position || undefined,
        }),
      })
      const body = await response.json()
      if (!response.ok || !body.success) throw new Error(body.error ?? "Could not record the membership")
      setOpen(false)
      setForm({ personId: "", orgUnitId: "", position: "", startsOn: "" })
      await load()
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Could not record the membership")
    } finally {
      setSaving(false)
    }
  }

  const activeTab = TABS.find((entry) => entry.key === tab)!

  return (
    <MainLayout>
      <PageHeader
        eyebrow="People"
        title="People register"
        description="Who represents the association, in which capacity, and from when."
        onRefresh={load}
        actions={canWrite ? (
          <Button onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Record membership
          </Button>
        ) : undefined}
      />

      <div className="flex gap-2 mb-4">
        {TABS.map((entry) => (
          <Button
            key={entry.key}
            variant={tab === entry.key ? "default" : "outline"}
            size="sm"
            onClick={() => setTab(entry.key)}
          >
            <entry.icon className="h-4 w-4 mr-2" />
            {entry.label}
          </Button>
        ))}
        <Button variant="outline" size="sm" onClick={() => { window.location.href = "/officials" }}>
          Officials &amp; staff
        </Button>
        <Button variant="outline" size="sm" onClick={() => { window.location.href = "/selection/people" }}>
          Players
        </Button>
      </div>

      <DataState loading={loading} error={error} onRetry={load} skeleton={<Card><TableSkeleton /></Card>}>
        {memberships.length === 0 ? (
          <EmptyState
            icon={<Users className="h-8 w-8" />}
            title={`No ${activeTab.label.toLowerCase()} recorded`}
            description="A membership is a dated term with a unit. Ending one keeps the record, so the history of who represented what stays intact."
          />
        ) : (
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Person</TableHead>
                    <TableHead>Unit</TableHead>
                    <TableHead>Position</TableHead>
                    <TableHead>From</TableHead>
                    <TableHead>Until</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {memberships.map((membership) => (
                    <TableRow key={membership.id}>
                      <TableCell className="font-medium">{membership.person.fullName}</TableCell>
                      <TableCell>{membership.orgUnit.name}</TableCell>
                      <TableCell className="text-muted-foreground">{membership.position ?? "—"}</TableCell>
                      <TableCell>{formatDate(membership.startsOn)}</TableCell>
                      <TableCell>{membership.endsOn ? formatDate(membership.endsOn) : "—"}</TableCell>
                      <TableCell>
                        <Badge variant={STATUS_TONE[membership.status] ?? "secondary"}>{membership.status}</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </DataState>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record a {activeTab.label.replace(/s$/, "").toLowerCase()}</DialogTitle>
            <DialogDescription>
              The person and the unit must both belong to your workspace. A term cannot end before it starts.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="personId">Person</Label>
              <PersonPicker
                value={form.personId}
                onChange={(id) => setForm({ ...form, personId: id })}
                placeholder="Search for a person by name"
                invalid={Boolean(formError) && !form.personId}
              />
              <p className="text-xs text-muted-foreground">
                Searching by name. If they are not listed, add them to the register first.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="orgUnitId">Unit</Label>
              <OptionSelect
                value={form.orgUnitId}
                onChange={(id) => setForm({ ...form, orgUnitId: id })}
                options={units}
                placeholder="Choose a unit"
                emptyLabel="No units yet — add one under Structure first."
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="position">Position</Label>
              <Input id="position" value={form.position} onChange={(event) => setForm({ ...form, position: event.target.value })} placeholder="Optional" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="startsOn">Term starts</Label>
              <Input id="startsOn" type="date" value={form.startsOn} onChange={(event) => setForm({ ...form, startsOn: event.target.value })} />
            </div>
            {formError ? <p className="text-sm text-destructive">{formError}</p> : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Recording…" : "Record"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}