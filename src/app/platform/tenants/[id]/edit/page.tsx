"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { ArrowLeft, Save } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import Link from "next/link"

interface TenantData {
  id: string
  name: string
  slug: string
  shortName: string | null
  associationType: string | null
  sport: string | null
  state: string | null
  isActive: boolean
}

export default function EditTenantPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter()
  const [tenant, setTenant] = React.useState<TenantData | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState("")
  const [form, setForm] = React.useState({
    name: "",
    shortName: "",
    associationType: "",
    sport: "",
    state: "",
  })

  React.useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const { id } = await params
        const res = await fetch(`/api/platform/tenants`, { cache: "no-store" })
        if (!res.ok) throw new Error("Unable to load tenant")
        const data = await res.json()
        const found = data.tenants?.find((t: TenantData) => t.id === id)
        if (!found) throw new Error("Tenant not found")
        if (active) {
          setTenant(found)
          setForm({
            name: found.name,
            shortName: found.shortName || "",
            associationType: found.associationType || "",
            sport: found.sport || "",
            state: found.state || "",
          })
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Failed to load tenant")
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => { active = false }
  }, [params])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!tenant) return

    setSaving(true)
    setError("")
    try {
      const { id } = await params
      const res = await fetch(`/api/platform/tenants/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          shortName: form.shortName.trim() || null,
          associationType: form.associationType.trim() || null,
          sport: form.sport.trim() || null,
          state: form.state.trim() || null,
        }),
      })

      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error || "Failed to update tenant")
      }

      router.push("/platform/tenants")
      router.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to update tenant")
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="container py-8">
        <p className="text-white/50">Loading tenant…</p>
      </div>
    )
  }

  if (!tenant) {
    return (
      <div className="container py-8">
        <Card className="border-white/10 bg-[#10101f]">
          <CardContent className="p-6">
            <p className="text-sm text-destructive">{error || "Tenant not found"}</p>
            <Button asChild variant="outline" className="mt-4">
              <Link href="/platform/tenants">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Back to tenants
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="container py-8">
      <div className="mb-6">
        <Button asChild variant="ghost" size="sm" className="mb-4 text-white/60 hover:text-white">
          <Link href="/platform/tenants">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to tenants
          </Link>
        </Button>
        <h1 className="text-2xl font-bold text-white">Edit Tenant</h1>
        <p className="mt-1 text-sm text-white/50">Update tenant information</p>
      </div>

      <Card className="border-white/10 bg-[#10101f]">
        <CardHeader>
          <CardTitle className="text-white">Tenant Details</CardTitle>
          <CardDescription className="text-white/50">
            Slug: <code className="text-brand-cyan">{tenant.slug}.behindplay.com</code>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label htmlFor="name" className="text-white/80">Association Name</Label>
              <Input
                id="name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
                className="mt-1 border-white/10 bg-white/5 text-white"
              />
            </div>

            <div>
              <Label htmlFor="shortName" className="text-white/80">Short Name</Label>
              <Input
                id="shortName"
                value={form.shortName}
                onChange={(e) => setForm({ ...form, shortName: e.target.value })}
                placeholder="e.g., HCA"
                className="mt-1 border-white/10 bg-white/5 text-white"
              />
            </div>

            <div>
              <Label htmlFor="associationType" className="text-white/80">Association Type</Label>
              <Input
                id="associationType"
                value={form.associationType}
                onChange={(e) => setForm({ ...form, associationType: e.target.value })}
                placeholder="e.g., State Association"
                className="mt-1 border-white/10 bg-white/5 text-white"
              />
            </div>

            <div>
              <Label htmlFor="sport" className="text-white/80">Primary Sport</Label>
              <Input
                id="sport"
                value={form.sport}
                onChange={(e) => setForm({ ...form, sport: e.target.value })}
                placeholder="e.g., Cricket"
                className="mt-1 border-white/10 bg-white/5 text-white"
              />
            </div>

            <div>
              <Label htmlFor="state" className="text-white/80">State / Region</Label>
              <Input
                id="state"
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                placeholder="e.g., Hyderabad"
                className="mt-1 border-white/10 bg-white/5 text-white"
              />
            </div>

            {error && (
              <p className="text-sm text-destructive">{error}</p>
            )}

            <div className="flex gap-2">
              <Button type="submit" disabled={saving} className="bg-brand-cyan text-brand-ink hover:bg-brand-cyan/90">
                <Save className="mr-2 h-4 w-4" />
                {saving ? "Saving…" : "Save Changes"}
              </Button>
              <Button asChild type="button" variant="outline" className="border-white/10 bg-transparent text-white hover:bg-white/10">
                <Link href="/platform/tenants">Cancel</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
