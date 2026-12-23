import * as React from "react"
import { cn } from "@/lib/utils"
import { Card, CardContent } from "@/components/ui/card"
import { AnimatedCounter } from "@/components/ui/animated-counter"

export interface StatCardProps {
  title: string
  value: number
  prefix?: string
  suffix?: string
  decimals?: number
  icon?: React.ComponentType<{ className?: string }>
  trend?: {
    value: number
    label: string
    isPositive?: boolean
  }
  description?: string
  className?: string
  gradient?: string
}

export function StatCard({
  title,
  value,
  prefix,
  suffix,
  decimals,
  icon: Icon,
  trend,
  description,
  className,
  gradient = "from-cricket-blue/10 via-card to-card dark:from-cricket-blue/20",
}: StatCardProps) {
  return (
    <Card className={cn("relative overflow-hidden border-border/60 bg-gradient-to-br shadow-lg hover:shadow-xl transition-all duration-300", gradient, className)}>
      <div className="absolute top-0 right-0 p-6 opacity-10 pointer-events-none">
        {Icon && <Icon className="h-24 w-24 text-primary" />}
      </div>
      <CardContent className="p-6">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</p>
          {Icon && (
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary shadow-sm">
              <Icon className="h-4.5 w-4.5" />
            </div>
          )}
        </div>
        <div className="mt-4 flex items-baseline gap-2">
          <div className="text-3xl font-extrabold tracking-tight text-foreground">
            <AnimatedCounter value={value} prefix={prefix} suffix={suffix} decimals={decimals} />
          </div>
          {trend && (
            <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold", trend.isPositive !== false ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300" : "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300")}>
              {trend.isPositive !== false ? "+" : ""}{trend.value}% {trend.label}
            </span>
          )}
        </div>
        {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
      </CardContent>
    </Card>
  )
}
