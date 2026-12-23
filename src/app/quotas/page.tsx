"use client"

import { useEffect, useState } from "react"
import { CheckCircle2, Layers3, Pencil, Plus, Shield, Trash2, AlertCircle, BarChart3 } from "lucide-react"
import { MainLayout } from "@/components/layout/main-layout"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { getQuotas } from "@/components/operations/api"
import { DataState, EmptyState, MetricSkeleton, TableSkeleton } from "@/components/operations/data-state"
import { FilterSelect, Pagination, SearchInput } from "@/components/operations/list-controls"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useSession } from "@/hooks/use-session"
import { MetricCard } from "@/components/operations/metric-card"
import { PageHeader } from "@/components/operations/page-header"
import { useOperationData } from "@/components/operations/use-operation-data"
import { useToast } from "@/hooks/use-toast"
import type { Quota } from "@/components/operations/types"
import { formatNumber } from "@/lib/utils"
import { QuotaEditor } from "@/app/admin/quotas/quota-editor"

const PAGE_SIZE = 20

function QuotaPoolCard({ quota, onEdit, onDelete }: { quota: Quota; onEdit?: (quota: Quota) => void; onDelete?: (quota: Quota) => void }) {
  const remaining = Math.max(0, quota.totalAllocation - quota.consumedQuantity)
  const hasAllocations = quota.quotaAllocations.length > 0
  const hasConsumed = quota.quotaAllocations.some(a => a.consumedQuantity > 0)
  const canDelete = onDelete && !hasAllocations && !hasConsumed

  return (
    <Card className="shadow-none">
      <CardHeader className="flex-row items-start justify-between gap-3 space-y-0 p-4 pb-3">
        <div className="min-w-0">
          <CardTitle className="text-base">{quota.displayName}</CardTitle>
          <CardDescription className="mt-1">{quota.match.title} · {quota.owner ? `Owner: ${quota.owner.fullName}` : "No owner assigned"}</CardDescription>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Badge className={quota.isActive ? "status-approved" : "status-closed"}>
            {quota.isActive ? "Active" : "Inactive"}
          </Badge>
          {onEdit && <Button variant="ghost" size="icon" aria-label={`Edit quota ${quota.displayName}`} onClick={() => onEdit(quota)}><Pencil className="h-4 w-4" /></Button>}
          {canDelete && <Button variant="ghost" size="icon" aria-label={`Delete quota ${quota.displayName}`} onClick={() => onDelete(quota)}><Trash2 className="h-4 w-4 text-destructive" /></Button>}
        </div>
      </CardHeader>
      {hasConsumed && (
        <div className="flex items-center gap-2 rounded-md bg-yellow-50 p-3 text-xs text-yellow-800">
          <AlertCircle className="h-3 w-3" />
          <span>Contains consumed allocations - reduce before deletion</span>
        </div>
      )}
      <CardContent className="space-y-4 p-4 pt-0">
        <dl className="grid grid-cols-3 gap-3 border-y py-3">
          <div><dt className="text-xs text-muted-foreground">Total allocation</dt><dd className="mt-1 text-lg font-bold tabular-nums">{formatNumber(quota.totalAllocation)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Consumed</dt><dd className="mt-1 text-lg font-bold tabular-nums">{formatNumber(quota.consumedQuantity)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Remaining</dt><dd className="mt-1 text-lg font-bold tabular-nums text-green-700 dark:text-green-400">{formatNumber(remaining)}</dd></div>
        </dl>
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Category allocations</h3>
          {quota.quotaAllocations.length === 0 ? (
            <p className="rounded-md bg-muted/50 p-3 text-sm text-muted-foreground">No category allocations are linked to this quota.</p>
          ) : (
            <Table>
              <TableCaption className="sr-only">Ticket allocations and consumption by category</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Category</TableHead>
                  <TableHead scope="col" className="text-right">Allocated</TableHead>
                  <TableHead scope="col" className="text-right">Consumed</TableHead>
                  <TableHead scope="col" className="text-right">Remaining</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {quota.quotaAllocations.map((allocation) => (
                  <TableRow key={allocation.id}>
                    <TableCell><Badge variant="secondary">{allocation.ticketCategory.displayName}</Badge></TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(allocation.allocatedQuantity)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(allocation.consumedQuantity)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(Math.max(0, allocation.allocatedQuantity - allocation.consumedQuantity))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
        {quota.childQuotas.length > 0 && (
          <p className="text-xs text-muted-foreground">Child quotas: {quota.childQuotas.map((child) => child.displayName).join(", ")}</p>
        )}
      </CardContent>
    </Card>
  )
}

function DeleteConfirmDialog({ quota, open, onClose, onConfirm }: {
  quota: Quota | null
  open: boolean
  onClose: () => void
  onConfirm: (quota: Quota) => void
}) {
  const [saving, setSaving] = useState(false)
  const hasAllocations = quota && quota.quotaAllocations.length > 0
  const hasConsumed = quota && quota.quotaAllocations.some(a => a.consumedQuantity > 0)
  const canDelete = quota && !hasAllocations && !hasConsumed

  async function handleDelete() {
    if (!quota) return
    setSaving(true)
    try {
      const response = await fetch(`/api/quotas/${encodeURIComponent(quota.id)}`, { method: "DELETE" })
      const body = await response.json() as { error?: string }
      if (!response.ok) throw new Error(body.error || "Unable to delete quota")
      onConfirm(quota)
      onClose()
    } catch (cause: unknown) {
      console.error("Delete failed:", cause)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete quota pool</DialogTitle>
          <DialogDescription>
            {hasAllocations
              ? `Cannot delete "${quota?.displayName}" — it contains allocated tickets.`
              : `Delete "${quota?.displayName}"?`}
          </DialogDescription>
        </DialogHeader>
        {!hasAllocations && quota && (
          <p className="mb-4 text-sm text-muted-foreground">
            This action cannot be undone. Only SUPER_ADMIN users can delete quotas.
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          {canDelete && quota && (
            <Button variant="destructive" onClick={handleDelete} disabled={saving}>
              {saving ? "Deleting…" : "Delete quota pool"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function QuotasPage() {
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)
  const { session } = useSession()
  const { toast } = useToast()
  const [matchId, setMatchId] = useState("all")
  const [matches, setMatches] = useState<{ id: string; title: string }[]>([])
  const [editing, setEditing] = useState<Quota | null>(null)
  const [deleting, setDeleting] = useState<Quota | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const canWrite = Boolean(session?.permissions.includes("quotas:write"))
  const canDelete = Boolean(session?.roles?.includes("SUPER_ADMIN"))
  const { data, loading, error, retry } = useOperationData(
    (signal) => getQuotas(signal, { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE, matchId }),
    [page, matchId],
  )

  useEffect(() => {
    fetch("/api/matches?limit=100", { cache: "no-store" })
      .then((response) => response.json())
      .then((body: { matches?: { id: string; title: string }[] }) => setMatches(body.matches || []))
      .catch(() => setMatches([]))
  }, [])

  function openCreate() {
    setCreateOpen(true)
  }

  function openEdit(quota: Quota) {
    setEditing(quota)
  }

  function confirmDelete(quota: Quota) {
    if (!canDelete) return
    setDeleting(quota)
  }

  function changeMatch(value: string) {
    setMatchId(value)
    setPage(1)
  }

  function handleDeleteComplete(quota: Quota) {
    toast({ title: "Quota deleted", description: quota.displayName, variant: "destructive" })
    retry()
  }

  const quotas = data?.quotas ?? []
  const query = search.trim().toLowerCase()
  const filteredQuotas = quotas.filter((quota) =>
    !query || [quota.name, quota.displayName, quota.match.title, quota.owner?.fullName,
      ...quota.quotaAllocations.map((allocation) => allocation.ticketCategory.displayName)]
      .some((value) => value?.toLowerCase().includes(query)),
  )


  return (
    <MainLayout>
      <div className="space-y-5">
        <PageHeader
          title="Quota Management"
          description="Stakeholder quotas, category allocations, and recorded consumption."
          onRefresh={retry}
          refreshing={loading}
          actions={canWrite ? <Button size="sm" onClick={openCreate}><Plus className="mr-2 h-4 w-4" />New quota</Button> : undefined}
        />
        {loading && !data ? <MetricSkeleton count={3} /> : error ? null : data && (
          <section aria-labelledby="quota-totals">
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <h2 id="quota-totals" className="text-sm font-semibold">Quota totals</h2>
              <p className="text-xs text-muted-foreground">Current page · {quotas.length} pools{data.total > quotas.length ? ` of ${data.total}` : ""}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <MetricCard label="Total allocation" value={data.totals.allocation} icon={Shield} tone="blue" />
              <MetricCard label="Consumed" value={data.totals.consumed} icon={CheckCircle2} tone="violet" />
              <MetricCard label="Remaining" value={Math.max(0, data.totals.allocation - data.totals.consumed)} icon={Layers3} tone="green" />
            </div>
          </section>
        )}
        {data?.inventoryByCategory && (
          <section aria-labelledby="ticket-inventory-by-purpose">
            <Card className="shadow-none">
              <CardHeader className="p-4">
                <CardTitle id="ticket-inventory-by-purpose" className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4" />
                  Ticket inventory by purpose
                </CardTitle>
                <CardDescription>Total stock for {matchId === "all" ? "all matches" : "the selected match"}</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Match</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead className="text-right">Complimentary</TableHead>
                      <TableHead className="text-right">Purchase</TableHead>
                      <TableHead className="text-right">Unclassified</TableHead>
                      <TableHead>Available (Comp / Purchase)</TableHead><TableHead>Issued (Comp / Purchase)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.inventoryByCategory.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="py-6 text-center text-muted-foreground">No inventory pools found</TableCell>
                      </TableRow>
                    ) : data.inventoryByCategory.map((row) => (
                      <TableRow key={row.categoryId}>
                        <TableCell>{row.match}</TableCell>
                        <TableCell>{row.category}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatNumber(row.complimentary)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatNumber(row.purchase)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatNumber(row.unclassified)}</TableCell>
                        <TableCell>{row.complimentaryAvailable} / {row.purchaseAvailable}</TableCell><TableCell>{row.complimentaryIssued} / {row.purchaseIssued}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </section>
        )}
        <Card className="shadow-none">
          <CardContent className="p-4">
            <div className="grid gap-3 sm:grid-cols-[minmax(220px,1fr)_220px]">
              <SearchInput value={search} onChange={setSearch} label="Filter quotas on this page" placeholder="Filter this page by quota, match, owner, or category…" />
              <FilterSelect value={matchId} onChange={changeMatch} label="Match" options={[{ value: "all", label: "All matches" }, ...matches.map((match) => ({ value: match.id, label: match.title }))]} />
            </div>
          </CardContent>
        </Card>
        <section aria-labelledby="quota-list-title">
          <div className="mb-3">
            <h2 id="quota-list-title" className="text-lg font-semibold">Quota pools</h2>
            <p className="text-sm text-muted-foreground">{data ? `${formatNumber(data.total)} quota pools` : "Live quota records"}</p>
          </div>
          <DataState loading={loading} error={error} onRetry={retry} skeleton={<Card className="shadow-none"><TableSkeleton rows={5} /></Card>}>
            {filteredQuotas.length === 0 ? (
              <Card className="shadow-none">
                <EmptyState
                  icon={<Shield className="h-10 w-10" />}
                  title={query ? "No matching quotas" : "No quotas recorded"}
                  description={query ? "No quotas on this page match your search. Try another page or clear the search." : "Quota pools will appear here when they are available."}
                  onClear={query ? () => setSearch("") : undefined}
                />
              </Card>
            ) : (
              <div className="grid gap-4 xl:grid-cols-2">
                {filteredQuotas.map((quota) => (
                  <QuotaPoolCard
                    key={quota.id}
                    quota={quota}
                    onEdit={canWrite ? openEdit : undefined}
                    onDelete={canDelete ? confirmDelete : undefined}
                  />
                ))}
              </div>
            )}
          </DataState>
          {data && !error && !loading && (
            <div className="mt-4 rounded-lg border bg-card shadow-none">
              <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} itemCount={filteredQuotas.length} onPageChange={setPage} filtered={Boolean(query)} />
            </div>
          )}
        </section>
      </div>
      <QuotaEditor open={createOpen} onOpenChange={setCreateOpen} quota={null} matches={matches} onSaved={retry} />
      <QuotaEditor open={Boolean(editing)} onOpenChange={(open) => { if (!open) setEditing(null) }} quota={editing} matches={matches} onSaved={retry} />
      <DeleteConfirmDialog quota={deleting} open={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={handleDeleteComplete} />
    </MainLayout>
  )
}