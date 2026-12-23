import * as React from "react"
import { cn } from "@/lib/utils"

export interface GradientBorderCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode
  gradientClassName?: string
}

export function GradientBorderCard({
  children,
  className,
  gradientClassName = "from-cricket-blue via-cricket-gold to-teal-500",
  ...props
}: GradientBorderCardProps) {
  return (
    <div
      className={cn(
        "group relative rounded-2xl p-[1px] transition-all duration-300 hover:scale-[1.01] hover:shadow-2xl",
        className
      )}
      {...props}
    >
      <div
        className={cn(
          "absolute inset-0 rounded-2xl bg-gradient-to-r opacity-70 blur-sm transition-opacity duration-300 group-hover:opacity-100",
          gradientClassName
        )}
        aria-hidden="true"
      />
      <div className="relative h-full w-full rounded-2xl bg-card p-6 text-card-foreground shadow-xl backdrop-blur-xl">
        {children}
      </div>
    </div>
  )
}
