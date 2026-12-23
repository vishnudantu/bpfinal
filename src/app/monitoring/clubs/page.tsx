"use client"

import * as React from "react"
import { Building2 } from "lucide-react"
import { useSession } from "@/hooks/use-session"
import { MainLayout } from "@/components/layout/main-layout"
import { PageHeader } from "@/components/operations/page-header"
import { DataState, EmptyState, TableSkeleton } from "@/components/operations/data-state"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

interface ClubSummary {
  clubId: string
  clubName: string
  registeredPlayers: number
  outstandingRegistrations: number
  teamEntries: number
  coachCoverage: string
}

export default function ClubsMonitoringPage() {
  const { session } = useSession()
  const [clubs, setClubs] = React.useState<ClubSummary[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")

  const canRead = Boolean(session?.permissions.includes("org:read") || session?.permissions.includes("person:read"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    fetch("/api/monitoring/club-summary", { cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error("Unable to load club summary"); return r.json() })
      .then((d) => { if (active) { setClubs(d.clubs ?? []); setError("") } })
      .catch((e) => { if (active) setError(e.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [canRead])

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · State monitoring"
        title="Club workspace"
        description="Outstanding registrations, team entries and coach coverage per club. A state officer can request a correction while the submitted version is preserved."
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => undefined} skeleton={<TableSkeleton rows={5} />}>
            {clubs.length === 0 ? (
              <EmptyState icon={<Building2 className="h-8 w-8" />} title="No clubs yet" description="Create club units under Organisation → Structure to see their workspace." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Club</TableHead>
                    <TableHead className="text-right">Registered players</TableHead>
                    <TableHead className="text-right">Outstanding</TableHead>
                    <TableHead className="text-right">Team entries</TableHead>
                    <TableHead>Coach coverage</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {clubs.map((c) => (
                    <TableRow key={c.clubId}>
                      <TableCell className="font-medium">{c.clubName}</TableCell>
                      <TableCell className="text-right text-muted-foreground">{c.registeredPlayers}</TableCell>
                      <TableCell className="text-right"><Badge variant={c.outstandingRegistrations > 0 ? "warning" : "success"}>{c.outstandingRegistrations}</Badge></TableCell>
                      <TableCell className="text-right text-muted-foreground">{c.teamEntries}</TableCell>
                      <TableCell><Badge variant={c.coachCoverage === "Covered" ? "success" : "secondary"}>{c.coachCoverage}</Badge></TableCell>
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
