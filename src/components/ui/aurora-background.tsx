import * as React from "react"
import { cn } from "@/lib/utils"

export function AuroraBackground({ className, children }: { className?: string; children?: React.ReactNode }) {
  return (
    <div className={cn("relative overflow-hidden bg-background", className)}>
      <div
        className="pointer-events-none absolute -top-40 left-1/4 h-96 w-96 rounded-full bg-blue-600/10 blur-[120px] dark:bg-blue-500/20"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute top-1/3 -right-20 h-96 w-96 rounded-full bg-amber-500/10 blur-[120px] dark:bg-amber-400/15"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-40 left-1/3 h-96 w-96 rounded-full bg-teal-500/10 blur-[120px] dark:bg-teal-400/15"
        aria-hidden="true"
      />
      <div className="relative z-10">{children}</div>
    </div>
  )
}
