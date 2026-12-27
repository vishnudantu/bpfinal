"use client"

import * as React from "react"
import { Plus, UserRound } from "lucide-react"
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

interface Person {
  id: string
  fullName: string
  playingRoles: string[]
  playerProfile: { playingRoles: string[]; battingHand: string | null; bowlingStyle: string | null; homeDistrict: string | null } | null
  battingHand: string | null
  bowlingStyle: string | null
  homeDistrict: string | null
  verificationStatus: string
  dateOfBirth: string | null
  createdAt: string
}

const VERIFY: Record<string, string> = { UNVERIFIED: "Unverified", IN_REVIEW: "In review", VERIFIED: "Verified" }

const formSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  homeDistrict: z.string().trim().max(80).optional(),
  battingHand: z.string().trim().max(20).optional(),
  bowlingStyle: z.string().trim().max(40).optional(),
  playingRoles: z.string().trim().max(120).optional(),
})
type Form = z.infer<typeof formSchema>

export default function PeoplePage() {
  const { session } = useSession()
  const [people, setPeople] = React.useState<Person[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [open, setOpen] = React.useState(false)
  const [form, setForm] = React.useState<Form>({ fullName: "" })
  const [formError, setFormError] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("person:read"))
  const canWrite = Boolean(session?.permissions.includes("person:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    fetch("/api/selection/people", { cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error("Unable to load people"); return r.json() })
      .then((d) => { if (active) { setPeople(d.people ?? []); setError("") } })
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
      const body = {
        ...parsed.data,
        playingRoles: parsed.data.playingRoles ? parsed.data.playingRoles.split(",").map((s) => s.trim()).filter(Boolean) : [],
      }
      const res = await fetch("/api/selection/people", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to register person")
      setOpen(false)
      setForm({ fullName: "" })
      setReloadKey((k) => k + 1)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Unable to register person")
    } finally {
      setSaving(false)
    }
  }

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · Selection"
        title="People"
        description="A stable person record, independent of any login. A player today can be a coach or official tomorrow."
        actions={canWrite && <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Register person</Button>}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {people.length === 0 ? (
              <EmptyState icon={<UserRound className="h-8 w-8" />} title="No people yet" description={canWrite ? "Register a player, coach or official to start." : "No people have been registered."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Roles</TableHead>
                    <TableHead>District</TableHead>
                    <TableHead>Batting</TableHead>
                    <TableHead>Verification</TableHead>
                    <TableHead className="text-right">Added</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {people.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-medium">{p.fullName}</TableCell>
                      <TableCell className="text-muted-foreground">{(p.playerProfile?.playingRoles.length ? p.playerProfile.playingRoles.join(", ") : "—")}</TableCell>
                      <TableCell className="text-muted-foreground">{p.playerProfile?.homeDistrict ?? "—"}</TableCell>
                      <TableCell className="text-muted-foreground">{p.playerProfile?.battingHand ?? "—"}</TableCell>
                      <TableCell><Badge variant={p.verificationStatus === "VERIFIED" ? "success" : p.verificationStatus === "IN_REVIEW" ? "info" : "secondary"}>{VERIFY[p.verificationStatus] ?? p.verificationStatus}</Badge></TableCell>
                      <TableCell className="text-right text-muted-foreground">{formatDate(p.createdAt)}</TableCell>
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
            <DialogTitle>Register person</DialogTitle>
            <DialogDescription>A login is optional — players and guardians don&apos;t need an account.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="fullName">Full name</Label>
              <Input id="fullName" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} placeholder="Arjun Sharma" />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="homeDistrict">Home district</Label>
                <Input id="homeDistrict" value={form.homeDistrict} onChange={(e) => setForm({ ...form, homeDistrict: e.target.value })} placeholder="Visakhapatnam" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="battingHand">Batting hand</Label>
                <Input id="battingHand" value={form.battingHand} onChange={(e) => setForm({ ...form, battingHand: e.target.value })} placeholder="Right" />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="bowlingStyle">Bowling style</Label>
              <Input id="bowlingStyle" value={form.bowlingStyle} onChange={(e) => setForm({ ...form, bowlingStyle: e.target.value })} placeholder="—" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="playingRoles">Playing roles (comma-separated)</Label>
              <Input id="playingRoles" value={form.playingRoles} onChange={(e) => setForm({ ...form, playingRoles: e.target.value })} placeholder="Wicketkeeper, Batsman" />
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Register person"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
