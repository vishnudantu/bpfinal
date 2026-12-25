"use client"

import * as React from "react"
import Link from "next/link"
import { Building2, UserPlus, MoreVertical, Pause, Trash2, Edit } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

interface OpenInvitation {
  id: string
  email: string
  mobileNumber: string | null
  status: "PENDING" | "SENT" | "ACCEPTED" | "REVOKED" | "EXPIRED"
  deliveryStatus: "PENDING" | "DELIVERED" | "SKIPPED"
  expiresAt: string
}

interface TenantSummary {
  id: string
  name: string
  slug: string
  domain: string
  isActive: boolean
  createdAt: string
  deactivatedAt: string | null
  provisioningStatus: string
  shortName: string | null
  associationType: string | null
  sport: string | null
  state: string | null
  invitations: OpenInvitation[]
  _count: { users: number }
}

function provisioningState(t: TenantSummary): { label: string; tone: "info" | "warn" | "success" | "muted" } {
  switch (t.provisioningStatus) {
    case "ACTIVE":
      return { label: "Active workspace", tone: "success" }
    case "WORKSPACE_READY":
      return { label: "Workspace ready", tone: "success" }
    case "HTTPS_PENDING":
      return { label: "Awaiting administrator", tone: "warn" }
    case "INVITATION_SENT":
      return { label: "Invitation delivered", tone: "info" }
    case "INVITATION_PENDING":
      return { label: "Invitation pending delivery", tone: "warn" }
    case "PROVISIONING":
      return { label: "Provisioning", tone: "info" }
    case "SUSPENDED":
      return { label: "Suspended", tone: "muted" }
    case "DRAFT":
      return { label: "Draft", tone: "muted" }
    default:
      return { label: t.provisioningStatus || "Unknown", tone: "muted" }
  }
}

/**
 * The full tenant directory for the platform operator. A tenant session never reaches this:
 * the page's shell (platform/layout) and the API both require the platform administrator, and
 * the Tenant table is closed to tenants at the data layer.
 */
export default function PlatformTenantsPage() {
  const [tenants, setTenants] = React.useState<TenantSummary[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [actionLoading, setActionLoading] = React.useState<string | null>(null)

  React.useEffect(() => {
    let active = true
    setLoading(true)
    fetch("/api/platform/tenants", { cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error("Unable to load tenants"); return r.json() })
      .then((d) => { if (active) { setTenants(d.tenants ?? []); setError("") } })
      .catch((e) => { if (active) setError(e.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const handlePause = async (tenantId: string, tenantName: string) => {
    if (!confirm(`Pause ${tenantName}? Users will not be able to sign in.`)) return
    setActionLoading(tenantId)
    try {
      const res = await fetch(`/api/platform/tenants/${tenantId}/pause`, { method: "POST" })
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error || "Failed to pause tenant")
      }
      // Refresh the list
      const refreshRes = await fetch("/api/platform/tenants", { cache: "no-store" })
      const refreshData = await refreshRes.json()
      setTenants(refreshData.tenants ?? [])
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to pause tenant")
    } finally {
      setActionLoading(null)
    }
  }

  const handleDelete = async (tenantId: string, tenantName: string) => {
    if (!confirm(`Deactivate ${tenantName}? This will disable access but preserve all data.`)) return
    setActionLoading(tenantId)
    try {
      const res = await fetch(`/api/platform/tenants/${tenantId}/delete`, { method: "DELETE" })
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error || "Failed to deactivate tenant")
      }
      // Refresh the list
      const refreshRes = await fetch("/api/platform/tenants", { cache: "no-store" })
      const refreshData = await refreshRes.json()
      setTenants(refreshData.tenants ?? [])
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to deactivate tenant")
    } finally {
      setActionLoading(null)
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-cyan">Platform</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">Tenants</h1>
          <p className="mt-1 max-w-2xl text-sm text-white/60">
            Every organisation hosted on this platform, with its address and account count.
          </p>
        </div>
        <Button asChild className="bg-brand-cyan text-brand-ink hover:bg-brand-cyan/90">
          <Link href="/platform/onboard"><UserPlus className="mr-2 h-4 w-4" aria-hidden="true" /> Onboard a tenant</Link>
        </Button>
      </header>

      <Card className="border-white/10 bg-[#10101f] shadow-none">
        <CardHeader>
          <CardTitle className="text-white">Tenant directory</CardTitle>
          <CardDescription className="text-white/50">{loading ? "Loading…" : `${tenants.length} tenant${tenants.length === 1 ? "" : "s"}`}</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {error ? (
            <p className="p-6 text-sm text-destructive">{error}</p>
          ) : loading ? (
            <p className="p-6 text-sm text-white/50">Loading tenants…</p>
          ) : tenants.length === 0 ? (
            <div className="p-6 text-sm text-white/50">No tenants yet.</div>
          ) : (
            <ul className="divide-y divide-white/10">
              {tenants.map((t) => {
                const state = provisioningState(t)
                const open = t.invitations[0] ?? null
                const hasAdministrator = t._count.users > 0
                return (
                  <li key={t.id} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/5 text-brand-cyan">
                        <Building2 className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-white">{t.name}</p>
                        <p className="truncate font-mono text-xs text-white/40">{t.slug}.behindplay.com</p>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-white/40">
                          {t.sport && <span>Sport · {t.sport}</span>}
                          {t.state && <span>State · {t.state}</span>}
                          {t.associationType && <span>{t.associationType}</span>}
                          <span>{t._count.users} user{t._count.users === 1 ? "" : "s"}</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap shrink-0 items-center gap-x-4 gap-y-2">
                      <div className="text-right text-xs">
                        {open ? (
                          <div>
                            <p className="font-medium text-white/80">Admin · {open.email}</p>
                            <p className="text-white/40">
                              {open.deliveryStatus === "DELIVERED"
                                ? "Invitation delivered"
                                : open.status === "PENDING"
                                  ? "Invitation pending delivery — email not configured"
                                  : "Invitation sent, not yet accepted"}
                            </p>
                          </div>
                        ) : (
                          <div>
                            <p className="font-medium text-white/80">Administrator</p>
                            <p className="text-white/40">{hasAdministrator ? "Accepted and active" : "Not invited yet"}</p>
                          </div>
                        )}
                      </div>
                      <Badge variant={state.tone === "success" ? "success" : state.tone === "warn" ? "warning" : "secondary"}>{state.label}</Badge>
                      <Badge variant={t.isActive ? "success" : "secondary"}>{t.isActive ? "Active" : "Disabled"}</Badge>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" disabled={actionLoading === t.id}>
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem asChild>
                            <Link href={`/platform/tenants/${t.id}/edit`}>
                              <Edit className="mr-2 h-4 w-4" />
                              Edit
                            </Link>
                          </DropdownMenuItem>
                          {t.isActive && (
                            <DropdownMenuItem onClick={() => handlePause(t.id, t.name)}>
                              <Pause className="mr-2 h-4 w-4" />
                              Pause subscription
                            </DropdownMenuItem>
                          )}
                          {t.isActive && (
                            <DropdownMenuItem
                              onClick={() => handleDelete(t.id, t.name)}
                              className="text-destructive focus:text-destructive"
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              Deactivate
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
