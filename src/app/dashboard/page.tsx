"use client"

import * as React from "react"
import { CalendarDays, CheckCircle2, FileText, Package, Ticket, TrendingUp, Users, Clock } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { MainLayout } from "@/components/layout/main-layout"
import { useSession } from "@/hooks/use-session"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { getAllocations, getInventory, getMatches, getRequests } from "@/components/operations/api"
import { EmptyState, ErrorState, MetricSkeleton } from "@/components/operations/data-state"
import { MetricCard } from "@/components/operations/metric-card"
import { PageHeader } from "@/components/operations/page-header"
import { useOperationData } from "@/components/operations/use-operation-data"
import { AnalyticsChart } from "@/components/operations/analytics-chart"
import { formatDate, formatNumber } from "@/lib/utils"

const OVERVIEW_LIMIT = 100

type SectionResult<T> = { data: T; error: null } | { data: null; error: string }

interface DashboardData {
  requests: SectionResult<Awaited<ReturnType<typeof getRequests>>>
  matches: SectionResult<Awaited<ReturnType<typeof getMatches>>>
  allocations: SectionResult<Awaited<ReturnType<typeof getAllocations>>>
  inventory: SectionResult<Awaited<ReturnType<typeof getInventory>>>
}

/**
 * Distinct requesters among the requests already loaded.
 *
 * A count of distinct people cannot be derived from a count of requests: one person submitting
 * five requests inflates the second number and not the first. Returning null when the data has
 * not arrived keeps the card honest rather than showing zero for "unknown".
 */
function distinctRequesters(data: { requests: ReadonlyArray<{ requester?: { id: string } | null }> } | null): string {
  if (!data) return "—"
  // Keyed on the requester id, so a person submitting five requests counts once.
  return String(new Set(data.requests.map((request) => request.requester?.id ?? "unknown")).size)
}

async function loadSection<T>(request: Promise<T>): Promise<SectionResult<T>> {
  try {
    return { data: await request, error: null }
  } catch (cause: unknown) {
    if (cause instanceof DOMException && cause.name === "AbortError") throw cause
    return { data: null, error: cause instanceof Error ? cause.message : "This section could not be loaded. The rest of the page is still usable." }
  }
}

function loadDashboard(signal: AbortSignal): Promise<DashboardData> {
  return Promise.all([
    loadSection(getRequests(signal, { limit: OVERVIEW_LIMIT })),
    loadSection(getMatches(signal, { limit: OVERVIEW_LIMIT })),
    loadSection(getAllocations(signal, { limit: 1 })),
    loadSection(getInventory(signal, { limit: OVERVIEW_LIMIT })),
  ]).then(([requests, matches, allocations, inventory]) => ({ requests, matches, allocations, inventory }))
}

// Using MetricCard component directly from @/components/operations/metric-card

export default function DashboardPage() {
  const { data, loading, error, retry } = useOperationData(loadDashboard)
  const { session } = useSession()
  const router = useRouter()

  // A tenant that has never completed first-run setup is taken to the wizard first. Only an
  // administrator (settings:write) completes it; a non-admin is never diverted.
  React.useEffect(() => {
    if (session && session.tenantId !== null && session.tenantSetupComplete === false && session.permissions.includes("settings:write")) {
      router.replace("/setup")
    }
  }, [session, router])

  const upcomingMatches = (data?.matches.data?.matches ?? [])
    .filter((match) => match.status === "UPCOMING" || match.status === "ACTIVE")
    .sort((a, b) => a.matchDate.localeCompare(b.matchDate))
    .slice(0, 5)
  const loadedAllInventory = data?.inventory.data ? data.inventory.data.total <= data.inventory.data.inventory.length : false

  // Aggregate demand vs allocation per fixture from the loaded requests.
  const requests = data?.requests.data?.requests ?? []
  const demandByMatch = new Map<string, { label: string; requested: number; allocated: number }>()
  for (const request of requests) {
    const key = request.match.id
    const entry = demandByMatch.get(key) ?? {
      label: request.match.title,
      requested: 0,
      allocated: 0,
    }
    entry.requested += request.totalRequested
    entry.allocated += request.totalAllocated
    demandByMatch.set(key, entry)
  }
  const demandEntries = [...demandByMatch.values()]
    .sort((a, b) => a.label.localeCompare(b.label))
    .slice(0, 8)

  return (
    <MainLayout className="animate-in-staggered">
      <div className="space-y-6">
        <PageHeader title="Operations overview" description="Current requests, match schedules, allocations, and ticket stock." onRefresh={retry} refreshing={loading} />
        {error ? <ErrorState title="The overview could not be loaded" error={error} onRetry={retry} loading={loading} /> : (
          <>
            {loading && !data ? <MetricSkeleton count={4} /> : data && (
              <>
              <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Operational totals">
                {data.requests.data
                  ? <MetricCard label="Ticket requests" value={data.requests.data.total} icon={FileText} tone="blue" description="All recorded requests" />
                  : <MetricCard label="Ticket requests" value="—" icon={FileText} tone="blue" description={data.requests.error ?? "Request data unavailable"} />}
                {data.allocations.data
                  ? <MetricCard label="Allocations" value={data.allocations.data.total} icon={Package} tone="violet" description="All allocation records" />
                  : <MetricCard label="Allocations" value="—" icon={Package} tone="violet" description={data.allocations.error ?? "Allocation data unavailable"} />}
                {data.inventory.data
                  ? (
                    <MetricCard
                      label="Available tickets"
                      value={data.inventory.data.summary.available}
                      icon={Ticket}
                      tone="green"
                      description={loadedAllInventory ? `Across ${data.inventory.data.total} inventory pools` : `First ${data.inventory.data.inventory.length} of ${data.inventory.data.total} pools`}
                    />
                  )
                  : <MetricCard label="Available tickets" value="—" icon={Ticket} tone="green" description={data.inventory.error ?? "Inventory data unavailable"} />}
                {/* Distinct people, not requests. This card previously showed the same number as
                    "Ticket requests" above it under a different label, so one of the two was
                    always wrong — and a number that repeats itself under two names is worse than
                    a missing one, because it looks like corroboration.

                    Counted from the loaded page, so the description says so: past the page limit
                    this is "in the last 100", not "all time". */}
                <MetricCard
                  label="People requesting tickets"
                  value={distinctRequesters(data.requests.data)}
                  icon={Users}
                  tone="amber"
                  description={
                    data.requests.error
                      ? "Request data unavailable"
                      : `Distinct people among the ${data.requests.data?.requests.length ?? 0} most recent requests`
                  }
                />
              </section>

              <section className="grid gap-6 lg:grid-cols-3">
                {/* Analytics Chart */}
                <div className="lg:col-span-2">
                  <AnalyticsChart
                    categories={demandEntries.map((entry) => entry.label)}
                    requestsSeries={demandEntries.map((entry) => entry.requested)}
                    allocatedSeries={demandEntries.map((entry) => entry.allocated)}
                  />
                </div>

                {/* Upcoming matches */}
                <div className="lg:col-span-1">
                  <Card className="shadow-card border border-border/50">
                    <CardHeader>
                      <CardTitle className="text-base font-semibold">Upcoming fixtures</CardTitle>
                      <CardDescription className="text-xs text-muted-foreground">Next matches across all venues</CardDescription>
                    </CardHeader>
                    <CardContent className="p-0">
                      {upcomingMatches.length === 0 ? (
                        <EmptyState icon={<CalendarDays className="h-9 w-9" />} title="No upcoming fixtures" description="Match schedules will appear here when fixtures are available." />
                      ) : (
                        <div className="divide-y divide-border/50">
                          {upcomingMatches.map((match) => (
                            <div key={match.id} className="flex items-center gap-4 p-4 hover:bg-surface-hover transition-colors group">
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-subtle text-muted-foreground group-hover:bg-cricket-blue group-hover:text-cricket-blue-foreground transition-colors">
                                <CalendarDays className="h-4 w-4" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium text-foreground truncate">{match.title}</p>
                                <p className="text-xs text-muted-foreground truncate">{match.venue.name}, {match.venue.city}</p>
                              </div>
                              <div className="text-right">
                                <p className="text-sm font-medium text-foreground">{formatDate(match.matchDate)}</p>
                                <Badge variant={match.status === "ACTIVE" ? "default" : "outline"} className="text-xs">
                                  {match.status}
                                </Badge>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </CardContent>
                    <div className="flex justify-end border-t border-border/50 p-3"><Button variant="outline" size="sm" asChild><Link href="/matches">View all fixtures</Link></Button></div>
                  </Card>
                </div>

                {/* Inventory overview */}
                <div className="lg:col-span-1">
                  <Card className="shadow-card border border-border/50">
                    <CardHeader>
                      <CardTitle className="text-base font-semibold">Inventory overview</CardTitle>
                      <CardDescription className="text-xs text-muted-foreground">Ticket stock totals</CardDescription>
                    </CardHeader>
                    <CardContent className="p-0">
                      {data.inventory.data === null ? (
                        <ErrorState title="Ticket stock unavailable" error={data.inventory.error ?? "Ticket stock could not be loaded. The rest of the page is still usable."} onRetry={retry} loading={loading} />
                      ) : data.inventory.data.inventory.length === 0 ? (
                        <Card className="shadow-none"><EmptyState icon={<Ticket className="h-9 w-9" />} title="No inventory recorded" description="Ticket stock totals will appear here when inventory pools are available." /></Card>
                      ) : (
                        <div className="grid gap-3 p-4">
                          {([
                            ["Total stock", data.inventory.data.summary.total, Ticket],
                            ["Reserved", data.inventory.data.summary.reserved, Clock],
                            ["Allocated, unissued", data.inventory.data.summary.allocatedUnissued, Package],
                            ["Committed", data.inventory.data.summary.allocated, CheckCircle2],
                            ["Issued", data.inventory.data.summary.issued, TrendingUp],
                          ] as const).map(([label, value, Icon]) => (
                            <div key={label} className="flex items-center gap-3 p-2 rounded-lg hover:bg-surface-subtle transition-colors group">
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-surface-subtle group-hover:bg-cricket-blue group-hover:text-cricket-blue-foreground transition-colors">
                                <Icon className="h-4 w-4" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-xs text-muted-foreground">{label}</p>
                                <p className="text-sm font-bold tabular-nums text-foreground">{formatNumber(value)}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </CardContent>
                    <div className="flex justify-end border-t border-border/50 p-3"><Button variant="outline" size="sm" asChild><Link href="/inventory">View inventory</Link></Button></div>
                  </Card>
                </div>
              </section>
              </>
            )}
          </>
        )}
      </div>
    </MainLayout>
  )
}
