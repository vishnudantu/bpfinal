"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Bell, User, Menu, Moon, Sun, ChevronDown, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useTheme } from "next-themes"
import { useSession } from "@/hooks/use-session"
import { LogoutButton } from "./logout-button"
import { GlobalSearch } from "./global-search"

const routeTitles: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/matches": "Matches",
  "/admin/venues": "Venues",
  "/requests": "Requests",
  "/requests/new": "New Request",
  "/approvals": "Approvals",
  "/admin/workflows": "Approval Workflows",
  "/allocations": "Allocations",
  "/distribution": "Distribution",
  "/gate-scan": "Gate Scan",
  "/inventory": "Inventory",
  "/quotas": "Quotas",
  "/admin/quota-templates": "Quota Templates",
  "/requesters": "Requesters",
  "/reports": "Reports",
  "/revenue": "Revenue",
  "/reconciliation": "Reconciliation",
  "/audit": "Audit Logs",
  "/notifications": "Notifications",
  "/admin/users": "User Administration",
  "/admin/roles": "Roles & Permissions",
  "/admin/integrations": "Integrations",
  "/admin/settings": "System Settings",
  "/admin/import-export": "Import / Export",
  "/profile": "Profile",
}

export function Header({ onMenuClick }: { onMenuClick: () => void }) {
  const { theme, setTheme } = useTheme()
  const { session } = useSession()
  const pathname = usePathname()

  // Generate clean breadcrumbs from pathname
  const segments = pathname.split("/").filter(Boolean)
  const breadcrumbs = React.useMemo(() => {
    const list: { label: string; href: string }[] = [{ label: "Dashboard", href: "/dashboard" }]
    if (pathname === "/dashboard") return list

    let currentPath = ""
    for (const segment of segments) {
      currentPath += `/${segment}`
      // Skip duplicate dashboard
      if (currentPath === "/dashboard") continue
      const title = routeTitles[currentPath] || segment.charAt(0).toUpperCase() + segment.slice(1).replace(/-/g, " ")
      list.push({ label: title, href: currentPath })
    }
    return list
  }, [pathname, segments])

  return (
    <header className="sticky top-0 z-30 h-16 border-b border-border/60 bg-background/80 backdrop-blur-xl supports-[backdrop-filter]:bg-background/60">
      <div className="flex h-full items-center justify-between px-4 gap-4">
        {/* Cricket-blue accent line at the top of the header */}
        <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-cricket-blue via-cricket-gold to-cricket-blue" aria-hidden="true" />
        {/* Mobile Menu Button & Breadcrumbs / Context */}
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="ghost" size="icon" className="lg:hidden shrink-0" aria-label="Open menu" onClick={onMenuClick}>
            <Menu className="h-5 w-5" />
          </Button>

          <nav className="hidden md:flex items-center gap-1.5 text-sm font-medium min-w-0" aria-label="Breadcrumb">
            {breadcrumbs.map((crumb, index) => {
              const isLast = index === breadcrumbs.length - 1
              return (
                <React.Fragment key={crumb.href}>
                  {index > 0 && <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" aria-hidden="true" />}
                  {isLast ? (
                    <span className="truncate font-semibold text-foreground" aria-current="page">{crumb.label}</span>
                  ) : (
                    <Link href={crumb.href} className="truncate text-muted-foreground hover:text-foreground transition-colors">
                      {crumb.label}
                    </Link>
                  )}
                </React.Fragment>
              )
            })}
          </nav>
        </div>

        {/* Search */}
        <div className="flex-1 max-w-sm ml-auto"><GlobalSearch /></div>

        {/* Right Side Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Theme Toggle */}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            aria-label="Toggle theme"
            className="h-9 w-9"
          >
            <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
            <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
          </Button>

          {/* Notifications */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Notifications" className="h-9 w-9">
                <Bell className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-80">
              <DropdownMenuLabel>Notifications</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-sm" disabled>
                <p className="font-medium">No unread notifications</p>
                <p className="text-xs text-muted-foreground">Delivery providers are not configured for this local demo.</p>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href="/notifications" className="text-center text-sm">
                  View all notifications
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* User Menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="flex items-center gap-2 px-2 h-9">
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-cricket-blue to-cricket-blue-dark text-white shadow-sm">
                  <User className="h-3.5 w-3.5" />
                </div>
                <span className="hidden sm:block text-sm font-medium">{session?.fullName?.split(" ")[0]}</span>
                <ChevronDown className="h-3.5 w-3.5 hidden sm:block text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="font-normal">
                <div className="flex flex-col space-y-1">
                  <p className="text-sm font-medium leading-none">{session?.fullName}</p>
                  <p className="text-xs leading-none text-muted-foreground">{session?.email}</p>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{session?.roles?.join(", ") || "No active role"}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href="/profile" className="cursor-pointer">
                  <User className="mr-2 h-4 w-4" />
                  Profile & password
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <LogoutButton />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  )
}
