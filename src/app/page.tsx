"use client"

import * as React from "react"
import Link from "next/link"
import { motion, useScroll, useSpring, useInView } from "motion/react"
import { useRef } from "react"
import {
  Sparkles,
  ArrowRight,
  BadgeCheck,
  Radio,
  GitBranch,
  ShieldCheck,
  Timer,
  Calendar,
  Activity,
  FileCheck2,
  Trophy,
  Users,
  MapPin,
  History,
  Share2,
  ClipboardCheck,
  Layers,
  Package,
  ScanLine,
  Building2,
  IndianRupee,
  Briefcase,
  Link2,
  UserCog,
  BarChart3,
  Database,
  Bell,
  Plug,
  Ticket,
} from "lucide-react"
import { BrandLogo } from "@/components/brand/brand-logo"
import { SiteHeader } from "@/components/landing/site-header"

/* --------------------------------------------------------------------------- */
/* Content                                                                      */
/* --------------------------------------------------------------------------- */

const MARQUEE = [
  "Competitions",
  "Selection review",
  "Registrations",
  "Officials",
  "Ticket requests",
  "Quotas & inventory",
  "Gate scanning",
  "State & district",
  "Audit trail",
  "Reports",
  "Notifications",
  "Two-factor sign-in",
] as const

/**
 * The full module catalogue, mirrored from the application's own navigation. No single module —
 * ticketing included — is the point; they sit on equal footing in one platform.
 */
const MODULE_GROUPS = [
  {
    heading: "Play the game",
    intro: "The sport itself, as it is played and decided.",
    accent: "var(--brand-cyan)",
    modules: [
      { icon: Calendar, name: "Competitions, teams & editions", tag: "Fixtures, seasons and their state, in one place" },
      { icon: Activity, name: "Matches & live state", tag: "The match and its result, recorded and final" },
      { icon: FileCheck2, name: "Scorecards", tag: "Innings, batting and bowling, as the game was played" },
      { icon: Trophy, name: "Selection & squad review", tag: "Nominations, and the questions the panel answers" },
      { icon: Users, name: "Officials & coaches", tag: "Who is appointed to what, and for how long" },
      { icon: MapPin, name: "Pathway & club workspace", tag: "The state of the sport, in your own space" },
      { icon: Radio, name: "Monitoring", tag: "The season at a glance, in real time" },
    ],
  },
  {
    heading: "Move the people",
    intro: "Who is registered, where they belong, and how it changes.",
    accent: "var(--brand-violet)",
    modules: [
      { icon: BadgeCheck, name: "Player & club registrations", tag: "Registers down to the district and the club" },
      { icon: History, name: "Registration actions", tag: "Every change to a registration, in order and in writing" },
      { icon: Share2, name: "Transfers & data units", tag: "Where a player belongs, and how they move" },
      { icon: ClipboardCheck, name: "Nominations & review", tag: "The right panel answers, with conflicts checked first" },
    ],
  },
  {
    heading: "Run the tickets",
    intro: "The allocation that has to be defensible, from ask to gate.",
    accent: "var(--brand-orange)",
    modules: [
      { icon: ClipboardCheck, name: "Requests & approvals", tag: "Asks logged with a source, decided step by step" },
      { icon: Layers, name: "Quotas, inventory & templates", tag: "Caps and stock that move only on approval" },
      { icon: Package, name: "Allocations & distribution", tag: "What was granted, where it went, and who moved it" },
      { icon: ScanLine, name: "Gate scanning", tag: "Tickets scanned at the gate; duplicates refused" },
      { icon: Building2, name: "Venues & stands", tag: "Every pool refers back to a real fixture and a real stand" },
      { icon: IndianRupee, name: "Revenue & reconciliation", tag: "The money that follows the tickets, line by line" },
    ],
  },
  {
    heading: "Run the office",
    intro: "The organisation itself, its people and its record.",
    accent: "var(--brand-pink)",
    modules: [
      { icon: Building2, name: "Organisation & structure", tag: "Your own space, address, people and positions" },
      { icon: Briefcase, name: "Positions, appointments & grants", tag: "What is conferred on whom, in writing" },
      { icon: Link2, name: "Affiliations", tag: "How the parts of the game relate to each other" },
      { icon: UserCog, name: "Users, roles & permissions", tag: "Who may see and do what, in writing" },
      { icon: BarChart3, name: "Reports & dashboards", tag: "The season's figures, ready in CSV or Excel" },
      { icon: Database, name: "Audit trail", tag: "Every decision, with who, when and what changed" },
      { icon: Bell, name: "Notifications", tag: "The right person reached, through the channel that works" },
      { icon: Plug, name: "Integrations & import/export", tag: "Your data and your systems, moving both ways" },
      { icon: Layers, name: "Tenant onboarding", tag: "Bring an association on in its own isolated workspace" },
    ],
  },
] as const

const MODULE_COUNT = MODULE_GROUPS.reduce((n, g) => n + g.modules.length, 0)

const STATS = [
  { value: MODULE_COUNT, suffix: " modules", label: "Across the game, the people, the tickets and the office — each a first-class citizen" },
  { value: 100, suffix: "%", label: "Of decisions written to a tamper-evident audit trail, with who, when and what changed" },
  { value: 1, suffix: " record", label: "Of truth that every module shares, so the season is never scattered across tools" },
] as const

/** Cross-cutting principles that apply to the whole platform, not to one module. */
const PRINCIPLES = [
  {
    icon: Database,
    title: "One record of truth",
    body: "Cricket, selection, registrations, tickets and the office all write to the same record. What one module decides, every other module can see — so the numbers always agree.",
  },
  {
    icon: Layers,
    title: "Turn modules on and off",
    body: "Every module is first-class but optional. Run only the corners of the office you need today; switch the rest on later without a migration.",
  },
  {
    icon: ShieldCheck,
    title: "Isolated by organisation",
    body: "Each association works in its own tenant on its own address, with its own users, roles and data — confined at the database, not just the screen.",
  },
  {
    icon: GitBranch,
    title: "Every decision in writing",
    body: "Nothing moves without a decision behind it, and every decision is written to the audit trail. You can always answer who did it, when, and why.",
  },
] as const

const AUDIENCES = [
  "State & provincial associations",
  "National federations",
  "Leagues & franchise competitions",
  "Stadium & venue operators",
  "Event & tournament organisers",
] as const

/** The tiles in the hero's module matrix — a picture of the platform as many modules, one record. */
const PANEL_MODULES = [
  { icon: Activity, label: "Cricket" },
  { icon: Trophy, label: "Selection" },
  { icon: BadgeCheck, label: "Registration" },
  { icon: Users, label: "Officials" },
  { icon: Ticket, label: "Tickets" },
  { icon: ScanLine, label: "Gate scan" },
  { icon: BarChart3, label: "Reports" },
  { icon: Database, label: "Audit" },
  { icon: Building2, label: "Tenants" },
] as const

/* --------------------------------------------------------------------------- */
/* Reusable animation pieces                                                    */
/* --------------------------------------------------------------------------- */

const EASE = [0.22, 1, 0.36, 1] as const

function Reveal({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { once: true, margin: "-80px" })
  return (
    <motion.div
      ref={ref}
      className={className}
      initial={{ opacity: 0, y: 28 }}
      animate={inView ? { opacity: 1, y: 0 } : undefined}
      transition={{ duration: 0.6, delay, ease: EASE }}
    >
      {children}
    </motion.div>
  )
}

/** A number that counts up from 0 the first time it scrolls into view. */
function CountUp({ value, suffix = "", duration = 1.6 }: { value: number; suffix?: string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true, margin: "-40px" })
  const [display, setDisplay] = React.useState(0)
  React.useEffect(() => {
    if (!inView) return
    let raf = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / (duration * 1000))
      const eased = 1 - Math.pow(1 - t, 3)
      setDisplay(Math.round(eased * value))
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [inView, value, duration])
  return (
    <span ref={ref} className="tabular-nums">
      {display}
      {suffix}
    </span>
  )
}

/** The hero's kinetic visual: a matrix of modules with a cricket ball arcing over it. */
function ModulesPanel() {
  return (
    <div className="relative" aria-hidden="true">
      {/* Glow behind the panel */}
      <motion.span
        className="absolute right-[6%] top-[6%] h-20 w-20 rounded-full bg-brand-cyan/20 blur-2xl"
        animate={{ opacity: [0.4, 0.9, 0.4], scale: [1, 1.18, 1] }}
        transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
      />
      {/* The ball arcs across the top of the matrix */}
      <motion.span
        className="absolute left-[6%] top-[10%] z-20 h-6 w-6 rounded-full shadow-[inset_-4px_-4px_8px_rgba(0,0,0,0.45)] sm:h-7 sm:w-7"
        style={{ background: "radial-gradient(circle at 35% 30%, #ffd9c0, #c0392b 70%)" }}
        animate={{ x: [0, 170, 330, 400, 0], y: [0, -34, -10, -34, 0] }}
        transition={{ duration: 5.2, repeat: Infinity, ease: "easeInOut" }}
      />
      {/* Seam trail */}
      <motion.span
        className="absolute left-[6%] top-[10%] z-10 h-24 w-40 -rotate-[24deg] rounded-full border-t-2 border-white/20"
        animate={{ opacity: [0, 0.7, 0] }}
        transition={{ duration: 5.2, repeat: Infinity, ease: "easeInOut" }}
      />

      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.8, delay: 0.2, ease: EASE }}
        className="relative overflow-hidden rounded-3xl border border-white/10 bg-white/[0.04] p-5 shadow-2xl backdrop-blur-sm sm:p-6"
        style={{ animation: "float-slow 7s ease-in-out infinite" }}
      >
        {/* Panel header */}
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-brand-cyan" />
            <span className="text-xs font-semibold uppercase tracking-[0.16em] text-white/60">Behindplay · live</span>
          </div>
          <span className="rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-medium uppercase tracking-wide text-white/50">
            {MODULE_COUNT} modules
          </span>
        </div>

        {/* The module matrix */}
        <div className="grid grid-cols-3 gap-2.5">
          {PANEL_MODULES.map((tile, i) => (
            <motion.div
              key={tile.label}
              className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-2 py-4 sm:py-5"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.3 + i * 0.06, ease: EASE }}
              whileHover={{ scale: 1.04 }}
            >
              <tile.icon className="h-5 w-5 text-brand-cyan" aria-hidden="true" />
              <span className="text-center text-[11px] font-medium leading-tight text-white/70">{tile.label}</span>
            </motion.div>
          ))}
        </div>

        {/* The record line beneath the matrix */}
        <div className="mt-4 flex items-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2.5 text-xs text-white/55">
          <GitBranch className="h-3.5 w-3.5 text-brand-violet" aria-hidden="true" />
          Every module writes to the same accountable record.
        </div>
      </motion.div>
    </div>
  )
}

/* --------------------------------------------------------------------------- */
/* Page                                                                         */
/* --------------------------------------------------------------------------- */

export default function PublicHomePage() {
  const year = new Date().getFullYear()
  const { scrollYProgress } = useScroll()
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 30, mass: 0.4 })

  return (
    <div className="flex min-h-dvh flex-col bg-white text-brand-ink">
      {/* Scroll progress */}
      <motion.div
        aria-hidden="true"
        className="fixed inset-x-0 top-0 z-50 h-0.5 origin-left bg-gradient-to-r from-brand-cyan via-brand-violet to-brand-orange"
        style={{ scaleX: progress }}
      />
      <SiteHeader />

      <main>
        {/* ------------------------------- HERO ------------------------------- */}
        <section className="relative flex min-h-[calc(100dvh-4rem)] items-center overflow-hidden bg-brand-ink text-white">
          {/* Stadium light sweep */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-70">
            <div className="absolute -top-40 left-1/2 h-[46rem] w-[46rem] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(0,174,237,0.28),transparent_70%)]" />
            <motion.div
              className="absolute inset-0"
              style={{ background: "radial-gradient(60rem 30rem at 80% 0%, rgba(92,41,244,0.22), transparent 60%)" }}
              animate={{ opacity: [0.5, 0.9, 0.5] }}
              transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
            />
            <div className="absolute left-[8%] top-[-6rem] h-[30rem] w-40 origin-top opacity-30" style={{ animation: "stadium-sweep 9s ease-in-out infinite" }}>
              <div className="h-full w-full bg-gradient-to-b from-brand-cyan/40 to-transparent blur-2xl" />
            </div>
            <div className="absolute right-[10%] top-[-8rem] h-[34rem] w-52 origin-top opacity-30" style={{ animation: "stadium-sweep 11s ease-in-out infinite reverse" }}>
              <div className="h-full w-full bg-gradient-to-b from-brand-violet/40 to-transparent blur-2xl" />
            </div>
          </div>

          <div className="relative mx-auto grid w-full max-w-7xl gap-12 px-4 pb-16 pt-14 sm:px-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-center lg:pb-24 lg:pt-24">
            <div>
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, ease: EASE }}
                className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-xs font-medium uppercase tracking-[0.2em] text-brand-cyan"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                The operating system for sports administration
              </motion.div>

              <motion.h1
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.7, delay: 0.08, ease: EASE }}
                className="mt-6 font-display text-4xl font-semibold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl"
              >
                One platform to{" "}
                <span className="bg-gradient-to-r from-brand-cyan via-brand-violet to-brand-orange bg-clip-text text-transparent">
                  run the whole game
                </span>
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.7, delay: 0.16, ease: EASE }}
                className="mt-6 max-w-2xl text-lg leading-relaxed text-white/70 sm:text-xl"
              >
                Behindplay is the operating system for sports administration — cricket, selection,
                registrations, officials, tickets and the office — every module the association
                actually runs, as first-class modules on one accountable record.
              </motion.p>

              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, delay: 0.24, ease: EASE }}
                className="mt-9 flex flex-wrap gap-3"
              >
                <Link
                  href="/login"
                  className="group inline-flex h-14 items-center gap-2 rounded-full bg-white px-8 text-base font-semibold text-brand-ink transition-transform hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-ink"
                >
                  Open the app
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>
                <a
                  href="#platform"
                  className="inline-flex h-14 items-center rounded-full border border-white/25 px-8 text-base font-semibold text-white transition-colors hover:border-white/70 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-ink"
                >
                  See the modules
                </a>
              </motion.div>

              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.8, delay: 0.4 }}
                className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-white/45"
              >
                <span className="inline-flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-brand-cyan" aria-hidden="true" /> Isolated per organisation</span>
                <span className="inline-flex items-center gap-2"><Radio className="h-4 w-4 text-brand-violet" aria-hidden="true" /> Live at the gate</span>
                <span className="inline-flex items-center gap-2"><GitBranch className="h-4 w-4 text-brand-orange" aria-hidden="true" /> Every step audited</span>
              </motion.div>
            </div>

            <ModulesPanel />
          </div>
        </section>

        {/* ---------------------------- MARQUEE -------------------------------- */}
        <div className="overflow-hidden border-y border-white/10 bg-brand-ink py-4 text-white/70" aria-hidden="true">
          <div className="landing-marquee flex w-max gap-8 whitespace-nowrap">
            {[...MARQUEE, ...MARQUEE].map((term, i) => (
              <span key={i} className="flex items-center gap-8 text-sm font-medium uppercase tracking-[0.18em]">
                {term}
                <span className="text-brand-cyan">•</span>
              </span>
            ))}
          </div>
        </div>

        {/* ----------------------------- TRANSFORMATION ------------------------ */}
        <section className="relative overflow-hidden py-20 sm:py-28">
          <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(40rem_20rem_at_50%_0%,rgba(0,174,237,0.06),transparent_70%)]" />
          <div className="relative mx-auto max-w-5xl px-4 text-center sm:px-6">
            <Reveal>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-ink-secondary">Why it changes the game</p>
              <h2 className="mx-auto mt-5 max-w-4xl font-display text-4xl font-semibold leading-[1.08] tracking-tight sm:text-6xl">
                From a wall of tools to{" "}
                <span className="bg-gradient-to-r from-brand-cyan via-brand-violet to-brand-orange bg-clip-text text-transparent">
                  one record of truth
                </span>
              </h2>
              <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-brand-ink/65">
                The cricket, the selection, the registrations, the tickets and the office each
                belong in one place — so the season is never scattered, and every number agrees.
              </p>
            </Reveal>

            <dl className="mt-16 grid gap-6 sm:grid-cols-3">
              {STATS.map((stat, i) => (
                <motion.div
                  key={stat.label}
                  initial={{ opacity: 0, y: 24 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-40px" }}
                  transition={{ duration: 0.5, delay: i * 0.08, ease: EASE }}
                  className="rounded-2xl border border-brand-ink/10 bg-white p-6 text-left shadow-sm"
                >
                  <dt className="font-display text-4xl font-semibold tabular-nums text-brand-ink sm:text-5xl">
                    <CountUp value={stat.value} suffix={stat.suffix} />
                  </dt>
                  <dd className="mt-3 text-sm leading-relaxed text-brand-ink/60">{stat.label}</dd>
                </motion.div>
              ))}
            </dl>
          </div>
        </section>

        {/* ------------------------------ MODULES ----------------------------- */}
        <section id="platform" className="scroll-mt-20 border-b border-brand-ink/10 py-20 sm:py-28">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <Reveal>
              <div className="mx-auto max-w-2xl text-center">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-ink-secondary">The platform</p>
                <h2 className="mt-4 font-display text-3xl font-semibold leading-tight tracking-tight sm:text-5xl">
                  One platform. A module for every corner of the office.
                </h2>
                <p className="mt-5 text-lg leading-relaxed text-brand-ink/65">
                  Each module does the work the office already does, and turns on only when you
                  need it. No module is the point — they all write to the same accountable record.
                </p>
              </div>
            </Reveal>

            <div className="mt-14 space-y-12">
              {MODULE_GROUPS.map((group, gi) => (
                <motion.div
                  key={group.heading}
                  initial={{ opacity: 0, y: 24 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-40px" }}
                  transition={{ duration: 0.5, delay: gi * 0.05, ease: EASE }}
                >
                  <div className="mb-6 flex flex-wrap items-baseline gap-3 border-b border-brand-ink/10 pb-4">
                    <h3 className="font-display text-2xl font-semibold sm:text-3xl">{group.heading}</h3>
                    <p className="text-sm text-brand-ink/55">{group.intro}</p>
                  </div>
                  <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {group.modules.map((module, index) => (
                      <motion.li
                        key={group.heading + module.name}
                        initial={{ opacity: 0, y: 16 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true, margin: "-30px" }}
                        transition={{ duration: 0.35, delay: (index % 3) * 0.05, ease: EASE }}
                        whileHover={{ y: -4 }}
                        className="group rounded-2xl border border-brand-ink/10 bg-white p-5 transition-shadow hover:shadow-lg"
                      >
                        <div className="flex items-start gap-3.5">
                          <div
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:scale-110"
                            style={{ background: `color-mix(in srgb, ${group.accent} 13%, white)`, color: group.accent }}
                          >
                            <module.icon className="h-5 w-5" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-base font-semibold">{module.name}</h4>
                            <p className="mt-1 text-sm leading-relaxed text-brand-ink/60">{module.tag}</p>
                          </div>
                        </div>
                      </motion.li>
                    ))}
                  </ul>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------- PRINCIPLES ---------------------------- */}
        <section id="capabilities" className="scroll-mt-20 bg-[#f6f6f8] py-20 sm:py-28">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <Reveal>
              <div className="mx-auto max-w-2xl text-center">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-ink-secondary">The principles</p>
                <h2 className="mt-4 font-display text-3xl font-semibold leading-tight tracking-tight sm:text-5xl">
                  What holds every module together
                </h2>
                <p className="mt-5 text-lg leading-relaxed text-brand-ink/65">
                  It is not the feature count that makes the platform work. It is the discipline
                  that runs through all of it.
                </p>
              </div>
            </Reveal>

            <ul className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {PRINCIPLES.map((principle, index) => (
                <motion.li
                  key={principle.title}
                  initial={{ opacity: 0, y: 24 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-40px" }}
                  transition={{ duration: 0.5, delay: (index % 4) * 0.07, ease: EASE }}
                  whileHover={{ y: -5 }}
                  className="group relative overflow-hidden rounded-2xl border border-brand-ink/10 bg-white p-6 transition-shadow hover:shadow-xl"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-ink text-brand-cyan">
                    <principle.icon className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h3 className="mt-5 text-lg font-semibold leading-snug">{principle.title}</h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-brand-ink/65">{principle.body}</p>
                </motion.li>
              ))}
            </ul>
          </div>
        </section>

        {/* ------------------------------ WORKFLOW ---------------------------- */}
        <section id="workflow" className="scroll-mt-20 border-b border-brand-ink/10 py-20 sm:py-28">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <Reveal>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-ink-secondary">Inside one module · ticketing</p>
              <h2 className="mt-4 max-w-3xl font-display text-3xl font-semibold leading-tight tracking-tight sm:text-5xl">
                From a request in the inbox to a ticket scanned at the gate
              </h2>
              <p className="mt-5 max-w-2xl text-lg leading-relaxed text-brand-ink/65">
                Ticketing is one of the modules, and its flow is the discipline every other one
                follows: a clear path, one record, and nothing moves without a decision behind it.
              </p>
            </Reveal>

            <ol className="mt-14 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { n: "01", stage: "Submission", body: "A request arrives with everything attached — who, for whom, how many, of what kind — and reserves nothing yet.", c: "var(--brand-cyan)" },
                { n: "02", stage: "Review", body: "The workflow moves it through its steps in order. Approvers see stock and quota beside it, and can approve in full, in part, or return it.", c: "var(--brand-violet)" },
                { n: "03", stage: "Approval", body: "The final approval creates the allocation and confirms it in the same transaction. Stock and quota move together, or not at all.", c: "var(--brand-orange)" },
                { n: "04", stage: "Fulfilment", body: "Tickets are issued and handed over, then scanned at the gate. A ticket already used is refused on the spot.", c: "var(--brand-pink)" },
              ].map((step, index) => (
                <motion.li
                  key={step.n}
                  className="relative border-t-2 pt-6"
                  style={{ borderColor: step.c }}
                  initial={{ opacity: 0, y: 24 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-60px" }}
                  transition={{ duration: 0.5, delay: index * 0.08, ease: EASE }}
                >
                  <div className="flex items-baseline justify-between">
                    <span className="font-display text-3xl font-semibold tabular-nums" style={{ color: step.c }}>{step.n}</span>
                    <span className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-ink-secondary">{step.stage}</span>
                  </div>
                  <p className="mt-4 text-base leading-relaxed text-brand-ink/70">{step.body}</p>
                  {index < 3 && <span aria-hidden="true" className="absolute -right-8 top-0 hidden h-0.5 w-8 lg:block" style={{ background: step.c, opacity: 0.35 }} />}
                </motion.li>
              ))}
            </ol>
          </div>
        </section>

        {/* ------------------------------ SECURITY ---------------------------- */}
        <section id="security" className="scroll-mt-20 border-y border-brand-ink/10 py-20 sm:py-28">
          <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-2 lg:gap-16">
            <Reveal>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-ink-secondary">Security</p>
              <h2 className="mt-4 font-display text-3xl font-semibold leading-tight tracking-tight sm:text-5xl">
                Separate by organisation, accountable by default
              </h2>
              <p className="mt-5 text-lg leading-relaxed text-brand-ink/65">
                Behindplay is shared software, not a shared record. Each organisation&apos;s data,
                people and sign-in are kept apart at every layer, and every decision that changes
                anything is written down.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                {[
                  { icon: ShieldCheck, label: "Row-level isolation" },
                  { icon: Timer, label: "Two-factor sign-in" },
                  { icon: Database, label: "Tamper-evident audit" },
                  { icon: BadgeCheck, label: "Roles that match the job" },
                ].map((chip) => (
                  <span key={chip.label} className="inline-flex items-center gap-2 rounded-full border border-brand-ink/15 bg-white px-4 py-2 text-sm font-medium text-brand-ink/80">
                    <chip.icon className="h-4 w-4 text-brand-cyan" aria-hidden="true" />
                    {chip.label}
                  </span>
                ))}
              </div>
            </Reveal>

            <dl className="grid gap-x-8 gap-y-8 self-center sm:grid-cols-2">
              {[
                { dt: "Your own address", dd: "Each organisation signs in on its own address. A session opened for one is not accepted on another's." },
                { dt: "Isolated records", dd: "Every module's records belong to one organisation and are confined there by the database itself." },
                { dt: "Roles that match the job", dd: "People see and do what their role allows. Approving, adjusting records and administering users are separate." },
                { dt: "A trail behind every decision", dd: "Approvals and changes record who acted, when, and what changed — and sign-in can require a second factor." },
              ].map((item, index) => (
                <motion.div
                  key={item.dt}
                  initial={{ opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-40px" }}
                  transition={{ duration: 0.45, delay: index * 0.07, ease: EASE }}
                >
                  <dt className="text-base font-semibold">{item.dt}</dt>
                  <dd className="mt-2 text-sm leading-relaxed text-brand-ink/65">{item.dd}</dd>
                </motion.div>
              ))}
            </dl>
          </div>
        </section>

        {/* ------------------------------ AUDIENCES --------------------------- */}
        <section id="audiences" className="scroll-mt-20 py-20 sm:py-28">
          <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-2 lg:gap-16">
            <Reveal>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-ink-secondary">Who it serves</p>
              <h2 className="mt-4 font-display text-3xl font-semibold leading-tight tracking-tight sm:text-5xl">
                For the office that runs the sport, not just the box office
              </h2>
              <p className="mt-5 text-lg leading-relaxed text-brand-ink/65">
                Behindplay is for the association that owns the whole game: who is selected, who
                is appointed, who is registered, who gets the ticket, and who can prove all of it.
              </p>
            </Reveal>
            <ul className="grid gap-3 self-center sm:grid-cols-2">
              {AUDIENCES.map((audience, index) => (
                <motion.li
                  key={audience}
                  className="rounded-xl border border-brand-ink/12 bg-white px-5 py-4 text-base font-medium"
                  initial={{ opacity: 0, scale: 0.96 }}
                  whileInView={{ opacity: 1, scale: 1 }}
                  viewport={{ once: true, margin: "-40px" }}
                  transition={{ duration: 0.4, delay: index * 0.05, ease: EASE }}
                >
                  {audience}
                </motion.li>
              ))}
            </ul>
          </div>
        </section>

        {/* ------------------------------- CTA --------------------------------- */}
        <section className="relative overflow-hidden bg-brand-ink py-20 text-white sm:py-24">
          <div aria-hidden="true" className="absolute inset-0 opacity-70">
            <div className="absolute -bottom-40 left-1/4 h-[28rem] w-[28rem] rounded-full bg-[radial-gradient(closest-side,rgba(92,41,244,0.35),transparent_70%)]" />
            <div className="absolute -top-32 right-1/4 h-[24rem] w-[24rem] rounded-full bg-[radial-gradient(closest-side,rgba(0,174,237,0.3),transparent_70%)]" />
          </div>
          <div className="relative mx-auto flex max-w-5xl flex-col items-center px-4 text-center sm:px-6">
            <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.6, ease: EASE }}>
              <h2 className="font-display text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">
                Ready to run the game?
              </h2>
              <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-white/70">
                Open the app on your organisation&apos;s address. Turn on the modules you need —
                accounts are created by your administrator, no setup on your side.
              </p>
              <div className="mt-9 flex flex-wrap justify-center gap-3">
                <Link
                  href="/login"
                  className="group inline-flex h-14 items-center gap-2 rounded-full bg-white px-8 text-base font-semibold text-brand-ink transition-transform hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-ink"
                >
                  Open the app
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>
              </div>
            </motion.div>
          </div>
        </section>
      </main>

      <footer className="border-t border-brand-ink/10 py-10">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <BrandLogo height={22} label="Behindplay" />
            <span className="hidden h-4 w-px bg-brand-ink/15 sm:block" aria-hidden="true" />
            <span className="text-sm text-brand-ink-secondary">The operating system for sports administration</span>
          </div>
          <div className="flex items-center gap-6 text-sm text-brand-ink-secondary">
            <Link href="/login" className="rounded-sm font-medium text-brand-ink transition-colors hover:text-brand-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan">Sign in</Link>
            <span>© {year} Behindplay</span>
          </div>
        </div>
      </footer>
    </div>
  )
}
