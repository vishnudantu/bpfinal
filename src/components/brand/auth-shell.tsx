import * as React from "react"
import Link from "next/link"
import { BrandLogo } from "@/components/brand/brand-logo"

export interface AuthShellProps {
  /** What the person is doing, shown as the panel's headline. */
  title: string
  /** One line under the headline. */
  description: string
  children: React.ReactNode
}

const HIGHLIGHTS = [
  { title: "Requests and approvals", body: "Ticket requests decided through ordered approval steps.", colour: "var(--brand-cyan)" },
  { title: "Quotas and inventory", body: "Stock and quota checked before a decision is recorded.", colour: "var(--brand-violet)" },
  { title: "Distribution and the gate", body: "Issued tickets recorded, handed over and scanned.", colour: "var(--brand-orange)" },
] as const

/**
 * The frame around every sign-in step: sign-in itself and both second-factor screens.
 *
 * On a wide screen it is two panels: a dark branded panel on the left and the form on the right.
 * On a narrow screen the branded panel reduces to a header and the form takes the full width, so
 * nothing is squeezed beside it. The form is always first in reading order on narrow screens.
 *
 * The panel carries no instructions and no claims: only the product's name, what it is for, and
 * three neutral lines about what it does. It is the same for every tenant that signs in.
 */
/**
 * The frame around every sign-in step: sign-in itself and both second-factor screens.
 *
 * On a wide screen it is two panels: a dark branded panel on the left and the form on the right.
 * On a narrow screen the branded panel reduces to a header and the form takes the full width, so
 * nothing is squeezed beside it. The form is always first in reading order on narrow screens.
 *
 * The form panel keeps its own fixed colours and does not follow the theme. It is white with ink
 * text in both the light and the dark theme, because the branded panel beside it is always dark and
 * the pair is designed as one composition. Every colour inside the form is therefore set from the
 * form panel down: it never inherits the dark theme's near-white text, which on a white panel is
 * invisible.
 *
 * The panel carries no instructions and no claims: only the product's name, what it is for, and
 * three neutral lines about what it does. It is the same for every tenant that signs in.
 */
export function AuthShell({ title, description, children }: AuthShellProps) {
  return (
    <div className="grid min-h-dvh grid-cols-1 bg-white lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      {/* Branded panel: a full-height column on wide screens, a compact header on narrow ones. */}
      <aside className="relative overflow-hidden bg-brand-ink text-white lg:sticky lg:top-0 lg:h-dvh">
        {/* One restrained wash of the palette; purely decorative. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            background:
              "radial-gradient(60% 55% at 12% 8%, rgb(0 174 237 / 0.22), transparent 70%), radial-gradient(55% 50% at 92% 22%, rgb(92 41 244 / 0.30), transparent 70%), radial-gradient(50% 45% at 78% 96%, rgb(255 22 93 / 0.20), transparent 70%), radial-gradient(45% 40% at 8% 92%, rgb(255 113 0 / 0.20), transparent 70%)",
          }}
        />

        <div className="relative flex flex-col px-6 py-6 sm:px-10 lg:min-h-dvh lg:px-12 lg:py-12">
          <Link
            href="/"
            className="inline-flex w-fit rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-4 focus-visible:ring-offset-brand-ink"
          >
            <BrandLogo on="dark" height={28} label="Behindplay" className="h-7 w-auto sm:h-8" />
          </Link>

          <div className="mt-10 hidden lg:block lg:mt-auto">
            <h2 className="font-display text-3xl font-semibold leading-tight tracking-tight xl:text-4xl">
              Sports administration and operations
            </h2>
            <ul className="mt-10 space-y-6">
              {HIGHLIGHTS.map((item) => (
                <li key={item.title} className="grid grid-cols-[0.5rem_minmax(0,1fr)] gap-4">
                  <span aria-hidden="true" className="mt-2 h-2 w-2 rounded-full" style={{ background: item.colour }} />
                  <div>
                    <p className="text-base font-semibold">{item.title}</p>
                    <p className="mt-1 text-sm leading-relaxed text-white/70">{item.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {/* Compact wording for narrow screens, where the full panel is not shown. */}
          <p className="mt-3 text-sm text-white/70 lg:hidden">Sports administration and operations</p>
        </div>
      </aside>

      {/* The form. On narrow screens the branded header sits above it; on wide screens beside it.
          `data-auth-form` is the hook the colour rules below key on: it fixes ink text on white
          for everything inside, whichever theme the rest of the application is in. */}
      <main data-auth-form className="flex flex-1 flex-col bg-white px-4 pb-10 text-brand-ink sm:px-10 lg:min-h-dvh lg:items-center lg:justify-center lg:px-12 xl:px-20">
        <div className="w-full max-w-md py-8 sm:py-10">
          <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight text-brand-ink">{title}</h1>
          <p className="mt-2 text-base leading-relaxed text-brand-ink">{description}</p>
          <div className="mt-8">{children}</div>
        </div>
      </main>
    </div>
  )
}

/** A branded, static stand-in shown while a sign-in step is being prepared. */
export function AuthFallback() {
  return (
    <div className="grid min-h-dvh grid-cols-1 bg-white lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]" aria-busy="true">
      <aside className="bg-brand-ink px-6 py-6 sm:px-10 lg:sticky lg:top-0 lg:h-dvh lg:px-12 lg:py-12">
        <BrandLogo on="dark" height={32} label="Behindplay" className="h-8 w-auto" />
      </aside>
      <main data-auth-form className="flex flex-1 flex-col bg-white px-4 pb-10 text-brand-ink sm:px-10 lg:min-h-dvh lg:items-center lg:justify-center lg:px-12 xl:px-20">
        <div className="w-full max-w-md py-8 sm:py-10">
          <BrandLogo mark="monogram" height={44} decorative className="mb-6" />
          <p className="text-base text-brand-ink" role="status">
            <span className="sr-only">Loading</span>
            Preparing sign-in…
          </p>
        </div>
      </main>
    </div>
  )
}
