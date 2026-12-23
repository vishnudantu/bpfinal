"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"
import { BrandLogo } from "@/components/brand/brand-logo"
import { Button } from "@/components/ui/button"
import { LogoutButton } from "@/components/layout/logout-button"
import {
  LayoutDashboard, Building2, UserPlus, ShieldCheck, ChevronLeft, ChevronRight, ChevronDown, Menu,
} from "lucide-react"

interface PlatformSidebarProps {
  mobileOpen: boolean
  onClose: () => void
}

interface NavItem {
  title: string
  href: string
  icon: React.ComponentType<{ className?: string }>
}

interface NavGroup {
  title: string
  items: NavItem[]
}

// The platform operator's own navigation. Deliberately nothing of a tenant's: no ticketing,
// no cricket, no matches. This is deployment administration — tenants, identity and platform
// configuration — a panel with a different shape from any tenant's sidebar.
const navigation: NavGroup[] = [
  {
    title: "Platform",
    items: [
      { title: "Overview", href: "/platform", icon: LayoutDashboard },
      { title: "Tenants", href: "/platform/tenants", icon: Building2 },
      { title: "Onboard tenant", href: "/platform/onboard", icon: UserPlus },
      { title: "Roles & permissions", href: "/admin/roles", icon: ShieldCheck },
    ],
  },
]

function isActive(pathname: string, href: string) {
  if (href === "/platform") return pathname === "/platform"
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function PlatformSidebar({ mobileOpen, onClose }: PlatformSidebarProps) {
  const pathname = usePathname()
  const [collapsed, setCollapsed] = React.useState(false)
  const [openGroups, setOpenGroups] = React.useState<Record<string, boolean>>(() =>
    Object.fromEntries(navigation.map((group) => [group.title, true]))
  )

  const toggleGroup = (title: string) =>
    setOpenGroups((prev) => ({ ...prev, [title]: !prev[title] }))

  return (
    <aside
      className={cn(
        "fixed left-0 top-0 z-50 flex h-dvh flex-col border-r border-white/10 bg-[#0b0b18] transition-[width,transform] duration-200 ease-in-out",
        collapsed ? "w-16" : "w-64",
        mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
      )}
      aria-label="Platform administration"
    >
      {/* Brand header on ink, like the tenant sidebar, but labelled for the platform operator. */}
      <div className={cn(
        "relative flex h-16 shrink-0 items-center justify-between gap-2 overflow-hidden border-b border-white/10 px-3",
        collapsed && "lg:h-28 lg:flex-col lg:justify-center lg:gap-1 lg:px-2"
      )}>
        <Link href="/platform" onClick={onClose} aria-label="Behindplay platform" className={cn("relative flex shrink-0 items-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan", collapsed ? "lg:mx-auto" : "min-w-0 flex-1")}>
          {collapsed ? (
            <BrandLogo mark="monogram" on="dark" height={36} decorative className="hidden lg:inline-flex" />
          ) : (
            <BrandLogo on="dark" height={26} decorative className="h-[26px] w-auto" />
          )}
        </Link>
        <Button variant="ghost" size="icon" onClick={() => setCollapsed(!collapsed)} className={cn("hidden text-white hover:bg-white/15 hover:text-white lg:flex", collapsed && "mx-auto")} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-pressed={collapsed}>
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </Button>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto p-3" aria-label="Platform navigation">
        {collapsed ? (
          <ul className="space-y-1">
            {navigation.flatMap((group) => group.items).map((item) => {
              const active = isActive(pathname, item.href)
              return <li key={item.href}>
                <Link href={item.href} onClick={onClose} aria-current={active ? "page" : undefined} title={item.title} className={cn(
                  "flex items-center justify-center rounded-lg px-2 py-2 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active ? "bg-white/10 text-white" : "text-white/60 hover:bg-white/5 hover:text-white"
                )}>
                  <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="sr-only">{item.title}</span>
                </Link>
              </li>
            })}
          </ul>
        ) : (
          <div className="space-y-1">
            {navigation.map((group) => {
              const open = openGroups[group.title] ?? true
              const groupActive = group.items.some((item) => isActive(pathname, item.href))
              const groupId = `platform-nav-${group.title.toLowerCase().replace(/\s+/g, "-")}`
              return (
                <section key={group.title} aria-label={group.title}>
                  <button type="button" onClick={() => toggleGroup(group.title)} aria-expanded={open} aria-controls={groupId} className={cn(
                    "flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-semibold uppercase tracking-wide transition-colors",
                    groupActive ? "bg-white/10 text-white" : "text-white/50 hover:bg-white/5 hover:text-white"
                  )}>
                    <span className="min-w-0 flex-1 truncate text-left">{group.title}</span>
                    <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 transition-transform duration-200", open && "rotate-180")} aria-hidden="true" />
                  </button>
                  <div id={groupId} hidden={!open}>
                    <ul className="space-y-0.5 pt-0.5">
                      {group.items.map((item) => {
                        const active = isActive(pathname, item.href)
                        return <li key={item.href}>
                          <Link href={item.href} onClick={onClose} aria-current={active ? "page" : undefined} className={cn(
                            "flex items-center gap-3 rounded-lg px-3 py-1.5 pl-5 text-sm font-medium transition-all",
                            active ? "bg-white/10 text-white" : "text-white/60 hover:bg-white/5 hover:text-white"
                          )}>
                            <item.icon className={cn("h-4 w-4 shrink-0", active ? "text-brand-cyan" : "text-white/40")} aria-hidden="true" />
                            <span className="truncate">{item.title}</span>
                          </Link>
                        </li>
                      })}
                    </ul>
                  </div>
                </section>
              )
            })}
          </div>
        )}
      </nav>

      <div className="shrink-0 border-t border-white/10 p-4">
        <LogoutButton collapsed={collapsed} />
      </div>
    </aside>
  )
}

/** The platform shell: the platform sidebar plus its own top bar. */
export function PlatformLayout({ children }: { children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = React.useState(false)
  return (
    <div className="min-h-screen bg-[#070711] text-foreground">
      <div
        className={cn(
          "fixed inset-0 z-40 bg-black/60 transition-opacity lg:hidden",
          mobileOpen ? "opacity-100" : "opacity-0 pointer-events-none"
        )}
        onClick={() => setMobileOpen(false)}
        aria-hidden="true"
      />
      <PlatformSidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-white/10 bg-[#070711]/80 px-4 backdrop-blur-xl">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="ghost" size="icon" className="lg:hidden shrink-0 text-white/70 hover:text-white" aria-label="Open menu" onClick={() => setMobileOpen(true)}>
              <Menu className="h-5 w-5" />
            </Button>
            <p className="truncate text-sm font-semibold text-white/80">Platform administration</p>
          </div>
          <span className="hidden shrink-0 items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-medium text-brand-cyan sm:flex">
            SaaS owner
          </span>
        </header>
        <main className="p-4 lg:p-6" id="main-content">{children}</main>
      </div>
    </div>
  )
}
