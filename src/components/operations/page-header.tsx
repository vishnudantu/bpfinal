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
    <div className="surface-brand ambient hero-bleed relative overflow-hidden rounded-none px-[max(1.5rem,calc(50vw-38rem))] py-10 shadow-lg sm:rounded-2xl sm:px-8">
      {/* Ambient light behind the hero. It sits below the gradient and above nothing: on a
          full-bleed surface it is what stops a wide flat band of colour reading as a banner
          from a website that stopped being redesigned in 2014. */}
      <div className="pointer-events-none absolute inset-0 opacity-70" aria-hidden="true"
           style={{ backgroundImage: "radial-gradient(50% 120% at 15% 0%, rgba(255,255,255,0.28), transparent 60%), radial-gradient(40% 100% at 85% 100%, rgba(0,0,0,0.18), transparent 60%)" }} />
      {/* The gradient carries the page, so anything on it is white. The mesh and the bloom sit
          above it and below the text, which is why both are pointer-events-none and aria-hidden. */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-mesh opacity-30 mix-blend-overlay" aria-hidden="true" />
      <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-white/20 blur-3xl" aria-hidden="true" />
      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="mb-1 text-xs font-semibold uppercase tracking-[0.16em] text-white/80">{eyebrow}</p>
          <h1 className="text-display text-white">{title}</h1>
          <p className="mt-1.5 max-w-3xl text-sm text-white/70">{description}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {onRefresh && (
            <Button type="button" variant="outline" size="sm" onClick={onRefresh} disabled={refreshing} className="tap-target border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white">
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
