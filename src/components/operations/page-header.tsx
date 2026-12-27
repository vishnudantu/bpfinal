import { RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

interface PageHeaderProps {
  title: string
  description: string
  eyebrow?: string
  actions?: React.ReactNode
  onRefresh?: () => void
  refreshing?: boolean
}

export function PageHeader({
  title,
  description,
  eyebrow = "Operations",
  actions,
  onRefresh,
  refreshing,
}: PageHeaderProps) {
  return (
    <div className="surface-brand relative overflow-hidden rounded-2xl p-6 shadow-lg">
      {/* The gradient carries the page, so anything on it is white. The mesh and the bloom sit
          above it and below the text, which is why both are pointer-events-none and aria-hidden. */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-mesh opacity-30 mix-blend-overlay" aria-hidden="true" />
      <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-white/20 blur-3xl" aria-hidden="true" />
      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="mb-1 text-xs font-semibold uppercase tracking-[0.16em] text-white/80">{eyebrow}</p>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">{title}</h1>
          <p className="mt-1.5 max-w-3xl text-sm text-white/70">{description}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {onRefresh && (
            <Button type="button" variant="outline" size="sm" onClick={onRefresh} disabled={refreshing} className="border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white">
              <RefreshCw className={cn("mr-2 h-4 w-4", refreshing && "animate-spin")} aria-hidden="true" />
              Refresh
            </Button>
          )}
          {actions}
        </div>
      </div>
    </div>
  )
}
