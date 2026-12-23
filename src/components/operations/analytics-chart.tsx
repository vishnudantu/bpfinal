"use client"

import dynamic from "next/dynamic"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useTheme } from "next-themes"

const Chart = dynamic(() => import("react-apexcharts"), { ssr: false })

export interface AnalyticsChartProps {
  categories: string[]
  requestsSeries: number[]
  allocatedSeries: number[]
}

export function AnalyticsChart({ categories, requestsSeries, allocatedSeries }: AnalyticsChartProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === "dark"
  const hasData = categories.length > 0

  const options = {
    chart: {
      type: "area" as const,
      toolbar: { show: false },
      background: "transparent",
      fontFamily: "var(--font-inter), sans-serif",
    },
    colors: ["hsl(217, 91%, 25%)", "hsl(45, 93%, 53%)"],
    dataLabels: { enabled: false },
    stroke: { curve: "smooth" as const, width: 3 },
    fill: {
      type: "gradient",
      gradient: {
        shadeIntensity: 1,
        opacityFrom: 0.45,
        opacityTo: 0.05,
        stops: [0, 90, 100],
      },
    },
    xaxis: {
      categories,
      labels: {
        style: { colors: isDark ? "#94a3b8" : "#64748b", fontSize: "12px" },
      },
      axisBorder: { show: false },
      axisTicks: { show: false },
    },
    yaxis: {
      labels: {
        style: { colors: isDark ? "#94a3b8" : "#64748b", fontSize: "12px" },
      },
    },
    grid: {
      borderColor: isDark ? "#1e293b" : "#e2e8f0",
      strokeDashArray: 4,
    },
    tooltip: {
      theme: isDark ? ("dark" as const) : ("light" as const),
    },
    legend: {
      position: "top" as const,
      horizontalAlign: "right" as const,
      labels: { colors: isDark ? "#cbd5e1" : "#334155" },
    },
  }

  return (
    <Card className="shadow-card border border-border/50 bg-card/60 backdrop-blur-xl">
      <CardHeader>
        <CardTitle className="text-base font-semibold">Ticketing Demand & Allocation Velocity</CardTitle>
        <CardDescription className="text-xs text-muted-foreground">Historical conversion from requests to allocated seats across recent fixtures</CardDescription>
      </CardHeader>
      <CardContent>
        {hasData ? (
          <div className="h-[300px] w-full">
            <Chart
              options={options}
              series={[
                { name: "Requests Submitted", data: requestsSeries },
                { name: "Tickets Allocated", data: allocatedSeries },
              ]}
              type="area"
              height="100%"
              width="100%"
            />
          </div>
        ) : (
          <div className="flex h-[300px] items-center justify-center text-sm text-muted-foreground">
            No request data available yet.
          </div>
        )}
      </CardContent>
    </Card>
  )
}
