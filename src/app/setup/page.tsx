"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { motion } from "motion/react"
import { Check, ChevronLeft, ChevronRight, Sparkles } from "lucide-react"
import { useSession } from "@/hooks/use-session"
import { MainLayout } from "@/components/layout/main-layout"
import { PageHeader } from "@/components/operations/page-header"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

const STEPS = [
  { title: "Time & year", description: "Set your region and financial year start." },
  { title: "Modules", description: "Choose what this organisation uses." },
  { title: "Season categories", description: "The age groups you run, e.g. U19." },
] as const

const MODULES = [
  { key: "cricket", label: "Cricket" },
  { key: "selection", label: "Selection & squads" },
  { key: "ticketing", label: "Ticketing" },
  { key: "organisation", label: "Organisation" },
  { key: "registrations", label: "Registrations" },
  { key: "monitoring", label: "Monitoring" },
] as const

const TIMEZONES = ["Asia/Kolkata", "Asia/Dubai", "Europe/London", "America/New_York", "Australia/Sydney"]

export default function SetupPage() {
  const { session } = useSession()
  const router = useRouter()
  const [step, setStep] = React.useState(0)
  const [timeZone, setTimeZone] = React.useState("Asia/Kolkata")
  const [fyStart, setFyStart] = React.useState(4)
  const [modules, setModules] = React.useState<string[]>(["cricket", "selection", "ticketing"])
  const [seasonCategories, setSeasonCategories] = React.useState("U19, U16, Senior")
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState("")

  const canWrite = Boolean(session?.permissions.includes("settings:write"))

  function toggleModule(key: string) {
    setModules((current) => current.includes(key) ? current.filter((k) => k !== key) : [...current, key])
  }

  async function finish() {
    setError("")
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
      router.push("/dashboard")
      router.refresh()
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to save") } finally { setSaving(false) }
  }

  return (
    <MainLayout>
      <PageHeader
        eyebrow="Getting started"
        title="Set up your organisation"
        description="A few quick choices, then you're ready. Everything here can be changed later."
      />

      <div className="mx-auto mt-8 max-w-xl">
        {/* Progress */}
        <div className="mb-6 flex items-center gap-2">
          {STEPS.map((s, i) => (
            <React.Fragment key={s.title}>
              <div className="flex flex-1 flex-col gap-1">
                <div className={cn("h-1 rounded-full transition-colors", i <= step ? "bg-primary" : "bg-muted")} />
                <span className={cn("text-xs font-medium", i === step ? "text-foreground" : "text-muted-foreground")}>{s.title}</span>
              </div>
              {i < STEPS.length - 1 && <span className="text-muted-foreground">·</span>}
            </React.Fragment>
          ))}
        </div>

        <motion.div key={step} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}>
          <Card className="shadow-card">
            <CardContent className="space-y-5 p-6">
              {step === 0 && (
                <>
                  <div className="space-y-2">
                    <Label>Time zone</Label>
                    <select value={timeZone} onChange={(e) => setTimeZone(e.target.value)} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                      {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <Label>Financial year starts in month</Label>
                    <select value={fyStart} onChange={(e) => setFyStart(Number(e.target.value))} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                      {["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                    </select>
                    <p className="text-xs text-muted-foreground">Most Indian associations use April.</p>
                  </div>
                </>
              )}

              {step === 1 && (
                <div className="space-y-2">
                  <Label>Modules you use</Label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {MODULES.map((m) => {
                      const on = modules.includes(m.key)
                      return (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() => toggleModule(m.key)}
                          aria-pressed={on}
                          className={cn(
                            "flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-sm font-medium transition-colors",
                            on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"
                          )}
                        >
                          <span className={cn("flex h-4 w-4 items-center justify-center rounded-full border", on ? "border-primary bg-primary text-primary-foreground" : "border-muted")}>
                            {on && <Check className="h-3 w-3" />}
                          </span>
                          {m.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-2">
                  <Label>Season categories (comma-separated)</Label>
                  <Input value={seasonCategories} onChange={(e) => setSeasonCategories(e.target.value)} placeholder="U19, U16, Senior" />
                  <p className="text-xs text-muted-foreground">The age groups your association runs. You can add more later.</p>
                </div>
              )}

              {error && <p className="text-sm text-destructive">{error}</p>}
            </CardContent>
          </Card>
        </motion.div>

        <div className="mt-5 flex items-center justify-between">
          <Button variant="outline" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
            <ChevronLeft className="mr-1 h-4 w-4" /> Back
          </Button>
          {step < STEPS.length - 1 ? (
            <Button onClick={() => setStep((s) => s + 1)}>
              Next <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          ) : (
            <Button onClick={finish} disabled={saving || !canWrite}>
              <Sparkles className="mr-2 h-4 w-4" /> {saving ? "Finishing…" : "Finish setup"}
            </Button>
          )}
        </div>
      </div>
    </MainLayout>
  )
}
