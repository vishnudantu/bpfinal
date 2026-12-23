"use client"

import * as React from "react"
import { Route } from "lucide-react"
import { useSession } from "@/hooks/use-session"
import { MainLayout } from "@/components/layout/main-layout"
import { PageHeader } from "@/components/operations/page-header"
import { DataState, EmptyState, TableSkeleton } from "@/components/operations/data-state"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

interface PathwayRow {
  personId: string
  name: string
  district: string | null
  season: string
  category: string
  registered: string
  nominated: string | null
  selected: string | null
}

/** The stage a player has reached, colour-coded for an at-a-glance view. */
function stageVariant(row: PathwayRow): "success" | "info" | "warning" | "secondary" {
  if (row.selected) return "success"
  if (row.nominated) return "info"
  return "warning"
}

function stageLabel(row: PathwayRow): string {
  if (row.selected) return "Selected"
  if (row.nominated) return "Nominated"
  return "Registered"
}

export default function PathwayPage() {
  const { session } = useSession()
  const [rows, setRows] = React.useState<PathwayRow[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")

  const canRead = Boolean(session?.permissions.includes("person:read") || session?.permissions.includes("org:read"))

  React.useEffect(() => {
    if (!canRead) return
    let active = true
    setLoading(true)
    fetch("/api/monitoring/pathway", { cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error("Unable to load pathway"); return r.json() })
      .then((d) => { if (active) { setRows(d.rows ?? []); setError("") } })
      .catch((e) => { if (active) setError(e.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [canRead])

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Cricket · State monitoring"
        title="Pathway"
        description="Follow a cohort from registration through nomination to selection across seasons. A player's stage is shown at a glance; district representation alone never decides selection."
      />
      <Card className="mt-6">
        <CardContent className="p-0">
          <DataState loading={loading} error={error} onRetry={() => undefined} skeleton={<TableSkeleton rows={5} />}>
            {rows.length === 0 ? (
              <EmptyState icon={<Route className="h-8 w-8" />} title="No registrations yet" description="Register players into seasons to see their pathway." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Player</TableHead>
                    <TableHead>District</TableHead>
                    <TableHead>Season</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Registration</TableHead>
                    <TableHead>Nomination</TableHead>
                    <TableHead>Stage</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={`${row.personId}-${row.season}`}>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      <TableCell className="text-muted-foreground">{row.district ?? "—"}</TableCell>
                      <TableCell><Badge variant="purple">{row.season}</Badge></TableCell>
                      <TableCell className="text-muted-foreground">{row.category}</TableCell>
                      <TableCell><Badge variant={row.registered === "APPROVED" ? "success" : "secondary"}>{row.registered}</Badge></TableCell>
                      <TableCell><Badge variant={row.nominated === "ELIGIBLE" ? "info" : "secondary"}>{row.nominated ?? "—"}</Badge></TableCell>
                      <TableCell><Badge variant={stageVariant(row)}>{stageLabel(row)}</Badge></TableCell>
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
