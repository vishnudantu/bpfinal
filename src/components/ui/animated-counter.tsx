"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

export interface AnimatedCounterProps {
  value: number
  prefix?: string
  suffix?: string
  decimals?: number
  duration?: number
  className?: string
}

export function AnimatedCounter({
  value,
  prefix = "",
  suffix = "",
  decimals = 0,
  duration = 1000,
  className,
}: AnimatedCounterProps) {
  const [displayValue, setDisplayValue] = React.useState(0)
  const startTime = React.useRef<number | null>(null)

  React.useEffect(() => {
    let animationFrameId: number

    const updateCounter = (timestamp: number) => {
      if (!startTime.current) startTime.current = timestamp
      const progress = Math.min((timestamp - startTime.current) / duration, 1)

      // Ease out expo
      const easeProgress = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress)

      const current = easeProgress * value
      setDisplayValue(current)

      if (progress < 1) {
        animationFrameId = requestAnimationFrame(updateCounter)
      }
    }

    startTime.current = null
    animationFrameId = requestAnimationFrame(updateCounter)

    return () => cancelAnimationFrame(animationFrameId)
  }, [value, duration])

  return (
    <span className={cn("tabular-nums", className)}>
      {prefix}
      {displayValue.toFixed(decimals)}
      {suffix}
    </span>
  )
}
