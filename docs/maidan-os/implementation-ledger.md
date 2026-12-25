# MAIDAN OS — implementation ledger

What was done, in order, with the commands that were run and what they returned. Newest entry
last. Nothing is recorded as done unless a command confirmed it.

Status words match `requirement-traceability.md`.

---

## 2026-12-25 — Slice 25: RLS fix on onboarding migrations

The two SaaS-owner migrations (`AdminInvitation`, `ProvisioningJob`) were applied to the
disposable DB without the tenant-isolation row-level security layer. The migration files
have now been corrected (RLS appended) and the delta applied directly to the DB.

**Paths changed**

| Path | Change |
|---|---|
| `prisma/migrations/20261224193834_maidan_admin_invitations/migration.sql` | +RLS: `AdminInvitation` ENABLE/FORCE + `tenant_isolation` policy |
| `prisma/migrations/20261224205708_maidan_password_reset_provisioning/migration.sql` | +RLS: `ProvisioningJob` only (PasswordResetToken is account-auth, no tenantId) |

**Commands and results**

| Command | Result |
|---|---|
| psql: ALTER TABLE + CREATE POLICY on AdminInvitation + ProvisioningJob | both ALTER TABLE + CREATE POLICY succeeded |
| psql: verify relrowsecurity | AdminInvitation=t, ProvisioningJob=t, PasswordResetToken=f (correct) |
| psql: count RLS tables | 76 enforced |
| `npx tsc --noEmit` | exit 0 |
| DB suites (admin-invitation, password-policy, tenant-scope-callers) | all green |

**Committed** as `6611908 fix(maidan-os): enforce RLS on admin invitation and provisioning tables`, pushed to `origin/maidan-os-programme`.

---

## 2026-12-25 — Slice 26: Academies and development (Release 3 — season administration)

**User journey.** A head coach creates an academy cohort in a season, adds players as active
members, schedules net sessions with a named coach, records attendance, captures skills
baselines (re-baselined as new rows, never edited), creates per-player development plans with
goals and review dates, and records dated reviews with a disposition. A release or progression
is recorded with its reason and preserves the membership history.

**Paths changed**

| Path | Change |
|---|---|
| `prisma/schema.prisma` | +7 models: `AcademyCohort`, `CohortMember`, `NetSession`, `SessionAttendance`, `SkillBaseline`, `DevelopmentPlan`, `DevelopmentReview` |
| `prisma/migrations/20261224210000_maidan_academies_development/` | new, applied to disposable DB (RLS + 3 user-naming triggers) |
| `src/lib/tenant-models.ts` | regenerated (76 → 83 models) |
| `src/lib/academies.ts` | new — createCohort, addCohortMember, endCohortMembership, scheduleNetSession, recordAttendance, recordBaseline, createDevelopmentPlan, recordReview |
| `src/app/api/academies/cohorts/route.ts` | new — GET + POST |
| `src/app/api/academies/members/route.ts` | new — GET + POST |
| `src/app/api/academies/members/end/route.ts` | new — POST |
| `src/app/api/academies/sessions/route.ts` | new — GET + POST |
| `src/app/api/academies/attendance/route.ts` | new — POST |
| `src/app/api/academies/baselines/route.ts` | new — POST |
| `src/app/api/academies/plans/route.ts` | new — GET + POST |
| `src/app/api/academies/reviews/route.ts` | new — POST |
| `src/app/academies/page.tsx` | new — cohort list + create + add member dialogs |
| `src/components/layout/sidebar.tsx` | + "Academies & development" under Cricket |
| `tests/academies.test.ts` | new — 13 tests against the real tenant extension |

**Commands and results**

| Command | Result |
|---|---|
| `prisma validate` | valid |
| `prisma migrate deploy` (pinned, disposable DB) | 20 migrations applied, exit 0 |
| `prisma generate` | exit 0 |
| `node scripts/generate-tenant-models.cjs` | 83 tenant-owned models |
| psql: verify RLS on 7 new tables | all 7 enforced |
| `npx tsc --noEmit` | exit 0, 0 errors |
| `tests/academies.test.ts` | 13 passed / 0 failed |
| full Jest (`npx jest --runInBand --silent`) | 940 passed / 0 failed / 43 skipped (62 suites) |
| `npm run build` | exit 0, 145/145 pages, all 9 academies routes compiled |

**Not done in this slice — stated plainly**

- No net-session UI (service + API exist; the page shows cohorts and members but not sessions or
  attendance).
- No development plan or review UI yet (service + API exist; the page creates cohorts and adds
  members but does not render plans, baselines or reviews).
- No cross-season player tracking (F4) — the pathway view (Slice 17) covers some of this but not
  academy-to-first-team progression.
- Scholarship management is modelled (`DevelopmentPlan.scholarship` JSON) but has no capture UI.

---

## 2026-12-24 — Slice 24: platform-first landing and premium auth experience

The public landing was reframed from "a ticketing tool" to the whole platform: Behindplay is the
operating system for state sport, with ticketing just one of many first-class modules. The sign-in
frame got the same treatment, and it is shared by login, MFA and password recovery.

**Paths changed**

| Path | Change |
|---|---|
| `src/app/page.tsx` | rebuilt — kinetic dark hero (stadium light sweep + a cricket ball arcing over a live module matrix), module marquee, count-up "one record of truth" stats, the full module catalogue in four groups on equal footing (play the game / move the people / run the tickets / run the office), cross-cutting principles, a ticketing-only "inside one module" flow, security, audiences, CTA |
| `src/components/landing/site-header.tsx` | nav now points at #platform, #capabilities (Principles), #workflow, #security |
| `src/components/brand/auth-shell.tsx` | premium two-panel frame: a stadium-lit dark branded panel carrying the platform message, module chips and trust line; a calm white form card. Shared by every auth step |
| `src/app/login/page.tsx` | "Forgot your password?" link to the new recovery page |
| `src/app/layout.tsx` | metadata description reframed to the platform |
| `src/app/globals.css` | marquee / float / stadium-sweep / glow keyframes |
| `deploy/behindplay-apex.caddy` | new — apex site (`behindplay.com`) that proxies to the app, replacing the operator's "Coming Soon" placeholder |

**Commands and results**

| Command | Result |
|---|---|
| `npx tsc --noEmit` | exit 0, 0 errors |
| `npx next build` | compiled successfully, exit 0 |
| `npx eslint src/app/page.tsx` | clean |

**Not done in this slice — stated plainly**

- The live apex still shows "Coming Soon" until the operator installs `deploy/behindplay-apex.caddy`
  and reloads Caddy; production is out of scope for this machine.
- The landing and auth shell were type-checked and built but not browser-verified on this laptop
  (the dev server was not running).

---

## 2026-12-24 — Slice 23: SaaS owner modules + Brevo SMTP

Completed the platform-owner capability set and wired outbound email to Brevo — no SendGrid.

**Modules**

- **Admin invitations** — `AdminInvitation` (hashed, single-use, 24h token): issue / resend / revoke /
  accept. The public accept route (`/api/invitations/accept`) creates the tenant `MATCH_ADMIN` under
  the platform scope, because the invited administrator has no session yet.
- **Password reset** — `PasswordResetToken` (single-use, hashed, revokes the account's sessions):
  `/api/auth/password-reset` + `/api/auth/reset-password`, the `forgot-password` / `reset-password`
  pages, and the login "Forgot your password?" link.
- **Password policy** — `src/lib/password-policy.ts`: 6-char minimum with MFA / 7 without, 64 max,
  common-password block, a strength score. Applied by every password write.
- **Reserved hostnames** — reserved-slug guard in `src/lib/platform-onboarding.ts` +
  `GET /api/platform/slug-availability`.
- **Caddy on-demand TLS** — `deploy/tenant-on-demand.caddy` + `GET /api/platform/tls-ask?domain=…`:
  answers 200 only when the label maps to a real, active tenant under the platform domain, so a
  certificate can never issue for a name the platform does not own. Caddy sets `?domain=` on a fixed
  ask URL — it substitutes no other placeholder, and an unknown one fails the whole Caddyfile — so
  the endpoint takes the name from the query string, not the path. See `docs/TENANT_TLS_SETUP.md`.
- **Provisioning state machine** — `ProvisioningJob`
  (INVITATION_PENDING → SENT → HTTPS_PENDING → WORKSPACE_READY → ACTIVE) with bounded exponential
  backoff (max 5), `startProvisioning` / `advanceJob` / `failJob`, a background runner
  (`scripts/run-provisioning.cjs` + `run-provisioning-entry.ts`), and retry endpoints.
  Invitation delivery records `DELIVERED` vs `PENDING` — never "sent" when no provider is configured.
- **Brevo SMTP** — `src/lib/smtp.ts` rewritten to a provider-agnostic, env-driven relay;
  `src/lib/notifications.ts` treats a relay as configured only when every credential is present;
  `.env.example` documents it with placeholders (the real key lives in git-ignored `.env.local`).

**Commands and results**

| Command | Result |
|---|---|
| `npx tsc --noEmit` | exit 0, 0 errors |
| `npx jest --silent` | 927 passed / 0 failed / 43 skipped |
| `npx next build` | compiled successfully, exit 0 |
| Brevo verify (nodemailer against the relay) | `525 5.7.1 Unauthorized IP address` — the relay is reachable and the credentials parse, but this machine's outbound IP is not on Brevo's authorized-IP list |

**Not done in this slice — stated plainly**

- A live Brevo send is blocked by Brevo's IP-authorization list, an account-side setting that cannot
  be changed from here. Add this host's outbound IP in Brevo (SMTP & Senders → authorized IPs), or
  the same credentials work as-is on an authorized host such as the VPS.
- The migration for `AdminInvitation` / `PasswordResetToken` / `ProvisioningJob` was **not applied
  to the disposable database** (Docker was down this session). The schema and generated client are
  in place and tsc / tests / build pass; run `prisma migrate deploy` on the disposable DB before
  exercising the provisioning runner end-to-end.

---

## 2026-12-23 — Slice 21: breezy tenant onboarding (first-run setup wizard)

**User journey.** A tenant administrator who signs in for the first time is taken to a three-step,
animated setup wizard (time zone + financial year, modules, season categories), not left on a
blank dashboard. The session now carries `tenantSetupComplete`, so the redirect is decided from
live database state, not a guess. Everything is editable later; the wizard is the friendly first
mile, not a gate.

**Paths changed**

| Path | Change |
|---|---|
| `src/lib/tenant-profile.ts` | new — saveTenantProfile, hasTenantProfile, TENANT_MODULES |
| `src/app/api/tenant-profile/route.ts` | new — GET + POST |
| `src/app/setup/page.tsx` | new — 3-step animated wizard (motion) |
| `src/lib/auth-core.ts` | SessionPayload + `tenantSetupComplete` |
| `src/lib/auth-server.ts` | getSession reads the profile row to set the flag |
| `src/app/dashboard/page.tsx` | redirects an admin with `tenantSetupComplete === false` to `/setup` |
| `tests/tenant-profile.test.ts` | new — 2 tests |
| `tests/auth.test.ts` | mock + expected session shape updated for the new field |

**Commands and results**

| Command | Result |
|---|---|
| `npx tsc --noEmit` | exit 0, 0 errors |
| `tests/tenant-profile.test.ts` | 2 passed |
| `tests/auth.test.ts` | 49 passed |
| full Jest (`npx jest --silent`) | 922 passed / 0 failed / 43 skipped (59 suites) |
| `npm run build` (production) | exit 0, 127/127 pages |

**Not done in this slice — stated plainly**

- No explicit "settings" page to edit the profile after setup (the wizard is the only surface;
  it re-runs from /setup but there is no menu entry yet).
- The `enabledModules` flag is not yet enforced (a disabled module's routes do not refuse) — the
  profile stores the choice but the tenant-prisma/gate layer does not read it.

---

## 2026-12-24 — Slice 22: module enforcement, settings page, and the four micro-items

**User journey.** Three loose ends from the onboarding slice and the review/officials work are
closed together. (1) A tenant that disabled a module now has that module's routes refuse: the API
handler wrapper derives the module from the permission prefix and returns 403 when the tenant has
not enabled it. (2) A tenant administrator can edit their profile after setup from an
"Organisation settings" page, not only re-run the wizard. (3) The four micro-items — eligible
alternative names on the review screen, cross-official same-role conflict on a fixture, response
and closure notifications to the question raiser, and an appointment `endsOn` field — are in.

**Paths changed**

| Path | Change |
|---|---|
| `src/lib/module-gate.ts` | new — `MODULE_KEYS`, `moduleRequired(permission)`, `isModuleEnabled(session, module)` |
| `src/lib/api-server.ts` | `WithApiHandlerOptions.module`; `withApiHandler` enforces a disabled module as 403; `withPermission` derives the module from the permission prefix |
| `src/lib/auth-core.ts` | `SessionPayload` + `enabledModules?: string[]` |
| `src/lib/auth-server.ts` | `getSession` reads the profile's `enabledModules` into the session |
| `src/app/admin/tenant-settings/page.tsx` | new — edit profile (modules, season categories, time zone / financial year) |
| `src/components/layout/sidebar.tsx` | + "Organisation settings" under System |
| `src/app/api/selection/nominations/route.ts` | GET includes `person.fullName` |
| `src/app/selection/review/page.tsx` | eligible alternative shows the person's name, not a truncated id |
| `src/lib/officials.ts` | `appointOfficial` refuses two officials of the same role on one fixture |
| `src/app/api/selection/review-questions/[id]/respond/route.ts` | response notifies the raiser via the outbox |
| `src/app/api/selection/review-questions/[id]/close/route.ts` | closure notifies the raiser via the outbox |
| `src/app/officials/page.tsx` | appoint dialog + `endsOn` (optional) field |
| `tests/auth.test.ts` | expected session shape + `enabledModules: []` (2 tests) |

**Commands and results**

| Command | Result |
|---|---|
| `npx tsc --noEmit` | exit 0, 0 errors |
| full Jest (`npx jest --silent`) | 922 passed / 0 failed / 43 skipped (59 suites) |
| `npx next build` (production) | compiled successfully, exit 0 |

**Not done in this slice — stated plainly**

- No dedicated unit test for `module-gate` (the derivation is exercised only through the type
  check and the existing session tests). The 4 skipped suites remain the opt-in real-DB
  integration suites, skipped by design without `--db`.
- The disabled-module 403 path is enforced in the API wrapper but not yet exercised by an
  end-to-end request in the browser.

---

## 2026-12-23 — Slice 20: registration lifecycle actions (addendum §5)

**User journey.** A registrar records a dated lifecycle action on a registration — renewal,
release, no-objection certificate, objection, hold, suspension or appeal — each as a NEW row, so
the full lifecycle is reproducible and an earlier action is never rewritten. This completes the
registration decision chain (register → approve → eligibility → transfer → action).

**Paths changed**

| Path | Change |
|---|---|
| `prisma/schema.prisma` | +1 model: `RegistrationAction` |
| `prisma/migrations/20261223193626_maidan_registration_actions/` | new, applied to disposable DB (RLS + actor trigger) |
| `src/lib/tenant-models.ts` | regenerated (73 → 74 models) |
| `src/lib/registration.ts` | + recordRegistrationAction |
| `src/app/api/registration-actions/route.ts` | new — GET + POST |
| `tests/registration.test.ts` | + 3 tests (renewal, appeal, cross-tenant) |

**Commands and results**

| Command | Result |
|---|---|
| `prisma validate` | valid |
| `prisma migrate deploy` (pinned, disposable DB) | 17 migrations applied, exit 0 |
| `prisma generate` | exit 0 |
| `node scripts/generate-tenant-models.cjs` | 74 tenant-owned models |
| `npx tsc --noEmit` | exit 0, 0 errors |
| `tests/registration.test.ts` | 14 passed |
| full Jest (`npx jest --silent`) | 920 passed / 0 failed / 43 skipped (58 suites) |

**Not done in this slice — stated plainly**

- No registration-actions UI page (service + API exist; the registrations page does not yet
  record actions).
- No digital card / QR lookup; no bulk import with dry run (the last two §5 items).

---

## 2026-12-23 — Slice 19: notification wiring for review questions (addendum §3)

**User journey.** When a reviewer raises a question, the chair (the user who published the squad
revision) is notified in the same transaction through the existing transactional outbox, so the
governance loop closes. The notification is queued only if the raiser is not themselves the chair.

**Paths changed**

| Path | Change |
|---|---|
| `src/app/api/selection/review-questions/route.ts` | POST now queues an in-app notification to the squad's publisher |

**Commands and results**

| Command | Result |
|---|---|
| `npx tsc --noEmit` | exit 0, 0 errors |
| `tests/review.test.ts` | 5 passed |
| full Jest (`npx jest --silent`) | 917 passed / 0 failed / 43 skipped (58 suites) |

**Not done in this slice — stated plainly**

- No notification test (the route-level wiring is not covered by the recording-client harness;
  the outbox module itself is already tested in `notification-outbox.test.ts`).
- Response/closure notifications are not wired (only raising a question notifies).

---

## 2026-12-23 — Slice 18: role-specific sidebar priorities (addendum §4)

**User journey.** A title alone never confers authority: the sidebar's Cricket group is reordered
so the session's primary role surfaces its own modules first (a request desk operator leads with
Requests, an approvals officer with Approvals, a selector with Squad review), while the existing
permission filter still hides anything the role was not granted. The active role is shown
persistently in the sidebar footer.

**Paths changed**

| Path | Change |
|---|---|
| `src/lib/role-navigation.ts` | new — pure `rolePriority` + `orderByRole` mapping |
| `src/components/layout/sidebar.tsx` | Cricket group reordered by role; active role shown in footer |
| `tests/role-navigation.test.ts` | new — 6 tests |

**Commands and results**

| Command | Result |
|---|---|
| `npx tsc --noEmit` | exit 0, 0 errors |
| `tests/role-navigation.test.ts` | 6 passed |
| full Jest (`npx jest --silent`) | 917 passed / 0 failed / 43 skipped (58 suites) |

**Not done in this slice — stated plainly**

- No role switcher UI yet (a person holding two roles sees the first one's priority; switching
  would reorder live). The mapping and the persistent role label are done.
- Per-role inboxes, deadlines, calendars and alerts are not built (the sidebar reorder is the
  presentation layer; the API permission enforcement is unchanged and is the real authority).

---

## 2026-12-23 — Slice 17: pathway view (addendum §6)

**User journey.** A state officer follows a cohort from registration through nomination to
selection across seasons, with each player's stage (registered / nominated / selected) shown at a
glance. This closes out the state-monitoring dashboards of §6.

**Paths changed**

| Path | Change |
|---|---|
| `src/app/api/monitoring/pathway/route.ts` | new — per (person, season) journey |
| `src/app/monitoring/pathway/page.tsx` | new — cohort pathway table |
| `src/components/layout/sidebar.tsx` | + Pathway under Cricket |

**Commands and results**

| Command | Result |
|---|---|
| `npx tsc --noEmit` | exit 0, 0 errors |
| full Jest (`npx jest --silent`) | 911 passed / 0 failed / 43 skipped (57 suites) |

**Not done in this slice — stated plainly**

- No new unit test (read-only query composition over already-tested models).
- §6 is now complete: district scorecards, club workspace, officials/coaches register, and the
  pathway view all exist.

---

## 2026-12-23 — Slice 16: eligible-alternative list + scorecard drill-down (addendum §1)

**User journey.** The squad review screen now answers two more of §1's five questions: "who else
was eligible and considered" (eligible-but-not-selected players, from the season's nominations)
and "what evidence did the committee see" (drilling any aggregate into its signed-off match
scorecards, with the player's own line(s)).

**Paths changed**

| Path | Change |
|---|---|
| `src/lib/selection.ts` | `publishedSquad` now returns the squad's `seasonId` |
| `src/app/api/players/[id]/scorecards/route.ts` | new — drill an aggregate into contributing scorecards |
| `src/app/selection/review/page.tsx` | + eligible-alternatives card, + "Evidence" drill drawer per member |

**Commands and results**

| Command | Result |
|---|---|
| `npx tsc --noEmit` | exit 0, 0 errors |
| full Jest (`npx jest --silent`) | 911 passed / 0 failed / 43 skipped (57 suites) |

**Not done in this slice — stated plainly**

- The eligible-alternative list shows the nomination's person id, not the person's name — the
  nominations endpoint returns no `person` include, so names would need a join (left as id).
- The correction-revision flow on a scorecard (a correction creates a NEW revision) is still not
  wired; scorecards are immutable once signed off with no revision path yet.

---

## 2026-12-23 — Slice 15: official appointments UI + club workspace (addendum §6)

**User journey.** An officer appoints an official to a fixture or a centre from the officials page
(overlapping appointments refused by the service). A state officer opens Cricket → Club workspace
and sees, per club, outstanding registrations, team entries and coach coverage.

**Paths changed**

| Path | Change |
|---|---|
| `src/app/officials/page.tsx` | + appoint-official dialog (fixture/centre pickers) |
| `src/app/api/monitoring/club-summary/route.ts` | new — club workspace summary |
| `src/app/monitoring/clubs/page.tsx` | new — club workspace table |
| `src/components/layout/sidebar.tsx` | + Club workspace under Cricket |

**Commands and results**

| Command | Result |
|---|---|
| `npx tsc --noEmit` | exit 0, 0 errors |
| full Jest (`npx jest --silent`) | 911 passed / 0 failed / 43 skipped (57 suites) |

**Not done in this slice — stated plainly**

- Cross-official same-role conflict on a fixture is still not enforced (only per-official overlap).
- The pathway view (§6) — following a cohort from registration through trials/camps/selection —
  is not built.
- Club corrective-action request/closure is not wired (the submitted version is preserved, but
  there is no UI to raise a correction).

---

## 2026-12-23 — Slice 14: officials & coaches register (addendum §6)

**User journey.** A state officer keeps one register of coaches, umpires and referees, with grade,
fitness clearance and certification validity. Appointments are dated and overlap is refused at the
service layer, so an official can never be double-booked.

**Paths changed**

| Path | Change |
|---|---|
| `prisma/schema.prisma` | +2 models: `Official`, `OfficialAppointment` |
| `prisma/migrations/20261223185657_maidan_officials_coaches/` | new, applied to disposable DB (RLS) |
| `src/lib/tenant-models.ts` | regenerated (71 → 73 models) |
| `src/lib/officials.ts` | new — registerOfficial, appointOfficial (overlap refused) |
| `src/app/api/officials/route.ts` | new — GET + POST |
| `src/app/api/official-appointments/route.ts` | new — GET + POST |
| `src/app/officials/page.tsx` | new — register + list |
| `src/components/layout/sidebar.tsx` | + Officials & coaches under Cricket |
| `tests/officials.test.ts` | new — 5 tests against the real tenant extension |

**Commands and results**

| Command | Result |
|---|---|
| `prisma validate` | valid |
| `prisma migrate deploy` (pinned, disposable DB) | 16 migrations applied, exit 0 |
| `prisma generate` | exit 0 |
| `node scripts/generate-tenant-models.cjs` | 73 tenant-owned models |
| `npx tsc --noEmit` | exit 0, 0 errors |
| `tests/officials.test.ts` | 5 passed |
| full Jest (`npx jest --silent`) | 911 passed / 0 failed / 43 skipped (57 suites) |

**Not done in this slice — stated plainly**

- The appointment UI (service + API exist; the officials page lists appointments but has no
  "appoint to fixture" form yet).
- No overlap check against a single fixture being assigned two officials of the same role (the
  check is per-official; cross-official same-role conflict is not yet enforced).
- No club workspace or pathway view (§6 remains partially done).

---

## 2026-12-23 — Slice 13: state monitoring — district scorecards (addendum §6)

**User journey.** A state officer opens Cricket → Monitoring and sees one row per district: how
many clubs are affiliated, how many players are registered by that district, and how many are
approved vs pending. Denominators and windows are explicit; incomplete returns show as gaps
("not tracked") rather than zeros.

**Paths changed**

| Path | Change |
|---|---|
| `src/app/api/monitoring/district-summary/route.ts` | new — district scorecards |
| `src/app/monitoring/page.tsx` | new — district scorecard table |
| `src/components/layout/sidebar.tsx` | + Monitoring under Cricket |

**Commands and results**

| Command | Result |
|---|---|
| `npx tsc --noEmit` | exit 0, 0 errors |
| full Jest (`npx jest --silent`) | 906 passed / 0 failed / 43 skipped (56 suites) |

**Not done in this slice — stated plainly**

- The club workspace, coach register, umpire/official register and pathway view (§6) are not built;
  only the district scorecard exists.
- "Overdue" is reported as "not tracked" because registrations do not yet carry a due date; the
  correction flow (§5) would add it.

---

## 2026-12-23 — Slice 12: player transfers + registration-level eligibility (addendum §5)

**User journey.** A registrar records a dated transfer between two clubs (optionally with a NOC),
which changes FUTURE affiliation only — historic matches and selections stay attributed to the
earlier unit. A registrar records a registration-level eligibility decision, kept separate from
the nomination-level `EligibilityCheck`. Together these complete §5's decision chain:
registration → eligibility → selection are three separate decisions.

**Paths changed**

| Path | Change |
|---|---|
| `prisma/schema.prisma` | +2 models: `PlayerTransfer`, `RegistrationEligibility` |
| `prisma/migrations/20261223184733_maidan_transfers_eligibility/` | new, applied to disposable DB (RLS + decider/checker triggers) |
| `src/lib/tenant-models.ts` | regenerated (69 → 71 models) |
| `src/lib/registration.ts` | + transferPlayer, decideRegistrationEligibility |
| `src/app/api/transfers/route.ts` | new — GET + POST |
| `src/app/transfers/page.tsx` | new — list + record transfer |
| `src/components/layout/sidebar.tsx` | + Transfers under Cricket |
| `tests/registration.test.ts` | + 4 tests (transfers, eligibility) |

**Commands and results**

| Command | Result |
|---|---|
| `prisma validate` | valid |
| `prisma migrate deploy` (pinned, disposable DB) | 15 migrations applied, exit 0 |
| `prisma generate` | exit 0 |
| `node scripts/generate-tenant-models.cjs` | 71 tenant-owned models |
| `npx tsc --noEmit` | exit 0, 0 errors |
| `tests/registration.test.ts` | 11 passed |
| full Jest (`npx jest --silent`) | 906 passed / 0 failed / 43 skipped (56 suites) |

**Not done in this slice — stated plainly**

- Registration-eligibility UI (the decision service + API are done, but no page records the
  decision yet; the transfer page is done).
- Renewals, NOCs as a standalone record, releases, objections, holds and appeals (the rest of §5).
- No digital card / QR lookup, no bulk import with dry run.

---

## 2026-12-23 — Slice 11: player registration record + affiliation edges (addendum §4, §5)

**User journey.** A registrar registers a player into a season under a club or district, keeping
prior registration ids for matching (never auto-merged). A registrar or association officer
records a dated affiliation edge (club → district, district → association), separate from the
ticket requester directory. Both are tenant-scoped; registration, eligibility and selection stay
distinct decisions.

**Paths changed**

| Path | Change |
|---|---|
| `prisma/schema.prisma` | +2 models: `PlayerRegistration`, `Affiliation` (dated, tenant-scoped) |
| `prisma/migrations/20261223183327_maidan_player_registration_affiliation/` | new, applied to disposable DB (RLS) |
| `src/lib/tenant-models.ts` | regenerated (67 → 69 models) |
| `src/lib/registration.ts` | new — registerPlayer, approveRegistration, affiliate |
| `src/app/api/registrations/route.ts` | new — GET + POST |
| `src/app/api/affiliations/route.ts` | new — GET + POST |
| `src/app/registrations/page.tsx` | new — list + register |
| `src/app/organisation/affiliations/page.tsx` | new — list + record |
| `src/components/layout/sidebar.tsx` | + Registrations (Cricket), + Affiliations (Organisation) |
| `prisma/seed.ts` | + `org:read`/`org:write` permissions, granted to MATCH_ADMIN (previously missing) |
| `tests/registration.test.ts` | new — 7 tests against the real tenant extension |

**Commands and results**

| Command | Result |
|---|---|
| `prisma validate` | valid |
| `prisma migrate deploy` (pinned, disposable DB) | 14 migrations applied, exit 0 |
| `prisma generate` | exit 0 |
| `node scripts/generate-tenant-models.cjs` | 69 tenant-owned models |
| `npx tsc --noEmit` | exit 0, 0 errors |
| `tests/registration.test.ts` | 7 passed |
| full Jest (`npx jest --silent`) | 902 passed / 0 failed / 43 skipped (56 suites) |

**Found and fixed while here**

- The `org:read`/`org:write` permission keys were referenced by every organisation route and
  page but never seeded, so MATCH_ADMIN could not reach them. Added both keys and granted them.

**Not done in this slice — stated plainly**

- Eligibility evaluation against a versioned age cut-off / affiliation / transfer / documentation
  rule is not wired to the registration; the existing EligibilityCheck runs against nominations.
- Renewals, NOCs, releases, transfers, objections, holds and appeals (the rest of §5) are not
  built; only registration + approval exist.
- No bulk import with dry run; no digital card / QR lookup.
- The state monitoring dashboards (§6) are not started.

---

## 2026-12-23 — Slice 10: squad review governance (addendum §3)

**User journey.** A reviewer raises a version-linked question about a player in a squad revision,
optionally naming an alternative. The chair records a response with a disposition (accepted /
rejected / referred / no-change) and supporting evidence. An answer is distinct from closure:
a question can be answered and stay open, or be closed without an answer.

**Paths changed**

| Path | Change |
|---|---|
| `prisma/schema.prisma` | +2 models: `ReviewQuestion`, `ReviewResponse` (version-linked, tenant-scoped) |
| `prisma/migrations/20261223182255_maidan_squad_review_governance/` | new, applied to disposable DB (RLS + raiser/responder triggers) |
| `src/lib/tenant-models.ts` | regenerated (65 → 67 models) |
| `src/lib/review.ts` | new — raiseQuestion, respondToQuestion, closeQuestion, squadQuestions |
| `src/app/api/selection/review-questions/route.ts` | new — GET (by squad) + POST |
| `src/app/api/selection/review-questions/[id]/respond/route.ts` | new — POST |
| `src/app/api/selection/review-questions/[id]/close/route.ts` | new — POST |
| `src/lib/selection.ts` | `publishedSquad` now returns the squad `id` |
| `src/app/selection/review/page.tsx` | + questions panel and raise-question dialog |
| `tests/review.test.ts` | new — 5 tests against the real tenant extension |

**Commands and results**

| Command | Result |
|---|---|
| `prisma validate` | valid |
| `prisma migrate deploy` (pinned, disposable DB) | 13 migrations applied, exit 0 |
| `prisma generate` | exit 0 |
| `node scripts/generate-tenant-models.cjs` | 67 tenant-owned models |
| `npx tsc --noEmit` | exit 0, 0 errors |
| `tests/review.test.ts` | 5 passed |
| full Jest (`npx jest --silent`) | 895 passed / 0 failed / 43 skipped (55 suites) |

**Not done in this slice — stated plainly**

- No response/closure UI yet (the chair's actions are service + API only; the review page
  surfaces questions but does not render the respond/close forms).
- The eligible-alternative list (§1) is still not joined into the review page.
- No email/notification when a question is raised or answered (the outbox exists but is not wired
  to these events).

---

## 2026-12-23 — Slice 9: squad review decision screen (addendum §1)

**User journey.** The state Secretary opens Cricket → Squad review and sees the latest published
squad with role balance, each member's signed-off performance figures (innings, runs, average,
strike rate, wickets), a profile drawer, and a side-by-side comparison of up to four players.
This is the first screen of addendum §1, built on Slice 8's evidence.

**Paths changed**

| Path | Change |
|---|---|
| `src/lib/scorecards.ts` | `playerPerformance` now splits aggregates by format (red-ball/one-day/T20 kept separate) |
| `src/lib/cricket-stats.ts` | `BattingLine.battingStatus` widened to `string` so the Prisma-selected column matches |
| `src/app/selection/review/page.tsx` | new — squad review: role balance, performance table, profile drawer, compare up to 4 |
| `src/components/layout/sidebar.tsx` | + Squad review under Cricket |
| `tests/scorecards.test.ts` | + format-split assertion (one-day vs T20 kept apart) |

**Commands and results**

| Command | Result |
|---|---|
| `npx tsc --noEmit` | exit 0, 0 errors |
| `tests/scorecards.test.ts` + `tests/cricket-stats.test.ts` | 21 passed / 0 failed |
| full Jest (`npx jest --silent`) | 890 passed / 0 failed / 43 skipped (54 suites) |
| dev server probe | `/selection/review` and `/scorecards` route (307 → login) |

**Not done in this slice — stated plainly**

- Eligible-alternative list ("who else was eligible and considered for that role") is not yet
  surfaced: only the published squad members are shown. The §1 requirement to distinguish
  unavailable / ineligible / withdrawn / unassessed / considered-but-omitted needs the
  nomination eligibility status joined into the review page.
- The version-linked review question flow (§3): raise a question, route to the chair, record a
  response, close — not built yet.
- No scorecard drill-down to the contributing match, and no correction-revision flow wired.

---

## 2026-12-23 — Slice 8: cricket performance evidence (addendum §2)

**User journey.** A state officer records a match scorecard (from a scorer, a validated CSV or an
approved connector) and signs it off. The decision screen (§1) then compares players on the
aggregates computed here — batting average, strike rate, bowling average, economy and strike
rate — with the exact rules the addendum states. A correction is a NEW revision, never an edit.

**Paths changed**

| Path | Change |
|---|---|
| `src/lib/cricket-stats.ts` | new — pure aggregation: batting/bowling/fielding, overs notation |
| `tests/cricket-stats.test.ts` | new — 14 tests (addendum example figures, dash denominators, overs) |
| `prisma/schema.prisma` | +4 models: `Scorecard`, `BattingLine`, `BowlingLine`, `FieldingLine` |
| `prisma/migrations/20261223180531_maidan_cricket_performance_evidence/` | new, applied to disposable DB (RLS + `Scorecard_signer_tenant` trigger) |
| `src/lib/tenant-models.ts` | regenerated (61 → 65 models) |
| `src/lib/scorecards.ts` | new — createScorecard, signOffScorecard, playerPerformance |
| `src/app/api/scorecards/route.ts` | new — GET + POST |
| `src/app/api/scorecards/[id]/sign-off/route.ts` | new — POST sign-off |
| `src/app/api/players/[id]/performance/route.ts` | new — GET aggregates |
| `src/app/scorecards/page.tsx` | new — list + record (line entry) |
| `src/components/layout/sidebar.tsx` | + Scorecards under Cricket |
| `tests/scorecards.test.ts` | new — 7 tests against the real tenant extension |

**Commands and results**

| Command | Result |
|---|---|
| `prisma validate` | valid |
| `prisma migrate deploy` (pinned, disposable DB) | 12 migrations applied, exit 0 |
| `prisma generate` | exit 0 |
| `node scripts/generate-tenant-models.cjs` | 65 tenant-owned models |
| `npx tsc --noEmit` | exit 0, 0 errors |
| `tests/cricket-stats.test.ts` | 14 passed |
| `tests/scorecards.test.ts` | 7 passed |
| full Jest (`npx jest --silent`) | 890 passed / 0 failed / 43 skipped (54 suites) |

**Not done in this slice — stated plainly**

- The decision screen itself (§1): the scorecard evidence is ready, but the comparison UI,
  profile drawer, side-by-side comparison and review-question flow are not built yet.
- Format split in `playerPerformance` (the addendum requires red-ball/one-day/T20 kept
  separate): the aggregation is correct but currently sums across formats; splitting by format
  needs a small schema/service change.
- No CSV/connector import UI yet (line entry is manual); no revision-correction flow wired.

---

## 2026-12-23 — Slice 7: competitions UI + platform (SaaS owner) panel + responsive dialogs

**User journeys.** (1) The competitions domain is now fully usable end-to-end: teams, editions
(with their entered teams) and fixtures each get a list + create page. (2) The platform
administrator (SaaS owner) gets a panel of its own — a dark control-room shell and sidebar with
Overview / Tenants / Onboard tenant / Roles & permissions — and never sees a tenant's sidebar,
on any route. (3) Dialog boxes scroll correctly with exactly one scrollbar and full-width on
mobile; the close button stays put.

**Paths changed**

| Path | Change |
|---|---|
| `src/app/api/teams/route.ts` | new — GET + POST (guarded, audited) |
| `src/app/api/editions/route.ts` | new — GET (with competition/season/entries) + POST |
| `src/app/api/team-entries/route.ts` | new — GET + POST |
| `src/app/api/fixtures/route.ts` | new — GET (with edition/teams) + POST |
| `src/app/competitions/teams/page.tsx` | new — list + create |
| `src/app/competitions/editions/page.tsx` | new — list + create (competition + season pickers) |
| `src/app/competitions/fixtures/page.tsx` | new — list + schedule (edition-scoped team pickers) |
| `src/components/layout/sidebar.tsx` | + Teams / Editions / Fixtures under Cricket |
| `src/app/api/platform/tenants/route.ts` | + GET — tenant directory (platform admin only) |
| `src/components/platform/platform-sidebar.tsx` | new — dark platform shell + sidebar |
| `src/app/platform/layout.tsx` | new — platform-admin render guard |
| `src/app/platform/page.tsx` | new — SaaS-owner deployment dashboard |
| `src/app/platform/tenants/page.tsx` | new — tenant directory |
| `src/components/layout/main-layout.tsx` | platform admin forwarded to platform chrome on any route |
| `src/app/login/page.tsx` | platform admin lands on `/platform`, tenants on `/dashboard` |
| `src/components/ui/dialog.tsx` | single scroll region; close button fixed |
| 11 dialog callers | dropped redundant `max-h-[90vh] overflow-y-auto` (nested-scroll fix) |

**Commands and results**

| Command | Result |
|---|---|
| `npx tsc --noEmit` | exit 0, 0 errors |
| full Jest (`npx jest --silent`) | 869 passed / 0 failed / 43 skipped (52 suites) |
| `tests/competitions.test.ts` | 7 passed / 0 failed |

**Not done in this slice — stated plainly**

- Team entries (enter a team into an edition) have a service + API but no dedicated page yet;
  entries are visible on the editions page and created through the service, but no "enter team"
  button exists in the UI.
- No scorecard/result import; no officials, academies, tours (the rest of Release 3).
- Platform panel pages are not yet run in a browser; access decision and API guards are the
  tested boundary (platform-onboarding tests + `requirePlatformAdministrator`).

---

## 2026-12-23 — Slice 6: competitions & fixtures + information architecture

**User journey.** A competition (tournament/league) has editions per season; teams enter editions
and fixtures pair them on a date, optionally linking to an existing Match for ticketing. The
sidebar is re-organised so ticketing is one module among several, not the app's spine.

**Paths changed**

| Path | Change |
|---|---|
| `prisma/schema.prisma` | +5 models: `Competition`, `Edition`, `Team`, `TeamEntry`, `Fixture` |
| `prisma/migrations/20261223164603_maidan_competitions_fixtures/` | new, applied to disposable DB (RLS, no user columns so no user-trigger) |
| `src/lib/tenant-models.ts` | regenerated (56 → 61 models) |
| `src/lib/competitions.ts` | new — create competition/edition/team, enter team, schedule fixture |
| `src/app/api/competitions/route.ts` | new — GET (with editions) + POST |
| `src/app/competitions/page.tsx` | new — list + create |
| `tests/competitions.test.ts` | new — 7 tests against the real tenant extension |
| `src/components/layout/sidebar.tsx` | re-organised: Overview / Cricket / Organisation / Ticketing / People / System |
| `src/components/ui/dialog.tsx` | responsive fix: flex column + inner scroll region, `max-h-[85dvh]` |

**Commands and results**

| Command | Result |
|---|---|
| `prisma migrate deploy` (pinned, disposable DB) | 11 migrations applied, exit 0 |
| `tests/competitions.test.ts` | 7 passed / 0 failed |
| full Jest (`npx jest --runInBand`) | 869 passed / 0 failed / 43 skipped |
| `npm run type-check` | exit 0, 0 errors |
| `npm run build` | exit 0, 95/95 pages |

**Not done in this slice — stated plainly**

- Editions, teams, team entries and fixtures have a service + API but no UI yet (only
  competitions list/create is shown).
- No scorecard/result import; no officials, academies, tours (the rest of Release 3).

---

## 2026-12-23 — Slice 5: complete the pilot and organisation UI

**User journey.** The pilot is now fully clickable end to end: appoint people to positions, grant
dated scoped roles, nominate, review eligibility, record independent assessments, declare a
conflict (recuse), and sign a selection that publishes an immutable squad revision.

**Paths changed**

| Path | Change |
|---|---|
| `src/app/api/appointments/route.ts` | new — `appointToPosition` behind `org:write` + audit |
| `src/app/organisation/appointments/page.tsx` | new — list + appoint (acting + overlap refused server-side) |
| `src/app/organisation/grants/page.tsx` | new — list + grant + revoke, scoped to a unit |
| `src/app/selection/nominations/page.tsx` | + "Assess" action and assessment dialog (independent observation) |
| `src/app/selection/page.tsx` | + "Recuse" action per player (declares a conflict) |
| `src/components/layout/sidebar.tsx` | + Appointments and Grants nav items |

**Commands and results**

| Command | Result |
|---|---|
| `npm run type-check` | exit 0, 0 errors |
| `npm run build` | exit 0, 93/93 pages |
| full Jest (`npx jest --runInBand`) | 862 passed / 0 failed / 43 skipped |

**Not done in this slice — stated plainly**

- Membership grant/revoke has an API route (`/api/memberships`) but no page (granted roles and
  memberships are close in concept; membership UI can reuse the grants page).
- No browser run; pages are type-checked and compiled, not visually verified.

---

## 2026-12-23 — Slice 4: UI for organisation and the U19 selection pilot

**User journey.** The organisation structure, positions, people, seasons, nominations and the
selection/squad are now reachable and editable from the front end, not just through the API. A
registrar reviews a nomination in the browser, and the committee signs a selection and sees the
published squad.

**Why this slice.** Slices 2 and 3 shipped working data models and APIs but nothing a user could
click; the brief forbids marking a capability implemented without a real path through the UI.

**Paths changed**

| Path | Change |
|---|---|
| `src/components/layout/sidebar.tsx` | new "Cricket" nav group (Organisation, Positions, People, Seasons, Nominations, Selection) gated on `org:read`/`person:read`/`selection:read` |
| `src/app/organisation/page.tsx` | list + create org units (kind cards, table, dialog form) |
| `src/app/organisation/positions/page.tsx` | list + create positions |
| `src/app/selection/people/page.tsx` | list + register people |
| `src/app/selection/seasons/page.tsx` | list + create seasons |
| `src/app/selection/nominations/page.tsx` | list + nominate + review eligibility |
| `src/app/selection/page.tsx` | published squad + sign selection (selected/reserve toggle) |
| `src/app/api/selection/squads/route.ts` | list now returns the full published projection per squad |

**Commands and results**

| Command | Result |
|---|---|
| `npm run type-check` | exit 0, 0 errors |
| `npm run build` | exit 0, 90/90 pages |
| full Jest (`npx jest --runInBand`) | 862 passed / 0 failed / 43 skipped |

**Not done in this slice — stated plainly**

- The `PositionAppointment` (appoint a person to a position), `RoleGrant`/`Membership` grant and
  revoke, and `Recusal`/`Assessment` actions have API routes but no UI yet.
- No browser run or screenshot; the pages are type-checked and compiled, not visually verified.

---

## 2026-12-23 — Slice 3: U19 wicketkeeper selection pilot (data model, service, API)

**User journey.** A district nominates a U19 wicketkeeper; a registrar returns an unreadable proof
and later verifies eligibility against the season rule; two assessors file independent
observations; a conflicted selector recuses and cannot select that player; the committee signs a
selection and publishes an immutable squad revision; the manager records receipt; the public
squad projection never exposes date of birth, contact details or selector comments.

**Why this slice.** It is the first cricket domain, built on Slice 2's scoped authority so
eligibility and selection bind to real records rather than names.

**Paths changed**

| Path | Change |
|---|---|
| `prisma/schema.prisma` | +11 models: `Person`, `PersonGuardian`, `Season`, `Nomination`, `EligibilityCheck`, `Assessment`, `Recusal`, `Selection`, `SquadMember`, `Squad`, `SquadHandover` |
| `prisma/migrations/20261223153328_maidan_u19_selection_pilot/` | new, applied to disposable DB only |
| `src/lib/tenant-models.ts` | regenerated (45 → 56 tenant-owned models) |
| `src/lib/selection.ts` | new — `registerPerson`, `createSeason`, `submitNomination`, `recordEligibility`, `recordAssessment`, `declareRecusal`, `signSelection`, `receiveSquad`, `publishedSquad` |
| `src/app/api/selection/{people,seasons,nominations,eligibility,assessments,recusals,selections,squads}/route.ts` | new — permission-gated, transactional, audited |
| `prisma/seed.ts` | +5 permissions (`person:read/write`, `selection:read/write/decide`) granted to `MATCH_ADMIN` |
| `tests/selection.test.ts` | new — 15 tests against the real tenant extension |

**Database guards** — the same `maidan_user_in_tenant` trigger from Slice 2 is attached to the new
user columns (nominator, registrar, assessor, selector, decider, publisher, manager, guardian);
RLS + FORCE applied to all 11 tables. Verified syntactically; the trigger function itself was
proven firing in the Slice 2 probe.

**Commands and results**

| Command | Result |
|---|---|
| `prisma migrate deploy` (pinned, disposable DB) | 10 migrations applied, exit 0 |
| `tests/selection.test.ts` | 15 passed / 0 failed |
| full Jest (`npx jest --runInBand`) | 862 passed / 0 failed / 43 skipped |
| `atomic-approval` (real DB) | 5 passed |
| `tenant-transaction-rollback` (real DB) | 12 passed |
| `npm run type-check` | exit 0, 0 errors |
| `npm run build` | exit 0, 84/84 pages |

**Not done in this slice — stated plainly**

- No UI for any pilot screen; the pilot is data model + service + API only.
- `PersonGuardian` (guardian access limited to the linked player) is modelled but has no route.
- Replacement is a later squad revision, not yet a *linked decision* as the brief's F7 requires.
- The public export endpoint (`publishedSquad`) exists but no CSV/PDF export or a browser run.

**Mistakes made, kept as cautions**

- The U19 migration's RLS append initially omitted `updatedAt` on raw-SQL probe inserts; the
  models use the same `@updatedAt` (no default) pattern as every existing model, so the probe —
  not the schema — was wrong. The cross-tenant guard was instead proven through the Prisma path.
- A dev server (port 3100) held the Prisma query-engine DLL during `prisma generate`
  (`EPERM`); stopped it, regenerated, and left it stopped.

---

## 2026-12-23 — Slice 2: organisation, position, membership and document foundation

**User journey.** A tenant builds its administrative structure (offices, districts, clubs), defines
positions, appoints people to them for a period, and grants dated, scoped roles and memberships.
Two tenants may use identical names and codes; a grant's scope is confined to its own tenant and
to one unit. A document and its immutable versions are the substrate every later evidence pack
reads from.

**Why this slice.** It is the first Prisma migration of the programme and the authority model every
later domain (selection, finance, eFile, SOPs) hangs its permissions on. Built before the U19
pilot so that pilot's eligibility and selection can bind to real scoped authority rather than
names.

**Paths changed**

| Path | Change |
|---|---|
| `prisma/schema.prisma` | +10 models: `TenantProfile`, `OrgUnit`, `Position`, `PositionAppointment`, `RoleGrant`, `Membership`, `Document`, `DocumentVersion` (+ `Tenant`/`User` back-relations) |
| `prisma/migrations/20261223143925_maidan_foundation_org_grants_documents/` | new, applied to disposable DB only |
| `src/lib/tenant-models.ts` | regenerated (37 → 45 tenant-owned models) |
| `src/lib/organisation.ts` | new — create/revoke units, positions, appointments, grants, memberships; `effectivePermissions`; `isGrantEffective` |
| `src/app/api/org-units/route.ts`, `positions/route.ts`, `grants/route.ts`, `memberships/route.ts` | new — permission-gated, transactional, audited |
| `tests/organisation.test.ts` | new — 24 tests against the real tenant extension |

**No destructive change.** The migration is additive only (`CREATE TABLE` / `ADD CONSTRAINT` /
`CREATE INDEX`); no existing table was altered. The schema diff against HEAD removes only the
user's own prior composite-key edits.

**Database guards, each proved by a live probe against the disposable DB** (`guard-probe.sql`,
all rolled back): cross-tenant grant and document-owner inserts are refused with "the user named
in … does not belong to this tenant"; `endsOn` before `startsOn` is refused by a CHECK; the
same-tenant inserts succeed.

**Commands and results**

| Command | Result |
|---|---|
| `prisma migrate deploy` (pinned, disposable DB) | 9 migrations applied, exit 0 |
| guard probe (psql, disposable DB) | all 4 guards behave; nothing persisted |
| `tests/organisation.test.ts` | 24 passed / 0 failed |
| `tests/tenant-scope-callers.test.ts` | 3 passed / 0 failed |
| full Jest (`npx jest --runInBand`) | 847 passed / 0 failed / 43 skipped, exit 0 |
| `atomic-approval` (real DB) | 5 passed |
| `tenant-transaction-rollback` (real DB) | 12 passed |
| `npm run type-check` | exit 0, 0 errors |
| `npm run build` | exit 0, 76/76 pages |

**Not done in this slice — stated plainly**

- No UI pages for org units, positions, grants or memberships (API + service only).
- `TenantProfile` has no capture route or UI, so A5 is PARTIAL not IMPLEMENTED.
- The `lib/documents` storage adapter is not built; document binaries cannot be uploaded yet.
- `effectivePermissions` is not yet wired into sign-in (the session still computes permissions
  from legacy `RoleAssignment` only), and there is no read-only view-as simulator.
- The `prisma.role` read in `effectivePermissions` goes through the module-level `prisma` client
  under a platform scope — verified by `tests/tenant-scope-callers.test.ts`, which failed against
  the first draft and forced the `await`-inside-the-callback fix.

**Mistakes made, kept as cautions**

- Two tool calls emitted corrupted payloads (a schema edit and a shell heredoc) that had to be
  repaired. Recovered by splicing from `git show HEAD` and a byte-for-byte tail comparison; no
  user work was lost.
- The first `maidan_user_in_tenant` trigger used an invalid `ERRCODE` name; caught by the probe,
  fixed to `foreign_key_violation`, and the disposable DB was dropped/recreated to re-apply.

---

## 2026-12-23 — Slice 1: transactional notification outbox

**User journey.** An approver decides a ticket request; the requester's notification is written to
the outbox in the same transaction as the decision, so it commits or rolls back with it.

**Why this slice first.** The brief requires business change + audit + outbox to commit
atomically, and it is the write path every later domain uses. Building the organisation hierarchy
first would have meant retrofitting every write in it.

**Finding that set the scope.** `sendNotification` fabricated `<userId>@example.com` as the
recipient address (`src/lib/notifications.ts:122`) and was called *after* the transaction with
its errors discarded (`src/app/api/approvals/route.ts:128`). With no SMTP configured it only
logged; with a provider configured it would have sent a tenant's mail to an outside domain.

**Paths changed**

| Path | Change |
|---|---|
| `src/lib/notification-outbox.ts` | new — `queueNotification(db, message)` |
| `src/app/api/approvals/route.ts` | notification queued inside the decision transaction; `notifyDecision` removed; `sendNotification` no longer imported |
| `tests/notification-outbox.test.ts` | new — 11 tests, real tenant extension |
| `tests/allocation-status.reproduction.integration.test.ts` | +5 outbox tests on the real database |
| `docs/maidan-os/*` | updated |

**No migration.** The existing `NotificationLog` table is the outbox: it already had `status`,
`retryCount`, `sentAt`, `errorMessage`. Nothing was written to it before this slice.

**Guarantees, each with the test that fails without it (mutation-checked, 6 of 6 caught)**

| Guarantee | Evidence |
|---|---|
| Tenant comes from the session scope, never from the message | unit; tenant written is the scope's |
| No address is constructed from a user id | unit; `@example.com` absent from what is written |
| A recipient who cannot be reached is stored `SKIPPED` with the reason | unit, 2 cases |
| Refused before any lookup outside a tenant scope, and to the platform administrator | unit, 3 cases; `sent` is empty |
| Only `email` and `mobileNumber` are read about the recipient | unit |
| The notification commits with the decision | real database: one `PENDING` row per decided request |
| A refused decision leaves no notification | real database: 409 → zero rows |
| Nothing queued for an interim approval | real database, 3-step workflow |

**Commands and results**

| Command | Result |
|---|---|
| `tests/notification-outbox.test.ts` | 11 passed / 0 failed |
| `mutation-outbox.cjs` | every mutation caught (6 of 6) |
| `allocation-status.reproduction.integration.test.ts` (real database) | 15 passed / 0 failed |
| `atomic-approval.integration.test.ts` (real database) | 5 passed / 0 failed |
| `tenant-transaction-rollback.integration.test.ts` (real database) | 12 passed / 0 failed |
| `npm run type-check` | exit 0, 0 errors |
| `npx jest` (full) | 823 passed / 0 failed / 43 skipped, exit 0 |
| `npm run build` | exit 0, 72/72 pages, 0 errors, 20 warnings |

**Not done in this slice — stated plainly**

- **Nothing delivers the rows.** There is no worker. Pending notifications now accumulate visibly
  where before they were silently logged. This is the intended state until delivery is built.
- **No deduplication key.** The brief requires deduplication; `NotificationLog` has no column for
  it and no migration was made. Next increment.
- `sendNotification` itself is unchanged. One caller remains: `api/notifications/test`, which
  still goes through the address-fabricating path for the signed-in user (their own id, so the
  fabricated address is their own). To be moved onto the outbox with the delivery worker.
- The approval integration suites still `jest.mock('@/lib/notifications')`; that mock is now inert
  for the approval route.

---

## 2026-12-23 — Release 0: baseline

**Paths changed in this release**

| Path | Change |
|---|---|
| `docs/maidan-os/capability-matrix.md` | new |
| `docs/maidan-os/implementation-ledger.md` | new |
| `docs/maidan-os/requirement-traceability.md` | new |
| `tests/allocation-status.reproduction.integration.test.ts` | new — ticket reproduction and regression net |

**Environment created for this programme (disposable)**

- Docker container `maidan-os-work-db` (`postgres:16.13-alpine3.23`), network `maidan-os-work`,
  published on `127.0.0.1:55499` only, label `purpose=maidan-os-disposable`.
- Synthetic data only. Password generated at run time, stored under the user's Temp folder, never
  printed. Helpers in `%LOCALAPPDATA%\Temp\cr-tools\maidan-*.cjs` are pinned to that port.
- **Still running.** Remove with `docker rm -f maidan-os-work-db && docker network rm maidan-os-work`.

**Commands and results**

| Step | Command | Result |
|---|---|---|
| Migrations to fresh database | `prisma migrate deploy` (pinned) | 8 applied, exit 0 |
| Seed (synthetic) | `prisma/seed.ts` via pinned wrapper | exit 0; 1 tenant, 2 users, 1 match, 10 roles, 49 permissions |
| Ticket baseline | `atomic-approval.integration.test.ts` | 5 passed / 0 failed |
| Reproduction | `allocation-status.reproduction.integration.test.ts` | 10 passed / 0 failed |
| Merged-tree type-check | `npm run type-check` | exit 0, 0 errors |
| Production build | `npm run build` | exit 0, 72/72 pages, 0 errors, 20 warnings |
| Onboarding + authorization (unit) | 5 suites | 177 passed / 0 failed |
| Session / tenant / RLS regression (9 suites) | Jest | 141 passed / 0 failed / **23 skipped** |

**Verified findings**

1. Ticket "approved → Allocated": reproduced, see the capability matrix §3. First hypothesis
   (empty allocation on a zero approval) was **false**; the real behaviour is a labelling one.
2. Cancelling an allocation cancels the whole request.
3. The seed has no production guard.
4. Only 4 of 8 migrations are tracked in git.
5. A user can approve a request they created if the step is assigned to them.

**Assumptions recorded (brief: choose the conservative option and record it)**

- A-1 No ticket semantics changed in Release 0. The reproduction suite records current behaviour.
- A-2 The disposable database is the only database this programme writes to.

**Mistakes made, kept as cautions**

- A skipped database suite exits 0 and looks like a pass. It happened twice before the runner was
  changed to refuse to run a database suite without an explicit `--db` flag.
- Four wrong assumptions about request bodies were corrected only by reading the route's validation
  and by probing the real routes — not by guessing again.

---

## Earlier on 2026-12-23 — secure platform onboarding (delivery-order step 1)

Completed before the programme started; recorded here because it is part of it.

| Path | Change |
|---|---|
| `src/app/api/platform/tenants/route.ts` | new — `POST /api/platform/tenants` |
| `src/lib/platform-onboarding.ts` | new — validation, reserved slugs, host guard |
| `src/lib/tenant-host.ts` | `RESERVED_SUBDOMAINS` exported (no behaviour change) |
| `src/app/platform/onboard/page.tsx` | new — platform-only onboarding page |
| `src/components/platform/onboarding-form.tsx` | new |
| `src/lib/validation/onboarding-form.ts` | new |
| `src/components/layout/sidebar.tsx` | "Onboard tenant" entry, platform administrators only |
| `src/app/tenants/onboard/page.tsx`, `src/components/tenants/*` | deleted (broken wizard; only caller of those components) |
| `tests/platform-onboarding.test.ts` | new — 86 tests |
| `tests/platform-onboarding-ui.test.ts` | new — access decision |

Guarantees and how each is tested (`tests/platform-onboarding.test.ts`, real tenant extension):

| Requirement | Evidence |
|---|---|
| 401 unauthenticated | test; `sent` is empty |
| 403 tenant user, tenant user with `SUPER_ADMIN`, tenantless non-admin | 3 tests |
| Administration host only | 6 wrong hosts + "none configured" → 403 |
| Atomic tenant + administrator + role + audit | store asserts one of each |
| 409 duplicate slug / name / email | 3 tests |
| Invalid and reserved slugs, weak password | 25 + 15 cases |
| No plaintext password stored or returned | asserts hash prefix and absence in response and audit |
| Only `MATCH_ADMIN`; never `SUPER_ADMIN` | asserted against the role table |
| No operational records | only `AuditEvent`, `Tenant`, `User` written |
| Rollback on administrator / role / audit failure | 3 + 2 tests; store stays empty |
| Slug resolves through the real host resolver | `resolveTenantHost` test |

Limitation: the host-restriction case answers **401** at the session layer (a platform session on
another host is no session) and **403** at the route guard; the tests exercise the route guard with
a supplied session. The onboarding UI was **not** run in a browser; its access decision is unit-tested.
