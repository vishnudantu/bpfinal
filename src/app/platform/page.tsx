"use client"

import * as React from "react"
import Link from "next/link"
import { Building2, UserPlus, ShieldCheck, Activity } from "lucide-react"
import { useSession } from "@/hooks/use-session"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { cn, formatDate } from "@/lib/utils"

interface TenantSummary {
  id: string
  name: string
  slug: string
  domain: string
  isActive: boolean
  createdAt: string
  deactivatedAt: string | null
  _count: { users: number }
}

/** A number, or a dash while the platform summary is still loading. */
function stat(loading: boolean, value: number | undefined): string {
  return loading ? "…" : String(value ?? 0)
}

/**
 * The SaaS owner's dashboard. This is NOT a tenant dashboard: no requests, no matches, no stock.
 * It reports the deployment — how many tenants exist, who is active, and where to onboard the
 * next one. The same information is never shown inside a tenant.
 */
export default function PlatformDashboardPage() {
  const { session } = useSession()
  const [tenants, setTenants] = React.useState<TenantSummary[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")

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

  const activeCount = tenants.filter((t) => t.isActive).length
  const totalUsers = tenants.reduce((sum, t) => sum + t._count.users, 0)

  return (
    <div className="space-y-6">
      <header className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#141430] to-[#0b0b18] p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-cyan">Platform</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">Deployment overview</h1>
        <p className="mt-1.5 max-w-2xl text-sm text-white/60">
          Every tenant on this platform, at a glance. Onboard a new organisation, or open one to
          review its state. Signed in as {session?.email}.
        </p>
        <div className="mt-4">
          <Button asChild className="bg-brand-cyan text-brand-ink hover:bg-brand-cyan/90">
            <Link href="/platform/onboard"><UserPlus className="mr-2 h-4 w-4" aria-hidden="true" /> Onboard a tenant</Link>
          </Button>
        </div>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Platform totals">
        {([
          { label: "Tenants", value: stat(loading, tenants.length), icon: Building2, tone: "text-brand-cyan" },
          { label: "Active tenants", value: stat(loading, activeCount), icon: Activity, tone: "text-emerald-400" },
          { label: "User accounts", value: stat(loading, totalUsers), icon: ShieldCheck, tone: "text-brand-violet" },
          { label: "Platform admin", value: session?.fullName?.split(" ")[0] ?? "—", icon: UserPlus, tone: "text-brand-orange" },
        ] as const).map(({ label, value, icon: Icon, tone }) => (
          <Card key={label} className="border-white/10 bg-[#10101f] shadow-none">
            <CardContent className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="text-xs font-medium text-white/50">{label}</p>
                <p className="mt-1 truncate text-2xl font-bold tabular-nums tracking-tight text-white">{value}</p>
              </div>
              <Icon className={cn("h-5 w-5 shrink-0", tone)} aria-hidden="true" />
            </CardContent>
          </Card>
        ))}
      </section>

      <Card className="border-white/10 bg-[#10101f] shadow-none">
        <CardHeader>
          <CardTitle className="text-white">Tenants</CardTitle>
          <CardDescription className="text-white/50">Recent organisations on this platform, newest first.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {error ? (
            <p className="p-6 text-sm text-destructive">{error}</p>
          ) : loading ? (
            <p className="p-6 text-sm text-white/50">Loading tenants…</p>
          ) : tenants.length === 0 ? (
            <div className="p-6 text-sm text-white/50">No tenants yet. Onboard the first organisation to begin.</div>
          ) : (
            <ul className="divide-y divide-white/10">
              {tenants.slice(0, 10).map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-4 p-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-white">{t.name}</p>
                    <p className="truncate font-mono text-xs text-white/40">{t.slug}.behindplay.com · {t._count.users} users</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="hidden text-xs text-white/40 sm:block">{formatDate(t.createdAt)}</span>
                    <Badge variant={t.isActive ? "success" : "secondary"}>{t.isActive ? "Active" : "Disabled"}</Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
