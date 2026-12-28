"use client"

import * as React from "react"
import { explainRefusal, loadSource, summariseFailures } from "@/lib/load-sources"
import { Trophy, ArrowRight, Hand } from "lucide-react"
import { useSession } from "@/hooks/use-session"
import { MainLayout } from "@/components/layout/main-layout"
import { PageHeader } from "@/components/operations/page-header"
import { DataState, EmptyState, TableSkeleton } from "@/components/operations/data-state"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { formatDateTime } from "@/lib/utils"

// The cricket attributes live on the profile, not on the person. Declaring them flat here would
// satisfy the compiler while the runtime value was undefined — which is how a squad page crashed.
interface SquadMember { role: string; person: { id: string; fullName: string; playerProfile: { playingRoles: string[]; battingHand: string | null; bowlingStyle: string | null; homeDistrict: string | null } | null } }
interface Squad { id: string; seasonCode: string; seasonName: string; category: string; seasonYear: number; revision: number; publishedAt: string; members: SquadMember[] }
interface Person { id: string; fullName: string }
interface Season { id: string; code: string; name: string }

const ROLE_LABEL: Record<string, string> = { SELECTED: "Selected", RESERVE: "Reserve", REPLACEMENT: "Replacement" }

export default function SelectionPage() {
  const { session } = useSession()
  const [squads, setSquads] = React.useState<Squad[]>([])
  const [people, setPeople] = React.useState<Person[]>([])
  const [seasons, setSeasons] = React.useState<Season[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [seasonId, setSeasonId] = React.useState("")
  const [rationale, setRationale] = React.useState("")
  const [selected, setSelected] = React.useState<Record<string, "SELECTED" | "RESERVE">>({})
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [recused, setRecused] = React.useState<Record<string, boolean>>({})

  const canRead = Boolean(session?.permissions.includes("selection:read"))
  const canDecide = Boolean(session?.permissions.includes("selection:decide"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)

    void (async () => {
    const [src0, src1, src2] = await Promise.all([
      loadSource<Record<string, unknown>>("/api/selection/squads"),
      loadSource<Record<string, unknown>>("/api/selection/people"),
      loadSource<Record<string, unknown>>("/api/selection/seasons"),
    ])

    if (!active) return

    const problems: string[] = []
    if (src0.ok) setSquads((src0.data as Record<string, unknown>)["squads"] as Parameters<typeof setSquads>[0])
    else problems.push(explainRefusal("squads", src0.status))
    if (src1.ok) setPeople((src1.data as Record<string, unknown>)["people"] as Parameters<typeof setPeople>[0])
    else problems.push(explainRefusal("people", src1.status))
    if (src2.ok) setSeasons((src2.data as Record<string, unknown>)["seasons"] as Parameters<typeof setSeasons>[0])
    else problems.push(explainRefusal("seasons", src2.status))

    setError(summariseFailures(problems))
    setLoading(false)
    })()

    return () => { active = false }
  }, [canRead, reloadKey])

  const activeSquad = squads[0]

  async function signSelection() {
    setFormError("")
    const members = Object.entries(selected)
      .filter(([, role]) => role)
      .map(([personId, role]) => ({ personId, role }))
    if (!seasonId) { setFormError("Select a season"); return }
    if (members.length === 0) { setFormError("Select at least one player"); return }
    setSaving(true)
    try {
      const res = await fetch("/api/selection/selections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ seasonId, rationale, members }) })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "Unable to sign selection")
      setOpen(false)
      setSelected({})
      setRationale("")
      setReloadKey((k) => k + 1)
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to sign") } finally { setSaving(false) }
  }

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Selection"
        title="Selection & squads"
        description="The committee signs a selection; publishing a squad revision is immutable. The manager receives the revised list."
        actions={canDecide && <Button onClick={() => setOpen(true)}><Trophy className="mr-2 h-4 w-4" aria-hidden="true" /> Sign selection</Button>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />

      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {!activeSquad ? (
              <EmptyState icon={<Trophy className="h-8 w-8" />} title="No published squad yet" description={canDecide ? "Sign a selection to publish the first squad revision." : "No squads have been published."} />
            ) : (
              <div className="p-4">
                <div className="mb-4 flex flex-wrap items-center gap-3">
                  <Badge variant="purple">{activeSquad.category}</Badge>
                  <span className="font-semibold">{activeSquad.seasonName}</span>
                  <span className="text-muted-foreground">Revision {activeSquad.revision}</span>
                  <span className="ml-auto text-sm text-muted-foreground">Published {formatDateTime(activeSquad.publishedAt)}</span>
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Player</TableHead>
                      <TableHead>Roles</TableHead>
                      <TableHead>Batting</TableHead>
                      <TableHead>District</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeSquad.members.map((m) => (
                      <TableRow key={m.person.id}>
                        <TableCell className="font-medium">{m.person.fullName}</TableCell>
                        <TableCell className="text-muted-foreground">{m.person.playerProfile?.playingRoles.join(", ") || "—"}</TableCell>
                        <TableCell className="text-muted-foreground">{m.person.playerProfile?.battingHand ?? "—"}</TableCell>
                        <TableCell className="text-muted-foreground">{m.person.playerProfile?.homeDistrict ?? "—"}</TableCell>
                        <TableCell><Badge variant={m.role === "SELECTED" ? "success" : m.role === "RESERVE" ? "info" : "purple"}>{ROLE_LABEL[m.role] ?? m.role}</Badge></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </DataState>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Sign a selection</DialogTitle>
            <DialogDescription>Choose a season, mark each eligible player Selected or Reserve, and sign.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Season</Label>
              <select value={seasonId} onChange={(e) => setSeasonId(e.target.value)} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                <option value="">Select a season…</option>
                {seasons.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label>Eligible players</Label>
              <div className="max-h-60 space-y-2 overflow-y-auto rounded-md border p-3">
                {people.map((p) => (
                  <div key={p.id} className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-2">
                    <span className="flex items-center gap-2 font-medium">
                      {p.fullName}
                      {recused[p.id] && <Badge variant="warning">Recused</Badge>}
                    </span>
                    <div className="flex gap-2">
                      <Button size="sm" variant={selected[p.id] === "SELECTED" ? "default" : "outline"} onClick={() => setSelected((s) => ({ ...s, [p.id]: s[p.id] === "SELECTED" ? "RESERVE" : "SELECTED" }))}>Select</Button>
                      <Button size="sm" variant={selected[p.id] === "RESERVE" ? "default" : "outline"} onClick={() => setSelected((s) => ({ ...s, [p.id]: s[p.id] === "RESERVE" ? "SELECTED" : "RESERVE" }))}>Reserve</Button>
                      <Button size="sm" variant="ghost" onClick={async () => {
                        const res = await fetch("/api/selection/recusals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ personId: p.id, reason: "Conflict of interest" }) })
                        if (res.ok) setRecused((s) => ({ ...s, [p.id]: true }))
                      }} aria-label={`Recuse from ${p.fullName}`}><Hand className="h-3.5 w-3.5" /></Button>
                    </div>
                  </div>
                ))}
                {people.length === 0 && <p className="text-sm text-muted-foreground">Register people first.</p>}
              </div>
            </div>
            <div className="space-y-2">
              <Label>Rationale</Label>
              <Textarea value={rationale} onChange={(e) => setRationale(e.target.value)} placeholder="Selection rationale" />
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button onClick={signSelection} disabled={saving}><ArrowRight className="mr-2 h-4 w-4" /> {saving ? "Signing…" : "Sign selection"}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
