"use client"

import Link from "next/link"
import { motion, useScroll, useSpring, useTransform, useInView } from "motion/react"
import { useRef } from "react"
import { BrandLogo } from "@/components/brand/brand-logo"
import { RequestRecord } from "@/components/landing/request-record"
import { SiteHeader } from "@/components/landing/site-header"

/* How a request moves. State names are the application's own. `colour` is the pure logo colour,
   used for the rule above each step; `textColour` is the same accent darkened for text. */
const WORKFLOW = [
  { number: "01", stage: "Submission", title: "A request arrives with everything attached", body: "A requester asks for tickets against a match and a category. The request records who asked, for whom, how many and of what kind, and reserves nothing until it is approved.", colour: "var(--brand-cyan)", textColour: "var(--brand-cyan-text)" },
  { number: "02", stage: "Review", title: "Each step is decided by the right person", body: "The workflow moves the request through its steps in order. Approvers see stock and quota beside the request, and can approve in full, approve in part, or return it for clarification.", colour: "var(--brand-violet)", textColour: "var(--brand-violet-text)" },
  { number: "03", stage: "Approval", title: "The last approval creates the allocation", body: "When the final step is approved, the allocation is created and confirmed in the same transaction. Stock and quota move together, or not at all.", colour: "var(--brand-orange)", textColour: "var(--brand-orange-text)" },
  { number: "04", stage: "Fulfilment", title: "Tickets are issued, handed over and scanned", body: "Allocation becomes delivery: issues are recorded against the allocation, handovers are tracked, and each ticket is validated when it is scanned at the gate.", colour: "var(--brand-pink)", textColour: "var(--brand-pink-text)" },
] as const

const CAPABILITIES = [
  { title: "Tenant administration", body: "Each association or operator works in its own space, on its own address, with its own users, roles and branding. A tenant administrator manages their people without reaching anyone else's." },
  { title: "Venues and matches", body: "Venues, stands, ticket categories and matches are set up once. Every request, quota and inventory pool refers back to them, so figures always belong to a real fixture." },
  { title: "Ticket requests and approvals", body: "Requests are logged with their source and priority, then decided through ordered approval steps. Each step can be assigned to a role or a named person, with a deadline and escalation." },
  { title: "Quotas and inventory", body: "Quota pools cap who may receive how many. Inventory pools hold what each stand and category can supply. Approvers see both before they decide, and the numbers only change on approval." },
  { title: "Distribution and gate scanning", body: "Allocations are issued and handed over with a record at each step. At the gate, staff scan tickets with a device camera; a ticket that has already been used is refused." },
  { title: "Reporting and audit", body: "Operational reports can be exported as CSV or Excel for the match in hand. Every decision is written to an audit trail with the actor, the time and the fields that changed." },
  { title: "Two-factor authentication", body: "Accounts can be protected with an authenticator app. A correct password is not enough on its own: sign-in finishes only when the second factor is verified." },
] as const

const AUDIENCES = ["State and provincial associations", "National federations", "Leagues and franchise competitions", "Stadium and venue operators", "Event and tournament organisers"] as const

/** A section that fades and slides up the first time it scrolls into view. */
function Reveal({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { once: true, margin: "-80px" })
  return (
    <motion.div
      ref={ref}
      className={className}
      initial={{ opacity: 0, y: 28 }}
      animate={inView ? { opacity: 1, y: 0 } : undefined}
      transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  )
}

export default function PublicHomePage() {
  const year = new Date().getFullYear()

  // A scroll-linked progress bar under the header, and a spring for its width.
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
        {/* Hero */}
        <section className="relative overflow-hidden bg-brand-ink text-white">
          <div className="mx-auto grid max-w-6xl gap-12 px-4 pb-16 pt-14 sm:px-6 md:pt-20 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-center lg:gap-10 lg:pb-24 lg:pt-24">
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
            >
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-cyan">Sports administration and operations</p>
              <h1 className="mt-5 font-display text-4xl font-semibold leading-[1.06] tracking-tight sm:text-5xl lg:text-[3.5rem]">
                Every ticket decision, on one record.
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/75">
                Behindplay takes a ticket request from submission through review, approval and fulfilment, and keeps stock, quota and accountability with it the whole way.
              </p>
              <div className="mt-9 flex flex-wrap gap-3">
                <Link href="/login" className="inline-flex h-12 items-center rounded-full bg-white px-6 text-sm font-semibold text-brand-ink transition-colors hover:bg-white/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-ink">
                  Sign in
                </Link>
                <a href="#workflow" className="inline-flex h-12 items-center rounded-full border border-white/25 px-6 text-sm font-semibold text-white transition-colors hover:border-white/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-ink">
                  See how a request moves
                </a>
              </div>
            </motion.div>

            {/* A kinetic cricket delivery: a ball arcs from a hand into the product record. */}
            <div className="relative">
              <div aria-hidden="true" className="absolute -inset-x-6 -bottom-10 -top-10 rounded-[2.5rem] opacity-60 blur-3xl" style={{ background: "radial-gradient(closest-side at 18% 22%, rgb(0 174 237 / 0.32), transparent), radial-gradient(closest-side at 84% 30%, rgb(92 41 244 / 0.36), transparent), radial-gradient(closest-side at 70% 88%, rgb(255 22 93 / 0.26), transparent), radial-gradient(closest-side at 20% 86%, rgb(255 113 0 / 0.24), transparent)" }} />
              {/* The ball. */}
              <motion.span
                aria-hidden="true"
                className="absolute left-[12%] top-[18%] z-10 hidden h-5 w-5 rounded-full shadow-[inset_-3px_-3px_6px_rgba(0,0,0,0.4)] sm:block"
                style={{ background: "radial-gradient(circle at 35% 30%, #ffd9c0, #c0392b 70%)" }}
                animate={{ x: [0, 120, 240, 320], y: [0, -70, -70, -6] }}
                transition={{ duration: 3.2, repeat: Infinity, repeatType: "reverse", ease: "easeInOut" }}
              />
              {/* The seam trail. */}
              <motion.span
                aria-hidden="true"
                className="absolute left-[12%] top-[18%] z-0 hidden h-24 w-32 -rotate-[30deg] rounded-full border-t border-white/20 sm:block"
                animate={{ opacity: [0, 0.7, 0] }}
                transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.7, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
              >
                <RequestRecord className="relative h-auto w-full max-w-[560px] drop-shadow-2xl lg:ml-auto" />
              </motion.div>
            </div>
          </div>
        </section>

        {/* Workflow */}
        <section id="workflow" className="scroll-mt-20 border-b border-brand-ink/10">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-24">
            <Reveal>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-ink-secondary">How it works</p>
              <h2 className="mt-4 max-w-3xl font-display text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
                From a request in the inbox to a ticket scanned at the gate
              </h2>
              <p className="mt-5 max-w-2xl text-lg leading-relaxed text-brand-ink/70">
                Four stages, one record. Nothing is reserved before approval and nothing is issued after it without the allocation behind it.
              </p>
            </Reveal>

            <ol className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
              {WORKFLOW.map((step, index) => (
                <motion.li
                  key={step.number}
                  className="relative border-t-2 pt-6"
                  style={{ borderColor: step.colour }}
                  initial={{ opacity: 0, y: 24 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-60px" }}
                  transition={{ duration: 0.5, delay: index * 0.08, ease: [0.22, 1, 0.36, 1] }}
                >
                  <div className="flex items-baseline justify-between">
                    <span className="font-display text-2xl font-semibold tabular-nums" style={{ color: step.textColour }}>{step.number}</span>
                    <span className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-ink-secondary">{step.stage}</span>
                  </div>
                  <h3 className="mt-4 text-lg font-semibold leading-snug">{step.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-brand-ink/70">{step.body}</p>
                  {index < WORKFLOW.length - 1 && <span aria-hidden="true" className="absolute -right-6 top-0 hidden h-0.5 w-6 lg:block" style={{ background: step.colour, opacity: 0.35 }} />}
                </motion.li>
              ))}
            </ol>
          </div>
        </section>

        {/* Capabilities */}
        <section id="capabilities" className="scroll-mt-20 bg-[#f6f6f8]">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-24">
            <Reveal>
              <div className="max-w-2xl">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-ink-secondary">Capabilities</p>
                <h2 className="mt-4 font-display text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">Built around the work of allocating tickets</h2>
                <p className="mt-5 text-lg leading-relaxed text-brand-ink/70">Not a general ticketing site. Behindplay is for the office that decides who gets which tickets, and has to show how that decision was made.</p>
              </div>
            </Reveal>

            <ul className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-brand-ink/10 bg-brand-ink/10 sm:grid-cols-2 lg:grid-cols-3">
              {CAPABILITIES.map((capability, index) => (
                <motion.li
                  key={capability.title}
                  className="bg-white p-6 sm:p-8"
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-40px" }}
                  transition={{ duration: 0.45, delay: (index % 3) * 0.07, ease: [0.22, 1, 0.36, 1] }}
                >
                  <h3 className="text-lg font-semibold leading-snug">{capability.title}</h3>
                  <p className="mt-3 text-sm leading-relaxed text-brand-ink/70">{capability.body}</p>
                </motion.li>
              ))}
              <motion.li className="flex items-end bg-brand-ink p-6 text-white sm:p-8" initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }} transition={{ duration: 0.5, delay: 0.15 }}>
                <div>
                  <p className="font-display text-xl font-semibold leading-snug">Each organisation sees only its own work.</p>
                  <a href="#security" className="mt-4 inline-flex items-center gap-1.5 rounded-sm text-sm font-semibold text-brand-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-ink">How isolation works <span aria-hidden="true">→</span></a>
                </div>
              </motion.li>
            </ul>
          </div>
        </section>

        {/* Security */}
        <section id="security" className="scroll-mt-20 border-y border-brand-ink/10">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 md:py-24 lg:grid-cols-2 lg:gap-16">
            <Reveal>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-ink-secondary">Security</p>
              <h2 className="mt-4 font-display text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">Separate by organisation, accountable by default</h2>
              <p className="mt-5 text-lg leading-relaxed text-brand-ink/70">Behindplay is shared software, not a shared record. Each organisation&apos;s data, users and sign-in are kept apart at every layer, and the decisions that change anything are written down.</p>
            </Reveal>

            <dl className="grid gap-x-8 gap-y-8 sm:grid-cols-2">
              {[
                { dt: "Your own address", dd: "Each organisation signs in on its own address. A session opened for one organisation is not accepted on another's." },
                { dt: "Isolated records", dd: "Requests, allocations and inventories belong to one organisation and are confined there by the database itself, not only by the screen." },
                { dt: "Roles that match the job", dd: "People see and do what their role allows. Approving, adjusting inventory and administering users are separate permissions." },
                { dt: "A trail behind every decision", dd: "Approvals and changes record who acted, when, and what changed. Sign-in can require a second factor." },
              ].map((item, index) => (
                <motion.div key={item.dt} initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-40px" }} transition={{ duration: 0.45, delay: index * 0.07 }}>
                  <dt className="text-base font-semibold">{item.dt}</dt>
                  <dd className="mt-2 text-sm leading-relaxed text-brand-ink/70">{item.dd}</dd>
                </motion.div>
              ))}
            </dl>
          </div>
        </section>

        {/* Audiences */}
        <section id="audiences" className="scroll-mt-20">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 md:py-24 lg:grid-cols-2 lg:gap-16">
            <Reveal>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-ink-secondary">Who it serves</p>
              <h2 className="mt-4 font-display text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">For the teams that allocate tickets, not the ones that sell them</h2>
              <p className="mt-5 text-lg leading-relaxed text-brand-ink/70">Behindplay is for complimentary and allocated tickets: the ones given to officials, guests, players, sponsors and stakeholders, where the question is who is entitled to what.</p>
            </Reveal>
            <ul className="grid gap-3 self-center sm:grid-cols-2">
              {AUDIENCES.map((audience, index) => (
                <motion.li key={audience} className="rounded-xl border border-brand-ink/12 bg-white px-5 py-4 text-base font-medium" initial={{ opacity: 0, scale: 0.96 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true, margin: "-40px" }} transition={{ duration: 0.4, delay: index * 0.05 }}>
                  {audience}
                </motion.li>
              ))}
            </ul>
          </div>
        </section>

        {/* Sign-in call to action */}
        <section className="bg-brand-ink text-white">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-8 px-4 py-16 sm:px-6 md:py-20 lg:flex-row lg:items-center lg:justify-between">
            <Reveal>
              <BrandLogo mark="monogram" on="dark" height={44} decorative className="mb-6" />
              <h2 className="font-display text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">Already working in Behindplay?</h2>
              <p className="mt-4 text-lg leading-relaxed text-white/75">Sign in on your organisation&apos;s address. Accounts are created by your administrator.</p>
            </Reveal>
            <Link href="/login" className="inline-flex h-12 shrink-0 items-center rounded-full bg-white px-8 text-sm font-semibold text-brand-ink transition-colors hover:bg-white/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-ink">Sign in</Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-brand-ink/10">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <BrandLogo height={20} label="Behindplay" />
            <span className="h-4 w-px bg-brand-ink/15" aria-hidden="true" />
            <span className="text-sm text-brand-ink-secondary">Sports administration and operations</span>
          </div>
          <div className="flex items-center gap-6 text-sm text-brand-ink-secondary">
            <Link href="/login" className="rounded-sm font-medium text-brand-ink hover:text-brand-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan">Sign in</Link>
            <span>© {year} Behindplay</span>
          </div>
        </div>
      </footer>
    </div>
  )
}
