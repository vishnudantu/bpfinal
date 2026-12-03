"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"
import {
  LayoutDashboard, Calendar, FileText, Users, Ticket, Package, Truck, Shield, Settings,
  BarChart3, ClipboardList, FolderOpen, Bell, UserCog, Database, ChevronLeft, ChevronRight,
  Building2, GitBranch, Scale, Plug, Layers3, IndianRupee, QrCode, ChevronDown,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { useSession } from "@/hooks/use-session"
import { LogoutButton } from "./logout-button"

interface SidebarProps {
  mobileOpen: boolean
  onClose: () => void
}

interface NavItem {
  title: string
  href: string
  icon: React.ComponentType<{ className?: string }>
  permission?: string
}

interface NavGroup {
  title: string
  items: NavItem[]
}

const navigation: NavGroup[] = [
  {
    title: "Insights",
    items: [
      { title: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
      { title: "Reports", href: "/reports", icon: BarChart3, permission: "reports:read" },
      { title: "Revenue", href: "/revenue", icon: IndianRupee, permission: "reports:read" },
      { title: "Reconciliation", href: "/reconciliation", icon: Scale, permission: "reports:read" },
      { title: "Audit Logs", href: "/audit", icon: Database, permission: "audit:read" },
    ],
  },
  {
    title: "Operations",
    items: [
      { title: "Matches", href: "/matches", icon: Calendar, permission: "matches:read" },
      { title: "Venues", href: "/admin/venues", icon: Building2, permission: "matches:read" },
      { title: "Requests", href: "/requests", icon: FileText, permission: "requests:read" },
      { title: "Approvals", href: "/approvals", icon: ClipboardList, permission: "approvals:read" },
      { title: "Approval Workflows", href: "/admin/workflows", icon: GitBranch, permission: "approvals:read" },
    ],
  },
  {
    title: "Fulfilment",
    items: [
      { title: "Allocations", href: "/allocations", icon: Package, permission: "allocations:read" },
      { title: "Distribution", href: "/distribution", icon: Truck, permission: "distribution:read" },
      { title: "Gate Scan", href: "/gate-scan", icon: QrCode, permission: "distribution:read" },
      { title: "Inventory", href: "/inventory", icon: Ticket, permission: "inventory:read" },
      { title: "Quotas", href: "/quotas", icon: Shield, permission: "quotas:read" },
      { title: "Quota Templates", href: "/admin/quota-templates", icon: Layers3, permission: "quotas:read" },
    ],
  },
  {
    title: "People",
    items: [
      { title: "Requesters", href: "/requesters", icon: Users, permission: "requests:read" },
      { title: "User Administration", href: "/admin/users", icon: UserCog, permission: "users:read" },
      { title: "Roles & Permissions", href: "/admin/roles", icon: Shield, permission: "roles:read" },
    ],
  },
  {
    title: "System",
    items: [
      { title: "Integrations", href: "/admin/integrations", icon: Plug, permission: "settings:read" },
      { title: "System Settings", href: "/admin/settings", icon: Settings, permission: "settings:read" },
      { title: "Import / Export", href: "/admin/import-export", icon: FolderOpen, permission: "requests:bulk_import" },
      { title: "Notifications", href: "/notifications", icon: Bell, permission: "notifications:read" },
    ],
  },
]

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function Sidebar({ mobileOpen, onClose }: SidebarProps) {
  const pathname = usePathname()
  const { user } = useSession()
  const [collapsed, setCollapsed] = React.useState(false)
  const navRef = React.useRef<HTMLDivElement>(null)

  // Permission filtering preserved: same permission strings, same check.
  const groups = React.useMemo(
    () => navigation
      .map((group) => ({ ...group, items: group.items.filter((item) => !item.permission || user?.permissions.includes(item.permission)) }))
      .filter((group) => group.items.length > 0),
    [user?.permissions]
  )

  // Groups containing the active route start expanded; others start collapsed.
  const [openGroups, setOpenGroups] = React.useState<Record<string, boolean>>(() =>
    Object.fromEntries(navigation.map((group) => [group.title, group.items.some((item) => isActive(pathname, item.href))]))
  )
  React.useEffect(() => {
    setOpenGroups((prev) => {
      const next = { ...prev }
      for (const group of groups) {
        if (group.items.some((item) => isActive(pathname, item.href))) next[group.title] = true
      }
      return next
    })
  }, [pathname, groups])

  // Focus management for the mobile drawer: move focus into the nav on open,
  // restore focus to the previously focused element on close, Escape closes.
  React.useEffect(() => {
    if (!mobileOpen) return
    const previouslyFocused = document.activeElement as HTMLElement | null
    const frame = requestAnimationFrame(() => navRef.current?.focus())
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("keydown", onKeyDown)
      previouslyFocused?.focus?.()
    }
  }, [mobileOpen, onClose])

  const toggleGroup = (title: string) =>
    setOpenGroups((prev) => ({ ...prev, [title]: !prev[title] }))

  return (
    <aside className={cn(
      "fixed left-0 top-0 z-50 flex h-dvh flex-col border-r bg-card shadow-sm transition-[width,transform] duration-200 ease-in-out",
      collapsed ? "w-16" : "w-64",
      mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
    )} aria-label="Application navigation">
      <div className="flex h-16 shrink-0 items-center justify-between border-b px-4">
        {!collapsed && <Link href="/dashboard" className="flex min-w-0 items-center gap-2" onClick={onClose}>
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Ticket className="h-4 w-4" /></div>
          <span className="truncate font-semibold">ACA TicketOps</span>
        </Link>}
        <Button variant="ghost" size="icon" onClick={() => setCollapsed(!collapsed)} className={cn("hidden lg:flex", collapsed && "mx-auto")} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-pressed={collapsed}>
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </Button>
      </div>
      <nav ref={navRef} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset" aria-label="Main navigation">
        {collapsed ? (
          // Collapse-to-icons mode: flat icon list, groups flattened away.
          <ul className="space-y-1">
            {groups.flatMap((group) => group.items).map((item) => {
              const active = isActive(pathname, item.href)
              return <li key={item.href}>
                <Link href={item.href} onClick={onClose} aria-current={active ? "page" : undefined} title={item.title} className={cn(
                  "flex items-center justify-center rounded-md px-2 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                )}>
                  <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="sr-only">{item.title}</span>
                </Link>
              </li>
            })}
          </ul>
        ) : (
          <div className="space-y-1">
            {groups.map((group) => {
              const open = openGroups[group.title] ?? false
              const groupActive = group.items.some((item) => isActive(pathname, item.href))
              const groupId = `nav-group-${group.title.toLowerCase().replace(/\s+/g, "-")}`
              return (
                <section key={group.title} aria-label={group.title}>
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.title)}
                    aria-expanded={open}
                    aria-controls={groupId}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-semibold uppercase tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      groupActive ? "text-foreground" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate text-left">{group.title}</span>
                    <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground">{group.items.length}</span>
                    <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 transition-transform duration-200", open && "rotate-180")} aria-hidden="true" />
                  </button>
                  <div id={groupId} hidden={!open}>
                    <ul className="space-y-0.5 pt-0.5">
                      {group.items.map((item) => {
                        const active = isActive(pathname, item.href)
                        return <li key={item.href}>
                          <Link href={item.href} onClick={onClose} aria-current={active ? "page" : undefined} className={cn(
                            "flex items-center gap-3 rounded-md px-3 py-1.5 pl-5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                          )}>
                            <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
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
      <div className="shrink-0 border-t p-4">
        {!collapsed && <div className="mb-3 min-w-0"><Link href="/profile" onClick={onClose} className="block rounded-md p-1 -m-1 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" title="Profile & password"><p className="truncate text-sm font-medium">{user?.fullName || "Signed-in user"}</p><p className="truncate text-xs text-muted-foreground">{user?.email || ""}</p></Link></div>}
        <LogoutButton collapsed={collapsed} />
      </div>
    </aside>
  )
}
