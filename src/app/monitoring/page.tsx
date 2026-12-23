"use client"

import * as React from "react"
import { MapPin } from "lucide-react"
import { useSession } from "@/hooks/use-session"
import { MainLayout } from "@/components/layout/main-layout"
import { PageHeader } from "@/components/operations/page-header"
import { DataState, EmptyState, TableSkeleton } from "@/components/operations/data-state"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

interface DistrictSummary {
  districtId: string
  districtName: string
  activeClubs: number
  registeredPlayers: number
  approvedPlayers: number
  pendingPlayers: number
  overdueCases: number | null
}

export default function MonitoringPage() {
  const { session } = useSession()
  const [districts, setDistricts] = React.useState<DistrictSummary[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")

  const canRead = Boolean(session?.permissions.includes("org:read") || session?.permissions.includes("person:read"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    fetch("/api/monitoring/district-summary", { cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error("Unable to load district summary"); return r.json() })
      .then((d) => { if (active) { setDistricts(d.districts ?? []); setError("") } })
      .catch((e) => { if (active) setError(e.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [canRead])

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · State monitoring"
        title="District scorecards"
        description="Affiliation renewals, registered players and pending registrations per district. Denominators and windows are explicit; incomplete returns show as gaps."
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => undefined} skeleton={<TableSkeleton rows={5} />}>
            {districts.length === 0 ? (
              <EmptyState icon={<MapPin className="h-8 w-8" />} title="No districts yet" description="Create district units under Organisation → Structure to see their scorecards." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>District</TableHead>
                    <TableHead className="text-right">Active clubs</TableHead>
                    <TableHead className="text-right">Registered players</TableHead>
                    <TableHead className="text-right">Approved</TableHead>
                    <TableHead className="text-right">Pending</TableHead>
                    <TableHead className="text-right">Overdue</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {districts.map((d) => (
                    <TableRow key={d.districtId}>
                      <TableCell className="font-medium">{d.districtName}</TableCell>
                      <TableCell className="text-right text-muted-foreground">{d.activeClubs}</TableCell>
                      <TableCell className="text-right text-muted-foreground">{d.registeredPlayers}</TableCell>
                      <TableCell className="text-right"><Badge variant="success">{d.approvedPlayers}</Badge></TableCell>
                      <TableCell className="text-right"><Badge variant="warning">{d.pendingPlayers}</Badge></TableCell>
                      <TableCell className="text-right text-muted-foreground">{d.overdueCases === null ? "not tracked" : d.overdueCases}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </DataState>
        </CardContent>
      </Card>
    </MainLayout>
  )
}
