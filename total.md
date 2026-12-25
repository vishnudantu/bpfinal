# Behindplay — total project note

A multi-tenant sports administration and operations platform. One deployment serves many
governing bodies — a state cricket association, a national body — each with its own users,
data and subdomain.

**Scale:** 100 Prisma models, 120 API routes, 63 pages. Next.js 15 (App Router), React 18,
TypeScript, Prisma 5.22, PostgreSQL 16, Zod 4, Docker Compose, Caddy, Brevo SMTP.

---

## 1. The one idea everything else follows from

Nothing is single-tenant by default. Every business table carries a `tenantId`, and a request
only ever sees its own tenant's rows. That is enforced in **two independent layers**, because a
single layer that fails silently is worse than none:

| Layer | Where | What it does |
| --- | --- | --- |
| Application | `src/lib/tenant-prisma.ts` | A Prisma client extension rewrites every query to the session's tenant, or refuses it |
| Database | PostgreSQL row-level security | `ENABLE` + `FORCE ROW LEVEL SECURITY` plus a `tenant_isolation` policy, with a transaction-local `app.tenant_id` |

The database layer exists so that a bug in the application layer cannot leak a tenant's data.
Both are required: `ENABLE` alone leaves the table owner exempt, so `FORCE` is always applied too.

### How a request gets its tenant

`src/middleware.ts` verifies the signed session cookie. The database-backed check — revocation,
expiry, current permissions — runs in the server routes via `getSession`, not in middleware,
because middleware runs on the Edge runtime where Prisma is unavailable.

The resolved session establishes a **scope** (`src/lib/tenant-context.ts`), held in an
`AsyncLocalStorage` for the duration of the request:

| Scope | Who | What it may reach |
| --- | --- | --- |
| `tenant` | a user of an active tenant | their tenant's rows only |
| `platform` | the platform administrator (`SUPER_ADMIN`, no tenant) | everything |
| `user` | one account whose password or MFA was just proven | that account's own row and session tokens |
| `none` | no scope established | nothing — every query is refused |

`none` has no default and no fallback tenant. There is deliberately no "legacy" or "current"
tenant to fall back to.

### The rule that has caused the most production failures

`decideTenantQuery` checks for a scope **before** it consults `PLATFORM_ONLY_MODELS`. So under
`none`, *every* model is refused — including `Tenant`, `User` and `PasswordResetToken`, none of
which have a `tenantId` at all.

The practical consequence: **any pre-authentication route must open an explicit platform scope.**

```ts
await runWithTenantScope({ kind: 'platform' }, async () => {
  const token = await prisma.$transaction(async (tx) => { /* ... */ })
  return token
})
```

Two details are load-bearing:

- The callback must be `async`. A bare promise returned from a scope callback can start executing
  after the scope has ended, and the extension then sees `none`. This has broken sign-in and
  logout in production while every unit test stayed green.
- The scope must wrap the **whole** unit of work. Scoping the read and leaving the write outside
  it produced a 500 on password reset, because `PasswordResetToken` has no tenant and is refused
  like any other model under `none`.

Two bugs of exactly this shape shipped during the work recorded in this document. Both were found
by production logs, not by the test suite.

---

## 2. Identity and access

**Models:** `User`, `Role`, `Permission`, `RolePermission`, `RoleAssignment`, `SessionToken`,
`AdminInvitation`, `PasswordResetToken`, `ProvisioningJob`, `TenantProfile`.

- **Authentication** is email and password, with TOTP MFA. When MFA is on, a correct password
  issues a short-lived single-use challenge rather than a session; the session is created only
  after the second factor is verified at `/api/auth/mfa`.
- **Session binding** ties a session to the host it was created on. A session cannot be replayed
  from a different hostname.
- **Roles are per tenant.** A `RoleAssignment` names a role, a scope, and optionally a unit or
  match. Platform roles are separate: `SUPER_ADMIN` is the only platform role and its holder has
  no tenant.
- **Permissions gate both UI and API.** The sidebar filters on `session.permissions`; every API
  handler re-checks with `hasPermission`. The UI filter is cosmetic — the handler is the boundary.
- **Tenant users are created by invitation.** The platform administrator invites an address;
  acceptance creates the account inside that tenant. Only a hash of the token is stored.
- **Provisioning** is a state machine on `ProvisioningJob`:
  `INVITATION_PENDING → SENT → HTTPS_PENDING → WORKSPACE_READY → ACTIVE`, with bounded exponential
  backoff (max 5 retries). Delivery is recorded as `DELIVERED` or `PENDING` — never "sent" when
  no provider is configured.

### Login is host-authorised, not just credential-authorised

`isAuthorisedForHost` in `src/app/api/auth/login/handler.ts` decides whether a valid credential
may sign in **on this host**:

- A platform administrator may sign in only on a platform domain.
- A tenant user may sign in only on the subdomain of an active tenant they belong to.
- Everything else is refused.

Tenancy comes from the user record and the `Tenant` table, never from the request.

**This is why a wrong host looks like a wrong password.** All four failure modes — unknown user,
inactive account, bad password, unauthorised host — return the same generic rejection, so that the
endpoint cannot be used to discover which addresses are registered. Two production incidents came
from this: `TRUSTED_HOSTS` listing only one host made every tenant subdomain unresolvable, and the
error read "invalid email or password" both times.

`TRUSTED_HOSTS` must include the **base domain** (`behindplay.com`), not only the admin host.
With it, `vizag.behindplay.com` resolves as tenant `vizag`, while `app`, `www`, `status` and
`staging` are reserved labels that still resolve to the platform.
---

## 3. Modules

The platform is three domains that share one identity and tenancy model.

### 3.1 Ticketing — the original product

The mature domain. Requests for tickets flow from a requester through approval and allocation to
issuance at a gate, with reconciliation throughout.

**Models:** `Venue`, `Match`, `MatchSession`, `TicketValidity`, `Requester`, `QuotaTemplate`,
`TicketCategory`, `InventoryPool`, `TicketSerial`, `QuotaPool`, `QuotaAllocation`, `QuotaTransfer`,
`Request`, `RequestItem`, `RequestAttachment`, `RequestComment`, `RequestReminder`,
`ApprovalWorkflow`, `ApprovalStepDefinition`, `ApprovalStep`, `ApprovalDecision`, `Allocation`,
`AllocationItem`, `DistributionBatch`, `TicketIssuance`, `TicketHandover`, `TicketReturn`,
`GateScan`.

**The pipeline:**

```
Requester ──raises──▶ Request ──▶ ApprovalWorkflow ──▶ Allocation ──▶ DistributionBatch
                     (items,           (steps,             (from a         ──▶ TicketIssuance
                      attachments)      decisions)          QuotaPool)          ──▶ Handover
                                                                                 ──▶ GateScan
```

- **Quotas** are the constraint. A `QuotaPool` is a number of seats a body is entitled to;
  `QuotaAllocation` moves them and `QuotaTransfer` records a movement between bodies. Nothing can
  be allocated beyond what the pool holds.
- **Approvals** are configurable as a workflow of steps, each with its own approver rule.
  `ApprovalDecision` records who decided what, and a decision is never edited — a reversal is a
  new decision.
- **Allocation** reserves specific serials from an `InventoryPool`. Cancelling returns them.
- **Distribution** hands stock to a venue or partner; `TicketHandover` and `TicketReturn` record
  the movement both ways.
- **Gate scan** consumes a serial at a gate and records the scan, which is what makes
  reconciliation possible: issued, handed over, scanned and returned must all agree.

### 3.2 Cricket governance — the MAIDAN OS domain

The newer domain: governing a sport association rather than selling tickets. It is organised
around seasons, eligibility, selection and squads.

**People.** `Person` is the single record for any human the association knows. Players, officials
and members are the same `Person` distinguished by the records attached to them:

- **Players** carry `PlayerRegistration`, `Nomination`, `Assessment`, `SquadMember`,
  `PlayerTransfer`, `BattingLine`, `BowlingLine`, `FieldingLine`.
- **Officials** are an `Official` row referencing a `Person`, with `kind`
  (`COACH | UMPIRE | REFEREE | STAFF`), a grade, a certification expiry and a fitness clearance.
  Appointments are dated and overlapping appointments are refused, so an official cannot be
  double-booked.
- **Members** are a `PersonMembership` row: a person, an organisational unit, a role
  (`APEX_MEMBER | DISTRICT_MEMBER`), a start date, an optional end date, and a status.

Membership is a **record, not a flag**, and that is deliberate. Someone who serves two districts
has two rows; a term that ends carries an end date instead of the row being deleted. That is what
makes "who represented what, and when" answerable later. A boolean column cannot say it.

**Season and selection.** `Season` carries a category (U19, U16, Senior) and an eligibility rule.
Against a season: `Nomination` proposes a player, `EligibilityCheck` tests them against the rule,
`Assessment` scores them, `Recusal` records a selector standing aside. `Selection` and `Squad`
are the outcome, and `SquadHandover` records the transition between seasons.

**Review questions** (`ReviewQuestion`, `ReviewResponse`) are a version-linked challenge flow: a
reviewer raises a question about a specific player or alternative, it is routed to the chair, the
chair responds with scorecards and a disposition, and the question is closed separately from the
answer — so the exchange and its resolution stay distinct records.

**Competitions.** `Competition` → `Edition` → `Team` → `TeamEntry` → `Fixture` → `Scorecard`,
with `BattingLine`, `BowlingLine` and `FieldingLine` hanging off a scorecard.

**Academies and development** (`AcademyCohort`, `CohortMember`, `NetSession`,
`SessionAttendance`, `SkillBaseline`, `DevelopmentPlan`, `DevelopmentReview`) track young players
from a cohort through net sessions and attendance to measured skill baselines and development
plans, reviewed over time.

### 3.3 Organisation and administration

**Models:** `OrgUnit`, `Position`, `PositionAppointment`, `RoleGrant`, `Membership`, `Document`,
`DocumentVersion`, `Affiliation`, `EFile`, `EFileNote`, `EFileMovement`, `VenueZone`, `VenueAsset`,
`VenueInspection`, `VenueWarranty`.

- **`OrgUnit`** is a tree: `OFFICE | DEPARTMENT | DISTRICT | CLUB | ACADEMY | VENUE | PROGRAMME |
  ASSOCIATION | VENUE_TEMPLATE`, with a parent. `Affiliation` links a parent unit to a child with a
  status lifecycle (`PENDING → ACTIVE → SUSPENDED | REVOKED`), application reference, evidence and
  fees.
- **`Position`** and **`PositionAppointment`** are the office-holding register: which person holds
  which office in which unit, when.
- **eFiles** (`EFile`, `EFileNote`, `EFileMovement`) are the association office's correspondence
  file. Files are numbered sequentially per year (`EF/YYYY/NNNN`), notes are immutable and a
  correction is a new note rather than an edit, and every movement between statuses is recorded.
  Decisions are recorded on the movement, never by overwriting the previous state.
- **Venue facilities** (`VenueZone`, `VenueAsset`, `VenueInspection`, `VenueWarranty`) track
  pitches and assets per venue, with inspections and warranty cover expiring over time.

---

## 4. Cross-cutting systems

**Audit.** `AuditEvent` records every mutation with actor, entity, action and changed fields.
Tokens, passwords and invitation secrets are never written to it.

**Notifications.** `NotificationTemplate` and `NotificationLog`, delivered by
`src/lib/notifications.ts` over an SMTP relay. A relay counts as configured only when *every*
credential is present, so the "mock" log path means "nothing to send through" and never a
half-configured relay. Delivery is only ever reported as confirmed when the provider confirmed it.

**Transactional email** renders through `src/lib/email-template.ts`: a table-based card in the
brand colours, a logo mark with a text wordmark as the fallback, one call-to-action button, and a
plain-text alternative. Layout is table-based and every style is inline because Outlook renders
with Word and Gmail strips `<style>`. All interpolated values are escaped and a non-`http` action
URL is dropped rather than rendered.

**Imports and exports.** `ImportJob`/`ImportRow` and `ExportJob` for bulk work; rows are validated
individually so one bad record does not fail a batch.

**Documents.** `Document` and `DocumentVersion` keep versioned files rather than overwriting.

**Module gating.** A tenant chooses which modules it uses at setup
(`TenantProfile.enabledModules`: `cricket`, `ticketing`, `organisation`, `selection`,
`monitoring`, `registrations`). `src/lib/module-gate.ts` refuses a disabled module's routes with a
403. The platform administrator is never gated, and a tenant that has not finished setup is never
gated — the dashboard redirects it to setup first.

---

## 5. Tenant subdomains and TLS

Each tenant is reachable at `{slug}.behindplay.com`.

**One Caddy site block per tenant**, generated by `deploy/render-tenant-sites.sh`, which reads
active tenant slugs from the database and writes
`/etc/caddy/sites-enabled/tenants.caddy`. Re-run it after onboarding, suspending or deleting a
tenant. It is idempotent, validates the whole config before reloading, refuses to write an empty
result, and rejects any slug that is not a valid DNS label or collides with a platform hostname.

**Why not a wildcard.** `*.behindplay.com` was tried first and had to be abandoned. A Caddy
wildcard matches *every* single-label subdomain, including the platform's own `app`, `www`,
`status` and `staging`, and there is no directive that subtracts names from a wildcard. With it
installed those four stopped answering TLS entirely — `behindplay.com` kept working only because
it already had a certificate loaded. **Caddy logged no error at all**, at any level. Exact site
addresses cannot collide, and Caddy refuses a config with two blocks for one address, so the
failure mode became a loud refusal at `caddy validate` instead of a silent loss of certificate.

Two further Caddy facts, both of which cost an outage:

- The on-demand `ask` URL is a **fixed path with no placeholders**. Caddy runs it through its
  replacer and rejects unknown placeholders, which fails the *entire* Caddyfile — every host on the
  box, not just the tenant one. `{domain}` is not a placeholder. Caddy appends `?domain=<name>`
  itself and issues a GET.
- Since **Caddy 2.11** the permission module is required: `on_demand_tls { permission http <url> }`.
  The older bare `ask <url>` form no longer supplies one. A config without it fails to *provision*
  while Caddy keeps serving its previous config — `caddy validate` passes, and nothing is served.

`src/app/api/platform/tls-ask` exists and is tested but is **not used** by this approach; it is
left in place should on-demand TLS ever be wanted.

---

## 6. Deployment

- **Images** are built with `docker buildx --platform linux/amd64 --target runner` and shipped as
  `docker save | gzip`, then loaded on the host.
- **Production** lives at `/srv/behindtheplay/production/config/private-v1` — `compose.yml`,
  `settings.env`, root-owned. Project name `behindplay-production`, app container
  `behindplay-production-app-1`, published on loopback port **3002**.
- **Caddy** runs on the host, importing `/etc/caddy/sites-enabled/*.caddy`.
- **Migrations** run through the `migrate` service before the app container is recreated, so the
  schema is never behind the code.

`deploy/finish-deploy.sh` applies a release end to end: load the image, update compose, recreate,
wait for healthy, render tenant sites, verify every host. It restores `compose.yml` and the previous
image if anything fails.

### Traps that have bitten

- **`sudo /tmp/script.sh` fails with "command not found"** when the file has no execute bit. Use
  `sudo bash /tmp/script.sh`. A CRLF shebang produces the identical message.
- **`scp … host:/tmp/` lands in the home directory**, not `/tmp`, while reporting 100%.
- **`TRUSTED_HOSTS` was hardcoded** in `compose.yml` rather than interpolated, so editing the env
  file had no effect. It is now `${TRUSTED_HOSTS:-behindplay.com,app.behindplay.com}`.
- **`prisma/seed.ts` must not be run against production.** It is idempotent for permissions but
  also upserts demonstration matches, venues, organisations and requesters. `deploy/
  grant-maidan-permissions.sql` applies only the permission rows and grants.
- **A skipped database suite looks like a pass.** Opt-in DB suites exit 0 with everything skipped.
  Always read the skip count, not just the exit code.

---

## 7. Known gaps and open work

Stated plainly rather than left to be discovered:

1. **The sidebar is consolidated to six groups, but the in-page tabs are not built.** The
   navigation now groups into Workspace / Players / People / Ticketing / Administration / Platform,
   and every entry carries a `tabGroup` — but no hub page renders those clusters as tabs yet. The
   groups are shorter; the pages are unchanged.
2. **Players are reachable but not a separate module.** `/selection/people` is the player registry
   and `/people` links to it. The two are not yet distinct modules in the sense of separate routes,
   permissions and setup.
3. **The People register is new and thin at the edges.** `PersonMembership`, `/api/memberships`,
   `/api/memberships/[id]/end` and `/people` exist with 16 service tests. What is missing: the add
   form takes a person ID and a unit ID as free text rather than a searchable picker, there is no
   "end term" action in the UI (the endpoint exists), and there are no API-level tests.
4. **Login host resolution depends on correct `TRUSTED_HOSTS`.** There is no startup check that
   warns when a tenant host is not covered.
5. **Roughly 126 modules in the MAIDAN traceability document are still `NOT_STARTED`.** The
   ledger at `docs/maidan-os/implementation-ledger.md` is the source of truth.
6. **A known unremediated issue** recorded in the build ledger: the login handler derives a
   `tenantId` from the first label of the `Host` header. It is validated against the `Tenant`
   table, but it is request-derived and worth hardening.
7. **Email templates are built but not yet proven in production.** Send a test invitation and read
   it in Gmail and Outlook before relying on them.

---

## 8. Reading order for a new contributor

1. `src/lib/tenant-context.ts` — the scopes, and why `none` refuses everything
2. `src/lib/tenant-prisma.ts` — `decideTenantQuery`, and the ordering that surprises people
3. `src/lib/api-server.ts` — how a route gets its session, scope and permission check
4. `prisma/schema.prisma` — 100 models; every business table carries `tenantId`
5. Any migration under `prisma/migrations/` — the RLS pattern is repeated in each
6. `docs/maidan-os/implementation-ledger.md` — what is built, what is not, and what was tried
