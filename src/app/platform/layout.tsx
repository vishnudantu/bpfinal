"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useSession } from "@/hooks/use-session"
import { PlatformLayout } from "@/components/platform/platform-sidebar"

/**
 * The platform panel's shell, shown only to the SaaS owner/admin.
 *
 * This is a render guard, not a permission layer: the APIs under /api/platform and /api/admin
 * enforce `requirePlatformAdministrator` themselves on every request. Here the decision is only
 * about which chrome to draw — the dark platform sidebar and header — and it is made from the
 * session, exactly as the server does (no tenant, SUPER_ADMIN role).
 */
export default function PlatformPanelLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const { session, loading } = useSession()

  const isPlatformAdmin = session?.tenantId === null && session?.roles.includes("SUPER_ADMIN")

  React.useEffect(() => {
    if (loading) return
    if (!session) {
      router.replace(`/login?callbackUrl=${encodeURIComponent("/platform")}`)
      return
    }
    if (!isPlatformAdmin) {
      // A tenant user (or a tenantless user without the platform role) has no platform panel.
      router.replace("/dashboard")
    }
  }, [loading, session, isPlatformAdmin, router])

  if (loading) return <div className="min-h-screen bg-[#070711]" />
  if (!isPlatformAdmin) return <div className="min-h-screen bg-[#070711]" />

  return <PlatformLayout>{children}</PlatformLayout>
}
