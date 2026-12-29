"use client"

import * as React from "react"
import { Plus, FolderOpen, Clock, User, AlertCircle } from "lucide-react"
import { z } from "zod"
import { useSession } from "@/hooks/use-session"
import { MainLayout } from "@/components/layout/main-layout"
import { PageHeader } from "@/components/operations/page-header"
import { DataState, EmptyState, TableSkeleton } from "@/components/operations/data-state"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

interface UserRef { id: string; fullName: string }
interface EFileNote {
  id: string
  number: string
  noteType: string
  content: string
  author: UserRef
  createdAt: string
}
interface EFileMovement {
  id: string
  fromDesk: string | null
  toDesk: string | null
  movedOn: string
  mover: UserRef
  reason: string | null
}
interface EFile {
  id: string
  number: string
  subject: string
  category: string
  priority: string
  status: string
  classification: string
  currentDesk: string | null
  dueOn: string | null
  receivedOn: string
  decision: string | null
  decidedOn: string | null
  custodian: UserRef | null
  notes: EFileNote[]
  movements: EFileMovement[]
}

const CATEGORIES = ["CORRESPONDENCE", "GRANT", "APPOINTMENT", "DISCIPLINE", "SELECTION", "FINANCE", "GENERAL"] as const
const PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const
const STATUSES = ["OPEN", "PENDING", "DECIDED", "CLOSED", "ARCHIVED"] as const
const CLASSIFICATIONS = ["PUBLIC", "INTERNAL", "CONFIDENTIAL", "RESTRICTED"] as const

const createEFileSchema = z.object({
  subject: z.string().trim().min(2).max(200),
  category: z.enum(CATEGORIES),
  priority: z.enum(PRIORITIES),
  custodianId: z.string().optional(),
  currentDesk: z.string().trim().max(100).optional(),
  dueOn: z.string().optional(),
  classification: z.enum(CLASSIFICATIONS),
})

const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  OPEN: "default",
  PENDING: "secondary",
  DECIDED: "default",
  CLOSED: "secondary",
  ARCHIVED: "outline",
}

const PRIORITY_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  LOW: "secondary",
  NORMAL: "default",
  HIGH: "destructive",
  URGENT: "destructive",
}

export default function EFilesPage() {
  const { session } = useSession()
  const [efiles, setEFiles] = React.useState<EFile[]>([])
  const [users, setUsers] = React.useState<UserRef[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [reloadKey, setReloadKey] = React.useState(0)
  const [filterStatus, setFilterStatus] = React.useState<string>("")
  const [filterCategory, setFilterCategory] = React.useState<string>("")

  const [createOpen, setCreateOpen] = React.useState(false)
  const [createForm, setCreateForm] = React.useState({
    subject: "",
    category: "GENERAL" as const,
    priority: "NORMAL" as const,
    custodianId: "",
    currentDesk: "",
    dueOn: "",
    classification: "INTERNAL" as const,
  })
  const [createError, setCreateError] = React.useState("")
  const [createSaving, setCreateSaving] = React.useState(false)

  const [selectedEFile, setSelectedEFile] = React.useState<EFile | null>(null)
  const [detailOpen, setDetailOpen] = React.useState(false)

  const canRead = Boolean(session?.permissions.includes("org:read"))
  const canWrite = Boolean(session?.permissions.includes("org:write"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    const safe = async (url: string) => {
      try {
        const r = await fetch(url, { cache: "no-store" })
        return r.ok ? await r.json() : null
      } catch {
        return null
      }
    }

    const params = new URLSearchParams()
    if (filterStatus) params.set("status", filterStatus)
    if (filterCategory) params.set("category", filterCategory)

    Promise.all([safe(`/api/efiles?${params}`), safe("/api/users")]).then(([e, u]) => {
      if (!active) return
      setEFiles(e?.efiles ?? [])
      setUsers(u?.users ?? [])
      setError(e === null ? "Unable to load eFiles" : "")
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [canRead, reloadKey, filterStatus, filterCategory])

  async function submitCreate(e: React.FormEvent) {
    e.preventDefault()
    setCreateError("")
    const parsed = createEFileSchema.safeParse(createForm)
    if (!parsed.success) {
      setCreateError(parsed.error.issues[0]?.message ?? "Invalid input")
      return
    }
    setCreateSaving(true)
    try {
      const res = await fetch("/api/efiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...parsed.data,
          custodianId: parsed.data.custodianId || undefined,
          currentDesk: parsed.data.currentDesk || undefined,
          dueOn: parsed.data.dueOn || undefined,
        }),
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok) throw new Error(payload?.error ?? "Unable to create eFile")
      setCreateOpen(false)
      setCreateForm({ subject: "", category: "GENERAL", priority: "NORMAL", custodianId: "", currentDesk: "", dueOn: "", classification: "INTERNAL" })
      setReloadKey((k) => k + 1)
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Unable to create eFile")
    } finally {
      setCreateSaving(false)
    }
  }

  function viewEFile(efile: EFile) {
    setSelectedEFile(efile)
    setDetailOpen(true)
  }

  const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Association Office"
        title="eFiles"
        description="Official numbered case files for correspondence, decisions, and movements between desks."
        actions={canWrite && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="mr-2 h-4 w-4" /> Create eFile
          </Button>
        )}
        onRefresh={() => setReloadKey((k) => k + 1)}
        refreshing={loading}
      />

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Filter</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Status</Label>
              <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className={selectClass}>
                <option value="">All statuses</option>
                {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label>Category</Label>
              <select value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)} className={selectClass}>
                <option value="">All categories</option>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => setReloadKey((k) => k + 1)} skeleton={<TableSkeleton rows={5} />}>
            {efiles.length === 0 ? (
              <EmptyState icon={<FolderOpen className="h-8 w-8" />} title="No eFiles yet" description={canWrite ? "Create an eFile to begin." : "No eFiles have been created."} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Number</TableHead>
                    <TableHead>Subject</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Priority</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Person responsible</TableHead>
                    <TableHead>Due</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {efiles.map((efile) => (
                    <TableRow key={efile.id}>
                      <TableCell className="font-mono text-sm">{efile.number}</TableCell>
                      <TableCell className="font-medium">{efile.subject}</TableCell>
                      <TableCell><Badge variant="secondary">{efile.category}</Badge></TableCell>
                      <TableCell><Badge variant={PRIORITY_VARIANT[efile.priority] ?? "default"}>{efile.priority}</Badge></TableCell>
                      <TableCell><Badge variant={STATUS_VARIANT[efile.status] ?? "default"}>{efile.status}</Badge></TableCell>
                      <TableCell>{efile.custodian?.fullName ?? "—"}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {efile.dueOn ? new Date(efile.dueOn).toLocaleDateString() : "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" onClick={() => viewEFile(efile)}>View</Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </DataState>
        </CardContent>
      </Card>

      {/* Create eFile dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create eFile</DialogTitle>
            <DialogDescription>Create a new official case file.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitCreate} className="space-y-4">
            <div className="space-y-2">
              <Label>Subject</Label>
              <Input value={createForm.subject} onChange={(e) => setCreateForm({ ...createForm, subject: e.target.value })} placeholder="Grant application for U19 coaching camp" required />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Category</Label>
                <select value={createForm.category} onChange={(e) => setCreateForm({ ...createForm, category: e.target.value as typeof createForm.category })} className={selectClass}>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>Priority</Label>
                <select value={createForm.priority} onChange={(e) => setCreateForm({ ...createForm, priority: e.target.value as typeof createForm.priority })} className={selectClass}>
                  {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Person responsible (optional)</Label>
                <select value={createForm.custodianId} onChange={(e) => setCreateForm({ ...createForm, custodianId: e.target.value })} className={selectClass}>
                  <option value="">None</option>
                  {users.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>Current desk (optional)</Label>
                <Input value={createForm.currentDesk} onChange={(e) => setCreateForm({ ...createForm, currentDesk: e.target.value })} placeholder="SECRETARY" />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Due date (optional)</Label>
                <Input type="date" value={createForm.dueOn} onChange={(e) => setCreateForm({ ...createForm, dueOn: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Who can view this</Label>
                <select value={createForm.classification} onChange={(e) => setCreateForm({ ...createForm, classification: e.target.value as typeof createForm.classification })} className={selectClass}>
                  {CLASSIFICATIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            </div>
            {createError && <p className="text-sm text-destructive">{createError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={createSaving}>{createSaving ? "Creating…" : "Create eFile"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-3xl">
          {selectedEFile && (
            <>
              <DialogHeader>
                <DialogTitle className="font-mono">{selectedEFile.number}</DialogTitle>
                <DialogDescription>{selectedEFile.subject}</DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label className="text-xs text-muted-foreground">Category</Label>
                    <p className="font-medium">{selectedEFile.category}</p>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Priority</Label>
                    <Badge variant={PRIORITY_VARIANT[selectedEFile.priority] ?? "default"}>{selectedEFile.priority}</Badge>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Status</Label>
                    <Badge variant={STATUS_VARIANT[selectedEFile.status] ?? "default"}>{selectedEFile.status}</Badge>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Who can view this</Label>
                    <p className="font-medium">{selectedEFile.classification}</p>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Person responsible</Label>
                    <p className="font-medium">{selectedEFile.custodian?.fullName ?? "—"}</p>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Current desk</Label>
                    <p className="font-medium">{selectedEFile.currentDesk ?? "—"}</p>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Received</Label>
                    <p className="font-medium">{new Date(selectedEFile.receivedOn).toLocaleString()}</p>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Due</Label>
                    <p className="font-medium">{selectedEFile.dueOn ? new Date(selectedEFile.dueOn).toLocaleDateString() : "—"}</p>
                  </div>
                </div>

                {selectedEFile.decision && (
                  <div className="rounded-lg border p-4">
                    <Label className="text-xs text-muted-foreground">Decision</Label>
                    <p className="mt-1 font-medium">{selectedEFile.decision}</p>
                    {selectedEFile.decidedOn && (
                      <p className="mt-1 text-sm text-muted-foreground">
                        Decided on {new Date(selectedEFile.decidedOn).toLocaleString()}
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <Label className="text-sm font-semibold">Notes ({selectedEFile.notes.length})</Label>
                  <div className="mt-2 space-y-2">
                    {selectedEFile.notes.map((note) => (
                      <div key={note.id} className="rounded border p-3">
                        <div className="flex items-center justify-between">
                          <Badge variant="secondary">{note.number}</Badge>
                          <span className="text-xs text-muted-foreground">{new Date(note.createdAt).toLocaleString()}</span>
                        </div>
                        <p className="mt-2 text-sm">{note.content}</p>
                        <p className="mt-1 text-xs text-muted-foreground">By {note.author.fullName}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <Label className="text-sm font-semibold">Movements ({selectedEFile.movements.length})</Label>
                  <div className="mt-2 space-y-2">
                    {selectedEFile.movements.map((movement) => (
                      <div key={movement.id} className="rounded border p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-medium">
                            {movement.fromDesk ?? "—"} → {movement.toDesk ?? "—"}
                          </span>
                          <span className="text-xs text-muted-foreground">{new Date(movement.movedOn).toLocaleString()}</span>
                        </div>
                        {movement.reason && <p className="mt-1 text-sm text-muted-foreground">{movement.reason}</p>}
                        <p className="mt-1 text-xs text-muted-foreground">By {movement.mover.fullName}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </MainLayout>
  )
}
