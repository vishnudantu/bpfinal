"use client"

import * as React from "react"
import Link from "next/link"
import { motion, useInView } from "motion/react"
import { useRef } from "react"
import {
  Activity,
  Trophy,
  BadgeCheck,
  Users,
  Ticket,
  ScanLine,
  BarChart3,
  ShieldCheck,
  GitBranch,
  Timer,
} from "lucide-react"
import { BrandLogo } from "@/components/brand/brand-logo"

/** The module chips the branded panel shows: the platform, not one module. */
const MODULE_CHIPS = [
  { icon: Activity, label: "Cricket" },
  { icon: Trophy, label: "Selection" },
  { icon: BadgeCheck, label: "Registration" },
  { icon: Users, label: "Officials" },
  { icon: Ticket, label: "Tickets" },
  { icon: ScanLine, label: "Gate scan" },
  { icon: BarChart3, label: "Reports" },
  { icon: GitBranch, label: "Audit" },
] as const

/** The trust line: what makes the platform safe to hand the whole game to. */
const TRUST = [
  { icon: ShieldCheck, label: "Isolated per organisation" },
  { icon: Timer, label: "Two-factor ready" },
  { icon: GitBranch, label: "Every decision audited" },
] as const

export interface AuthShellProps {
  /** What the person is doing, shown as the panel's headline. */
  title: string
  /** One line under the headline. */
  description: string
  children: React.ReactNode
}

/**
 * The frame around every sign-in step: sign-in itself, second factor, and password recovery.
 *
 * Two panels: a dark, branded panel on the left and the form on the right. On a narrow screen
 * the branded panel reduces to a compact header above the form, so nothing is squeezed. The
 * branded panel shows the platform message — the operating system for state sport, the modules
 * it carries, and what makes it safe — and is the same for every tenant that signs in.
 *
 * The form panel is deliberately calm: white, ink text, a soft shadow. The drama is on the
 * branded side; the side you type on stays quiet.
 */
export function AuthShell({ title, description, children }: AuthShellProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const panelInView = useInView(panelRef, { once: true, margin: "-40px" })

  return (
    <div className="grid min-h-dvh grid-cols-1 bg-white lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      {/* ---------------------------------- Branded panel ---------------------------------- */}
      <aside className="relative overflow-hidden bg-brand-ink text-white lg:sticky lg:top-0 lg:h-dvh">
        {/* The stadium light sweep */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-80">
          <div className="absolute -top-32 left-1/4 h-[30rem] w-[30rem] rounded-full bg-[radial-gradient(closest-side,rgba(0,174,237,0.3),transparent_70%)]" />
          <motion.div
            className="absolute inset-0"
            style={{ background: "radial-gradient(48rem 26rem at 85% 12%, rgba(92,41,244,0.26), transparent 62%)" }}
            animate={{ opacity: [0.45, 0.85, 0.45] }}
            transition={{ duration: 7, repeat: Infinity, ease: "easeInOut" }}
          />
          <div className="absolute bottom-[-6rem] right-[14%] h-[22rem] w-44 origin-bottom opacity-25" style={{ animation: "stadium-sweep 10s ease-in-out infinite" }}>
            <div className="h-full w-full bg-gradient-to-t from-brand-violet/40 to-transparent blur-2xl" />
          </div>
        </div>

        <div ref={panelRef} className="relative flex flex-col px-6 py-6 sm:px-10 lg:px-14 lg:py-12">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          >
            <Link
              href="/"
              className="inline-flex w-fit rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-4 focus-visible:ring-offset-brand-ink"
            >
              <BrandLogo on="dark" height={30} label="Behindplay" className="h-8 w-auto sm:h-9" />
            </Link>
          </motion.div>

          {/* The message. Hidden on narrow screens, where the compact line under the logo stands in. */}
          <div className="hidden lg:mt-12 lg:block">
            <motion.p
              initial={{ opacity: 0, y: 16 }}
              animate={panelInView ? { opacity: 1, y: 0 } : {}}
              transition={{ duration: 0.55, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
              className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-cyan"
            >
              The operating system for state sport
            </motion.p>
            <motion.h2
              initial={{ opacity: 0, y: 20 }}
              animate={panelInView ? { opacity: 1, y: 0 } : {}}
              transition={{ duration: 0.6, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
              className="mt-4 max-w-lg font-display text-4xl font-semibold leading-[1.08] tracking-tight xl:text-5xl"
            >
              Every module of the game,{" "}
              <span className="bg-gradient-to-r from-brand-cyan via-brand-violet to-brand-orange bg-clip-text text-transparent">
                one accountable record
              </span>
            </motion.h2>
            <motion.p
              initial={{ opacity: 0, y: 16 }}
              animate={panelInView ? { opacity: 1, y: 0 } : {}}
              transition={{ duration: 0.6, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="mt-5 max-w-md text-base leading-relaxed text-white/65"
            >
              Cricket, selection, registrations, officials, tickets and the office — each a
              first-class module, all writing to the same trusted record.
            </motion.p>

            {/* The modules, as a chip cloud. */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={panelInView ? { opacity: 1, y: 0 } : {}}
              transition={{ duration: 0.6, delay: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="mt-9 flex flex-wrap gap-2"
            >
              {MODULE_CHIPS.map((chip) => (
                <span
                  key={chip.label}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/75"
                >
                  <chip.icon className="h-3.5 w-3.5 text-brand-cyan" aria-hidden="true" />
                  {chip.label}
                </span>
              ))}
            </motion.div>

            {/* The trust line, anchored to the panel's bottom edge. */}
            <motion.ul
              initial={{ opacity: 0 }}
              animate={panelInView ? { opacity: 1 } : {}}
              transition={{ duration: 0.7, delay: 0.3, ease: [0.22, 1, 0.36, 1] }}
              className="mt-auto flex flex-wrap gap-x-6 gap-y-3 pt-12 text-sm text-white/50"
            >
              {TRUST.map((item) => (
                <li key={item.label} className="inline-flex items-center gap-2">
                  <item.icon className="h-4 w-4 text-brand-cyan" aria-hidden="true" />
                  {item.label}
                </li>
              ))}
            </motion.ul>
          </div>

          {/* The compact line, shown only where the full panel is not. */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="mt-4 lg:hidden"
          >
            <p className="text-sm font-medium text-brand-cyan">The operating system for state sport</p>
            <p className="mt-1 text-sm text-white/60">Every module of the game, one accountable record.</p>
          </motion.div>
        </div>
      </aside>

      {/* ---------------------------------- Form panel ---------------------------------- */}
      <main
        data-auth-form
        className="flex flex-1 flex-col bg-white px-4 pb-12 text-brand-ink sm:px-10 lg:min-h-dvh lg:items-center lg:justify-center lg:px-12 xl:px-20"
      >
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-md py-10 sm:py-12"
        >
          {/* A quiet card on wide screens; the form panel's calm is the point. */}
          <div className="rounded-2xl border border-brand-ink/8 bg-white p-6 shadow-[0_24px_60px_-24px_rgba(16,16,33,0.28)] sm:p-8">
            <span className="mb-5 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-brand-ink text-brand-cyan lg:hidden">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight text-brand-ink">{title}</h1>
            <p className="mt-2.5 text-base leading-relaxed text-brand-ink/65">{description}</p>
            <div className="mt-8">{children}</div>
          </div>
        </motion.div>
      </main>
    </div>
  )
}

/** A branded, static stand-in shown while a sign-in step is being prepared. */
export function AuthFallback() {
  return (
    <div className="grid min-h-dvh grid-cols-1 bg-white lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]" aria-busy="true">
      <aside className="relative overflow-hidden bg-brand-ink px-6 py-6 sm:px-10 lg:sticky lg:top-0 lg:h-dvh lg:px-12 lg:py-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{ background: "radial-gradient(60% 55% at 12% 8%, rgb(0 174 237 / 0.25), transparent 70%), radial-gradient(55% 50% at 92% 22%, rgb(92 41 244 / 0.30), transparent 70%)" }}
        />
        <div className="relative">
          <BrandLogo on="dark" height={32} label="Behindplay" className="h-8 w-auto" />
        </div>
      </aside>
      <main data-auth-form className="flex flex-1 flex-col bg-white px-4 pb-12 text-brand-ink sm:px-10 lg:min-h-dvh lg:items-center lg:justify-center lg:px-12 xl:px-20">
        <div className="w-full max-w-md py-10 sm:py-12">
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
