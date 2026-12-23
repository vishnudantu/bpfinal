"use client"

import * as React from "react"
import Link from "next/link"
import { BrandLogo } from "@/components/brand/brand-logo"

export const LANDING_SECTIONS = [
  { href: "#workflow", label: "How it works" },
  { href: "#capabilities", label: "Capabilities" },
  { href: "#security", label: "Security" },
  { href: "#audiences", label: "Who it serves" },
] as const

/**
 * The landing page's navigation. A client component only because the narrow-screen menu opens
 * and closes; it is otherwise a plain list of links, each with a real destination.
 */
export function SiteHeader() {
  const [open, setOpen] = React.useState(false)
  const panelId = React.useId()

  const close = () => setOpen(false)

  return (
    <header className="sticky top-0 z-40 border-b border-brand-ink/10 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-4 sm:px-6 lg:h-20">
        <Link href="/" className="rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2" onClick={close}>
          <BrandLogo height={26} label="Behindplay" className="h-[26px] w-auto sm:h-7" />
        </Link>

        <nav aria-label="Primary" className="hidden items-center gap-7 md:flex">
          {LANDING_SECTIONS.map((section) => (
            <a
              key={section.href}
              href={section.href}
              className="rounded-sm text-sm font-medium text-brand-ink/70 transition-colors hover:text-brand-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan"
            >
              {section.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <Link
            href="/login"
            className="inline-flex h-10 items-center rounded-full bg-brand-ink px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-ink/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2"
          >
            Sign in
          </Link>
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls={panelId}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-brand-ink/15 text-brand-ink md:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan"
          >
            <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              {open ? <><path d="M4 4l10 10M14 4L4 14" /></> : <><path d="M2.5 4.5h13M2.5 9h13M2.5 13.5h13" /></>}
            </svg>
          </button>
        </div>
      </div>

      {open && (
        <nav
          id={panelId}
          aria-label="Primary, narrow screen"
          className="border-t border-brand-ink/10 bg-white px-4 pb-5 pt-3 md:hidden"
        >
          <ul className="grid gap-1">
            {LANDING_SECTIONS.map((section) => (
              <li key={section.href}>
                <a
                  href={section.href}
                  onClick={close}
                  className="block rounded-lg px-3 py-3 text-base font-medium text-brand-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan"
                >
                  {section.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </header>
  )
}
