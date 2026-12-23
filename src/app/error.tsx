"use client"

import * as React from "react"
import { BrandLogo } from "@/components/brand/brand-logo"

/**
 * Shown when a route fails to render. It must be a client component; the error is logged by the
 * router and is not shown to the user, because it can contain internal detail.
 */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  React.useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-5 px-6 text-center">
      <BrandLogo mark="monogram" height={48} decorative />
      <h1 className="font-display text-2xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="max-w-md text-base text-muted-foreground">
        This page could not be displayed. Your data has not been changed. Try again, or sign out and back in.
      </p>
      <button
        type="button"
        onClick={reset}
        className="inline-flex h-11 items-center rounded-full bg-brand-ink px-6 text-sm font-semibold text-white transition-colors hover:bg-brand-ink/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2"
      >
        Try again
      </button>
    </div>
  )
}
