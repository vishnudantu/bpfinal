"use client"

import { motion } from "motion/react"
import type { LucideIcon } from "lucide-react"
import { CardContent } from "@/components/ui/card"
import { cn, formatNumber } from "@/lib/utils"

interface MetricCardProps {
  label: string
  value: number | string
  icon: LucideIcon
  description?: string
  tone?: "default" | "green" | "blue" | "amber" | "violet" | "red"
}

const tones = {
  default: "bg-muted text-foreground",
  green: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  blue: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  violet: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
  red: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300",
}

export function MetricCard({
  label,
  value,
  icon: Icon,
  description,
  tone = "default",
}: MetricCardProps) {
  const variants = {
    hidden: { opacity: 0, y: 20, scale: 0.95 },
    visible: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.4, ease: "easeOut" as const } },
  }

  return (
    <motion.div
      variants={variants}
      initial="hidden"
      animate="visible"
      whileHover={{ y: -2 }}
      className={cn(
        "group relative overflow-hidden rounded-xl border border-border/60 bg-card shadow-card",
        "transition-shadow duration-200 hover:shadow-card-hover",
      )}
    >
      {/* A hairline of the brand gradient across the top edge. It gives every card the same
          mark without putting a colour behind any text, which the cyan could not survive. */}
      <span aria-hidden="true" className="surface-brand absolute inset-x-0 top-0 h-[3px] opacity-70 transition-opacity duration-200 group-hover:opacity-100" />

      <CardContent className="flex items-center justify-between gap-3 p-4 pt-5">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
          <p className="mt-1.5 text-3xl font-bold tabular-nums tracking-tight">
            {typeof value === "number" ? formatNumber(value) : value}
          </p>
          {description && <p className="mt-1 text-xs leading-4 text-muted-foreground">{description}</p>}
        </div>
        <div className={cn("shrink-0 rounded-lg p-2.5 transition-transform duration-200 group-hover:scale-110", tones[tone])} aria-hidden="true">
          <Icon className="h-5 w-5" />
        </div>
      </CardContent>
    </motion.div>
  )
}
