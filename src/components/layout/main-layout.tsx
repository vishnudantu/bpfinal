"use client"

import * as React from "react"
import { Sidebar } from "./sidebar"
import { Header } from "./header"
import { cn } from "@/lib/utils"
import { BottomNav } from "./bottom-nav"
import { useSession } from "@/hooks/use-session"
import { PlatformLayout } from "@/components/platform/platform-sidebar"

interface MainLayoutProps {
  children: React.ReactNode
  className?: string
}

export function MainLayout({ children, className }: MainLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = React.useState(false)
  const { session } = useSession()

  // The platform administrator never gets the tenant shell. On any route it reaches, it sees the
  // platform chrome instead — a different sidebar and header from every tenant's, so the SaaS
  // owner's panel and a tenant's workspace are never confused.
  const isPlatformAdmin = session?.tenantId === null && session?.roles.includes("SUPER_ADMIN")
  if (isPlatformAdmin) return <PlatformLayout>{children}</PlatformLayout>

  return (
    <div className={cn("min-h-screen bg-background", className)}>
      {/* Mobile Sidebar Overlay */}
      <div
        className={cn(
          "fixed inset-0 z-40 bg-black/50 transition-opacity lg:hidden",
          sidebarOpen ? "opacity-100" : "opacity-0 pointer-events-none"
        )}
        onClick={() => setSidebarOpen(false)}
        aria-hidden="true"
      />

      {/* Sidebar */}
      <Sidebar mobileOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      {/* Main Content */}
      <div className="lg:pl-64">
        <Header onMenuClick={() => setSidebarOpen(true)} />
        <main className="p-4 pb-24 lg:p-6" id="main-content">
          {children}
        </main>
        <BottomNav />
      </div>
    </div>
  )
}