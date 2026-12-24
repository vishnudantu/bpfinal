"use client"

import * as React from "react"
import { Check, Save, Settings } from "lucide-react"
import { useSession } from "@/hooks/use-session"
import { MainLayout } from "@/components/layout/main-layout"
import { PageHeader } from "@/components/operations/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"

const MODULES = [
  { key: "cricket", label: "Cricket" },
  { key: "selection", label: "Selection & squads" },
  { key: "ticketing", label: "Ticketing" },
  { key: "organisation", label: "Organisation" },
  { key: "registrations", label: "Registrations" },
  { key: "monitoring", label: "Monitoring" },
] as const

const TIMEZONES = ["Asia/Kolkata", "Asia/Dubai", "Europe/London", "America/New_York", "Australia/Sydney"]

export default function TenantSettingsPage() {
  const { session } = useSession()
  const { toast } = useToast()
  const [timeZone, setTimeZone] = React.useState("Asia/Kolkata")
  const [fyStart, setFyStart] = React.useState(4)
  const [modules, setModules] = React.useState<string[]>(["cricket", "selection", "ticketing"])
  const [seasonCategories, setSeasonCategories] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [loading, setLoading] = React.useState(true)

  const canWrite = Boolean(session?.permissions.includes("settings:write"))

  React.useEffect(() => {
    if (!session) return
    setLoading(true)
    fetch("/api/tenant-profile", { cache: "no-store" })
      .then((r) => r.ok ? r.json() : Promise.reject(new Error("profile")))
      .then((d) => {
        if (d.profile) {
          setTimeZone(d.profile.timeZone ?? "Asia/Kolkata")
          setFyStart(d.profile.financialYearStartMonth ?? 4)
          setModules(d.profile.enabledModules ?? [])
          setSeasonCategories((d.profile.seasonCategories ?? []).join(", "))
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [session])

  function toggleModule(key: string) {
    setModules((current) => current.includes(key) ? current.filter((k) => k !== key) : [...current, key])
  }

  async function save() {
    setSaving(true)
    try {
      const res = await fetch("/api/tenant-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          timeZone,
          financialYearStartMonth: fyStart,
          enabledModules: modules,
          seasonCategories: seasonCategories.split(",").map((s) => s.trim()).filter(Boolean),
        }),
      })
      if (!res.ok) { const b = await res.json().catch(() => null); throw new Error(b?.error ?? "Unable to save") }
      toast({ title: "Saved", description: "Organisation settings updated." })
    } catch (err) {
      toast({ title: "Unable to save", description: err instanceof Error ? err.message : "Try again.", variant: "destructive" })
    } finally {
      setSaving(false)
    }
  }

  return (
    <MainLayout>
      <PageHeader
        eyebrow="System"
        title="Organisation settings"
        description="Your time zone, financial year, modules and season categories. Change them anytime."
      />

      <div className="mx-auto mt-6 max-w-xl space-y-6">
        <Card className="shadow-card">
          <CardContent className="space-y-5 p-6">
            {loading ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Time zone</Label>
                    <select value={timeZone} onChange={(e) => setTimeZone(e.target.value)} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                      {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <Label>Financial year starts in</Label>
                    <select value={fyStart} onChange={(e) => setFyStart(Number(e.target.value))} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                      {["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                    </select>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Modules</Label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {MODULES.map((m) => {
                      const on = modules.includes(m.key)
                      return (
                        <button key={m.key} type="button" onClick={() => toggleModule(m.key)} aria-pressed={on} disabled={!canWrite}
                          className={cn("flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-sm font-medium transition-colors", on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground")}>
                          <span className={cn("flex h-4 w-4 items-center justify-center rounded-full border", on ? "border-primary bg-primary text-primary-foreground" : "border-muted")}>
                            {on && <Check className="h-3 w-3" />}
                          </span>
                          {m.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Season categories (comma-separated)</Label>
                  <Input value={seasonCategories} onChange={(e) => setSeasonCategories(e.target.value)} placeholder="U19, U16, Senior" disabled={!canWrite} />
                </div>

                <div className="flex justify-end">
                  <Button onClick={save} disabled={saving || !canWrite}>
                    <Save className="mr-2 h-4 w-4" /> {saving ? "Saving…" : "Save changes"}
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </MainLayout>
  )
}
