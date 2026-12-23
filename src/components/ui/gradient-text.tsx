import * as React from "react"
import { cn } from "@/lib/utils"

export function GradientText({
  children,
  className,
  gradient = "from-cricket-blue via-cricket-gold to-teal-400 dark:from-blue-400 dark:via-amber-300 dark:to-teal-300",
}: {
  children: React.ReactNode
  className?: string
  gradient?: string
}) {
  return (
    <span
      className={cn(
        "bg-gradient-to-r bg-clip-text text-transparent font-extrabold tracking-tight",
        gradient,
        className
      )}
    >
      {children}
    </span>
  )
}
