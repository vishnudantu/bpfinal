"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"
import { BrandLogo } from "@/components/brand/brand-logo"
import {
  LayoutDashboard, Calendar, FileText, Users, Ticket, Package, Truck, Shield, Settings,
  BarChart3, ClipboardList, FolderOpen, Bell, UserCog, Database, ChevronLeft, ChevronRight,
  Building2, GitBranch, Scale, Plug, Layers3, IndianRupee, QrCode, ChevronDown, UserPlus,
  UserRound, CalendarRange, ScrollText, Trophy, Briefcase, ShieldCheck, ContactRound, Link2, ArrowLeftRight, MapPin, Route, History,
  GraduationCap, Gavel,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { useSession } from "@/hooks/use-session"
import { LogoutButton } from "./logout-button"
import { orderByRole } from "@/lib/role-navigation"

interface SidebarProps {
  mobileOpen: boolean
  onClose: () => void
}

interface NavItem {
  title: string
  href: string
  icon: React.ComponentType<{ className?: string }>
  permission?: string
  /** Shown only to platform administrators (no tenant + SUPER_ADMIN), never to tenant users. */
  platformOnly?: true
  /**
   * Names the cluster this entry belongs to. A hub page shows the entries sharing a cluster as
   * tabs, so a group can list a cluster once and the pages carry the rest.
   */
  tabGroup?: string
}

interface NavGroup {
  title: string
  items: NavItem[]
}

/**
 * Six groups, and as few visible entries per group as the work allows.
 *
 * This used to be seven groups and roughly forty-five entries, with "Cricket" alone holding
 * eighteen — a wall that made the product look larger than it is and buried everything below the
 * fold. Routes are unchanged and all still reachable; what changed is how many are shown at once.
 *
 * Where a group had a cluster of related pages, the group now names the cluster and the pages live
 * as tabs inside it. `tabGroup` records which cluster an entry belongs to, so a hub page can show
 * its siblings as tabs and mark the current one.
 */
const navigation: NavGroup[] = [
  // Organised by the work a person comes here to do, not by the tables behind it. Forty-nine
  // destinations across six groups made a district secretary navigate a schema; the same routes
  // now sit under recognisable business areas.
  //
  // Nothing was removed. Every href below existed before this change — grouping is not deletion,
  // and the functionality and its history are all still reachable.

  {
    title: "Home",
    items: [
      { title: "Today", href: "/dashboard", icon: LayoutDashboard },
      { title: "Notifications", href: "/notifications", icon: Bell, permission: "notifications:read" },
    ],
  },
  {
    title: "My work",
    items: [
      { title: "Awaiting approval", href: "/approvals", icon: ClipboardList, permission: "approvals:read" },
      { title: "Files", href: "/efiles", icon: FolderOpen, permission: "org:read" },
    ],
  },
  {
    title: "Players",
    items: [
      { title: "Player register", href: "/selection/people", icon: UserRound, permission: "person:read" },
      { title: "Registrations", href: "/registrations", icon: ContactRound, permission: "person:read" },
      { title: "Transfers", href: "/transfers", icon: ArrowLeftRight, permission: "person:read" },
      { title: "Registration history", href: "/registration-actions", icon: History, permission: "person:read" },
      { title: "Player progress", href: "/monitoring/pathway", icon: Route, permission: "person:read" },
      { title: "Scorecards", href: "/scorecards", icon: ClipboardList, permission: "selection:read" },
    ],
  },
  {
    title: "Cricket",
    items: [
      { title: "Seasons", href: "/selection/seasons", icon: CalendarRange, permission: "selection:read" },
      { title: "Nominations", href: "/selection/nominations", icon: ScrollText, permission: "selection:read" },
      { title: "Selection", href: "/selection", icon: Trophy, permission: "selection:read" },
      { title: "Squad review", href: "/selection/review", icon: Trophy, permission: "selection:read" },
      { title: "Competitions", href: "/competitions", icon: Trophy, permission: "selection:read" },
      { title: "Teams", href: "/competitions/teams", icon: Users, permission: "selection:read" },
      { title: "Fixtures", href: "/competitions/fixtures", icon: Calendar, permission: "selection:read" },
      { title: "Competition seasons", href: "/competitions/editions", icon: CalendarRange, permission: "selection:read" },
      { title: "Matches", href: "/matches", icon: Calendar, permission: "matches:read" },
    ],
  },
  {
    title: "Training",
    items: [
      { title: "Academies", href: "/academies", icon: GraduationCap, permission: "person:read" },
      { title: "Camps & activities", href: "/activities", icon: CalendarRange },
      { title: "Coaches & officials", href: "/officials", icon: UserCog, permission: "person:read" },
    ],
  },
  {
    title: "Districts & clubs",
    items: [
      { title: "Districts", href: "/monitoring", icon: MapPin, permission: "org:read" },
      { title: "Clubs", href: "/monitoring/clubs", icon: Building2, permission: "org:read" },
      { title: "Structure", href: "/organisation", icon: Building2, permission: "org:read" },
      { title: "Affiliations", href: "/organisation/affiliations", icon: Link2, permission: "org:read" },
    ],
  },
  {
    title: "Match operations",
    items: [
      { title: "Ticket requests", href: "/requests", icon: FileText, permission: "requests:read" },
      { title: "Requesters", href: "/requesters", icon: Users, permission: "requests:read" },
      { title: "Allocations", href: "/allocations", icon: Package, permission: "allocations:read" },
      { title: "Distribution", href: "/distribution", icon: Truck, permission: "distribution:read" },
      { title: "Gate scanning", href: "/gate-scan", icon: QrCode, permission: "distribution:read" },
      { title: "Ticket stock", href: "/inventory", icon: Ticket, permission: "inventory:read" },
      { title: "Quotas", href: "/quotas", icon: Shield, permission: "quotas:read" },
      { title: "Ticket settings", href: "/admin/quota-templates", icon: Layers3, permission: "quotas:read" },
      { title: "Approval rules", href: "/admin/workflows", icon: GitBranch, permission: "approvals:read" },
    ],
  },
  {
    title: "Office",
    items: [
      { title: "People register", href: "/people", icon: Users },
      { title: "Meetings & decisions", href: "/meetings", icon: Gavel, permission: "org:read" },
      { title: "Positions", href: "/organisation/positions", icon: UserCog, permission: "org:read" },
      { title: "Appointments", href: "/organisation/appointments", icon: Briefcase, permission: "org:read" },
      { title: "Give access", href: "/organisation/grants", icon: ShieldCheck, permission: "org:read" },
    ],
  },
  {
    title: "Finance & facilities",
    items: [
      { title: "Revenue", href: "/revenue", icon: IndianRupee, permission: "reports:read" },
      { title: "Check ticket totals", href: "/reconciliation", icon: Scale, permission: "reports:read" },
      { title: "Grounds & venues", href: "/admin/venues", icon: Building2, permission: "matches:read" },
    ],
  },
  {
    title: "Reports",
    items: [
      { title: "Reports", href: "/reports", icon: BarChart3, permission: "reports:read" },
      { title: "Change history", href: "/audit", icon: Database, permission: "audit:read" },
    ],
  },
  {
    title: "Settings",
    items: [
      { title: "User accounts", href: "/admin/users", icon: UserCog, permission: "users:read" },
      { title: "Roles & permissions", href: "/admin/roles", icon: Shield, permission: "roles:read" },
      { title: "Association settings", href: "/admin/tenant-settings", icon: Building2, permission: "settings:read" },
      { title: "System settings", href: "/admin/settings", icon: Settings, permission: "settings:read" },
      { title: "Integrations", href: "/admin/integrations", icon: Plug, permission: "settings:read" },
      { title: "Import & export", href: "/admin/import-export", icon: FolderOpen, permission: "requests:bulk_import" },
    ],
  },
  {
    title: "Platform",
    items: [
      { title: "Associations", href: "/platform/tenants", icon: Building2, platformOnly: true },
      { title: "Onboard an association", href: "/platform/onboard", icon: UserPlus, platformOnly: true },
    ],
  },
]

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`)
}

/**
 * Every href that contains the current path. Used to find the single most specific one.
 *
 * A prefix test alone highlights parents and children together: /selection/review matches both
 * "Selection" (/selection) and "Squad review" (/selection/review), so two entries lit up at once
 * and the user could not tell where they were. Only the deepest match is treated as the current
 * page; the parent stays highlighted only in the weaker sense of "a group I am inside".
 */
function matchesAll(pathname: string, hrefs: readonly string[]) {
  return hrefs.filter((href) => isActive(pathname, href))
}

/** Whether this href is the most specific thing matching the current path. */
function isCurrentPage(pathname: string, href: string, allHrefs: readonly string[]) {
  const matched = matchesAll(pathname, allHrefs)
  if (matched.length === 0) return false
  // Longest href wins; a tie means two entries share a path, which should not happen.
  return href === matched.reduce((best, candidate) => (candidate.length > best.length ? candidate : best))
}

export function Sidebar({ mobileOpen, onClose }: SidebarProps) {
  const pathname = usePathname()
  const { session } = useSession()
  const [collapsed, setCollapsed] = React.useState(false)
  const [activeRole, setActiveRole] = React.useState<string | null>(null)
  const navRef = React.useRef<HTMLDivElement>(null)

  // A platform administrator has no tenant and holds SUPER_ADMIN. Tenant navigation is unchanged:
  // `platformOnly` items are dropped for everyone else, and the permission check below is the same as before.
  const isPlatformAdministrator = session?.tenantId === null && session.roles.includes("SUPER_ADMIN")

  // The roles the user holds; the active one drives the sidebar order. When the session changes,
  // fall back to the first role. A person with one role has no switcher.
  const roles = session?.roles ?? []
  const primaryRole = activeRole && roles.includes(activeRole) ? activeRole : (roles[0] ?? "")

  // Permission filtering preserved: same permission strings, same check. Within the Players group
  // the items are then reordered so the session's primary role surfaces its own modules first —
  // a title alone never confers authority, but the modules a role leads with come to the front.
  const groups = React.useMemo(
    () => navigation
      .map((group) => {
        const filtered = group.items.filter((item) =>
          (!item.platformOnly || isPlatformAdministrator)
          && (!item.permission || session?.permissions.includes(item.permission))
        )
        const items = group.title === "Players"
          ? orderByRole(filtered.map((i) => i.href), primaryRole).map((href) => filtered.find((i) => i.href === href)!).filter(Boolean)
          : filtered
        return { ...group, items }
      })
      .filter((group) => group.items.length > 0),
    [session?.permissions, session?.roles, isPlatformAdministrator, primaryRole]
  )

  // Every href in the navigation, so an item can tell whether it is the most specific match for
  // the current path rather than merely a prefix of it.
  const allHrefs = React.useMemo(
    () => navigation.flatMap((group) => group.items.map((item) => item.href)),
    [navigation],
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
      "fixed left-0 top-0 z-50 flex h-dvh flex-col border-r bg-card shadow-cricket transition-[width,transform] duration-200 ease-in-out",
      collapsed ? "w-16" : "w-64",
      mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
    )} aria-label="Application navigation">
      {/* Brand header. Ink, to match the logo's own dark surface. The artwork is the supplied
          Behindplay mark: the inverted lockup when expanded, the monogram on a light tile when
          collapsed to icons. On the narrow-screen drawer the sidebar is never collapsed, so the
          lockup is what is shown there. Collapsed to icons, the 64px column cannot hold the mark and
          the control side by side, so the mark sits above the control and the header is tall enough
          for both to keep their full size. */}
      <div className={cn(
        "relative flex h-16 shrink-0 items-center justify-between gap-2 overflow-hidden border-b border-white/10 bg-brand-ink px-3",
        collapsed && "lg:h-28 lg:flex-col lg:justify-center lg:gap-1 lg:px-2"
      )}>
        <Link
          href="/dashboard"
          onClick={onClose}
          aria-label="Behindplay — dashboard"
          className={cn("relative flex shrink-0 items-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan", collapsed ? "lg:mx-auto" : "min-w-0 flex-1")}
        >
          {collapsed ? (
            <>
              {/* Visible on narrow screens, where the drawer is never collapsed. */}
              <span className="flex min-w-0 flex-1 items-center lg:hidden"><BrandLogo on="dark" height={26} decorative className="h-[26px] w-auto" /></span>
              <BrandLogo mark="monogram" on="dark" height={36} decorative className="hidden lg:inline-flex" />
            </>
          ) : (
            <BrandLogo on="dark" height={26} decorative className="h-[26px] w-auto" />
          )}
        </Link>
        {/* The control sits on the ink brand header, so it carries its own light colour: the ghost
            variant has none, and the inherited text colour is nearly invisible on ink. */}
        <Button variant="ghost" size="icon" onClick={() => setCollapsed(!collapsed)} className={cn("hidden text-white hover:bg-white/15 hover:text-white lg:flex", collapsed && "mx-auto")} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-pressed={collapsed}>
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </Button>
      </div>
      <nav ref={navRef} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset" aria-label="Main navigation">
        {collapsed ? (
          // Collapse-to-icons mode: flat icon list, groups flattened away.
          <ul className="space-y-1">
            {groups.flatMap((group) => group.items).map((item) => {
              const active = isCurrentPage(pathname, item.href, allHrefs)
              return <li key={item.href}>
                <Link href={item.href} onClick={onClose} aria-current={active ? "page" : undefined} title={item.title} className={cn(
                  "flex items-center justify-center rounded-lg px-2 py-2 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20" : "text-muted-foreground hover:bg-surface-subtle hover:text-foreground"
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
                      groupActive ? "bg-primary/10 text-primary border border-primary/20" : "text-muted-foreground hover:bg-surface-subtle hover:text-foreground"
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate text-left">{group.title}</span>
                    <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground">{group.items.length}</span>
                    <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 transition-transform duration-200", open && "rotate-180")} aria-hidden="true" />
                  </button>
                  <div id={groupId} hidden={!open}>
                    <ul className="space-y-0.5 pt-0.5">
                      {group.items.map((item) => {
                        const active = isCurrentPage(pathname, item.href, allHrefs)
                        return <li key={item.href}>
                          <Link href={item.href} onClick={onClose} aria-current={active ? "page" : undefined} className={cn(
                            "flex items-center gap-3 rounded-lg px-3 py-1.5 pl-5 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            active ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20" : "text-muted-foreground hover:bg-surface-subtle hover:text-foreground"
                          )}>
                            <item.icon className={cn("h-4 w-4 shrink-0", active ? "text-white" : "text-muted-foreground")} aria-hidden="true" />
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
        {!collapsed && (
          <div className="mb-3 min-w-0">
            {/* Active-role switcher: a person holding two roles flips the sidebar's priorities here.
                One role = a plain label; several roles = an interactive pill row. */}
            {roles.length > 1 ? (
              <div className="mb-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Active role">
                {roles.map((role) => {
                  const active = role === primaryRole
                  return (
                    <button
                      key={role}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setActiveRole(role)}
                      className={cn(
                        "rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active
                          ? "border-primary bg-primary text-primary-foreground shadow-sm"
                          : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"
                      )}
                    >
                      {role.replace(/_/g, " ")}
                    </button>
                  )
                })}
              </div>
            ) : (
              primaryRole && <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{primaryRole.replace(/_/g, " ")}</p>
            )}
            <Link href="/profile" onClick={onClose} className="block rounded-md p-1 -m-1 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" title="Profile & password">
              <p className="truncate text-sm font-medium">{session?.fullName || "Signed-in user"}</p>
              <p className="truncate text-xs text-muted-foreground">{session?.email || ""}</p>
            </Link>
          </div>
        )}
        <LogoutButton collapsed={collapsed} />
      </div>
    </aside>
  )
}
