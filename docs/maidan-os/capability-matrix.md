# MAIDAN OS — capability matrix

Baseline of what exists in `C:\cr` **at runtime**, before the expansion. Every row is backed by a
path that was read or a command that was run on 2026-12-23. A Prisma model, a menu entry or an
empty page is never counted as a working capability.

- HEAD `7bdc2296f52bff73b1edda53709e3176365adfd8`, branch `master` (ahead 4 of origin).
- Working tree at baseline: 157 tracked files modified, 92 untracked. All preserved.
- "Behindplay" is the product brand; "MAIDAN OS" is the functional programme name.

States: **VERIFIED_EXISTING** (exercised on a real database or by a passing test), **PRESENT**
(code exists, not exercised in this baseline), **ABSENT** (nothing usable), **UNKNOWN**.

## 1. Baseline commands

| Command | Result |
|---|---|
| `Get-Location` | `C:\cr` |
| `git rev-parse HEAD` | `7bdc2296f52bff73b1edda53709e3176365adfd8` |
| `git status --short --branch` | `## master...origin/master [ahead 4]`; 157 modified, 92 untracked |
| `prisma migrate deploy` → fresh disposable database | 8 of 8 migrations applied |
| `npm run type-check` | exit 0, 0 errors |
| `npm run build` | exit 0, 72/72 pages, 0 errors, 20 warnings |
| `tests/atomic-approval.integration.test.ts` (real database) | 5 passed, 0 failed |
| `tests/allocation-status.reproduction.integration.test.ts` (real database, new) | 10 passed, 0 failed |
| onboarding + authorization suites (unit) | 5 suites, 177 passed, 0 failed |

Migrations on disk: 8. Tracked in git: 4 (`init`, `add_quota_templates`, `mixed_purpose_split`,
`reconcile_inventory_schema`). The four dated `20261223*` (`tenant_expand`, `tenant_constrain`,
`tenant_rls`) and `add_gate_scan` are untracked or modified in the working tree.

## 2. Multi-tenancy, identity and authority

| Capability | State | Evidence |
|---|---|---|
| Tenant model with slug = host label | VERIFIED_EXISTING | `prisma/schema.prisma:17`; `src/lib/tenant-host.ts:96` |
| Host → tenant resolution, trusted hosts, reserved labels | VERIFIED_EXISTING | `src/lib/tenant-host.ts`; `tests/session-host.test.ts` |
| Session bound to its host; platform admin only on `PLATFORM_ADMIN_HOST` | VERIFIED_EXISTING | `src/lib/session-host.ts:47`, `src/lib/auth-server.ts:166` |
| Database-backed session (hashed token, re-read membership every request) | VERIFIED_EXISTING | `src/lib/auth-server.ts:116` |
| Prisma tenant extension (scope, stamping, refusal of platform tables) | VERIFIED_EXISTING | `src/lib/tenant-prisma.ts:212`; exercised by the real-database suites |
| Row-level security policies | PRESENT | `prisma/migrations/20261223010002_tenant_rls`; `tests/rls.integration.test.ts` **skipped** in this baseline (needs a restricted role) |
| Platform-admin guard (`tenantId` null + `SUPER_ADMIN`) | VERIFIED_EXISTING | `src/lib/tenant-context.ts:171,187` |
| **Secure platform tenant onboarding** | VERIFIED_EXISTING | `src/app/api/platform/tenants/route.ts`, `src/lib/platform-onboarding.ts`; `tests/platform-onboarding.test.ts` 86 tests. UI `src/app/platform/onboard/page.tsx` (decision logic unit-tested; **not run in a browser**) |
| Tenant self-branding (creates nothing) | PRESENT | `src/app/api/tenants/onboard/route.ts` — correct behaviour, now has no caller |
| Tenant activate / deactivate | ABSENT | `Tenant.isActive` and `deactivatedAt` exist and are honoured at sign-in; **no route or UI sets them** |
| Organisation profile beyond name/branding | ABSENT | `Tenant` has `name, slug, domain, branding` only. No time zone, financial year, languages, modules, number series, season categories, venue templates |
| Person separate from User/login | ABSENT | `User` is both the login and the person |
| Position, Membership, scoped RoleGrant | ABSENT | `RoleAssignment` has `scope` (default `GLOBAL`) and `matchId`; no org scope, no start/end dating beyond `expiresAt` |
| Multiple organisations per user / organisation switching | ABSENT | one `tenantId` per user |
| Delegation, substitution, recusal, break-glass, view-as | ABSENT | no code |

## 3. Tickets (the workflow to preserve)

| Capability | State | Evidence |
|---|---|---|
| Request create → list → detail | VERIFIED_EXISTING | `src/app/api/requests/route.ts`; exercised through real routes in the approval suites |
| Sequential multi-step approval, full / partial / reject / return | VERIFIED_EXISTING | `src/app/api/approvals/route.ts`; `tests/atomic-approval.integration.test.ts` 5/5 |
| Optimistic concurrency (version claim on request and step) | VERIFIED_EXISTING | `src/app/api/approvals/route.ts:161`; replay test in the reproduction suite |
| Final approval creates a CONFIRMED allocation atomically | VERIFIED_EXISTING | `src/lib/final-approval-allocation.ts:11` |
| Quota and inventory consumed with the allocation | VERIFIED_EXISTING | `src/lib/final-approval-allocation.ts:105` |
| Issuance with idempotency key | VERIFIED_EXISTING | `src/app/api/distribution/route.ts`; replay test in the atomic-approval suite |
| Allocation cancel (ends the request) | VERIFIED_EXISTING | `src/app/api/allocations/[id]/cancel/route.ts:38` |
| Gate scan | PRESENT | `src/app/api/gate-scan/route.ts`, `src/lib/gate-scan.ts` (exercised earlier by direct HTTP; no Jest test in this baseline) |
| `RequestAttachment` | ABSENT | model only: referenced solely in `src/lib/tenant-models.ts:36`; no route, component, read or write |

### The "approved → Allocated" issue

Reproduced on the real write path (`tests/allocation-status.reproduction.integration.test.ts`):

- A final decision that approves **nothing** is refused with 400 before any write
  (`src/lib/lifecycle-rules.ts:187`, "A partial approval must approve at least one quantity").
  No empty allocation can be created. *This was the first hypothesis and it is false.*
- A genuinely partial final approval (4 of 6) allocates 4, sets `status: PARTIALLY_APPROVED`, and
  sets `fulfilmentStatus: ALLOCATED`. The approval path sets the label whenever an allocation
  exists (`src/app/api/approvals/route.ts:253`); the manual path compares quantities
  (`src/app/api/allocations/route.ts:110`). So **"Allocated" can be read as "everything that was
  approved has been allocated" and does not say that part of the request was refused.**
- On the approval path the final step allocates everything it approves, so after approval there is
  no approved-but-unallocated quantity for a manual allocation to reserve.
- Cancelling an allocation cancels the **whole request** (`status: CANCELLED`); it cannot be
  allocated again. Relevant to brief acceptance test 6 (reassignment without erasing issuance).

**No ticket semantics were changed.** Whether the label should distinguish "fully approved and
allocated" from "partially approved, all of it allocated" is a product decision for the owner.

## 4. Approval engine (beyond tickets)

| Capability | State | Evidence |
|---|---|---|
| Ticket approval workflow | VERIFIED_EXISTING | see above |
| Configurable request types (maintenance, procurement, leave, …) | ABSENT | one hard-coded ticket request |
| Request revisions, line items beyond tickets, watchers, SLA clocks | ABSENT | |
| Nested states (clarification, hold, escalation, deferment, expiry, withdrawal) | ABSENT | states are `DRAFT, UNDER_REVIEW, APPROVED, PARTIALLY_APPROVED, REJECTED, RETURNED, CANCELLED` |
| Versioned, immutable approval policies | ABSENT | `ApprovalWorkflow` is edited in place |
| Parallel / any / all / quorum decisions | ABSENT | sequential only |
| Separation of duties, self-approval prevention | ABSENT | the test fixture approves its own request and succeeds |
| Decision binding (policy revision, evidence snapshot hash) | PARTIAL | `ApprovalDecision` stores actor, action, quantities, remarks; no policy revision or evidence hash |

## 5. Documents, eFile, correspondence, governance

| Capability | State | Evidence |
|---|---|---|
| Audit event written in the same transaction as the change | VERIFIED_EXISTING | `src/lib/audit.ts:48`; 6 routes |
| Document model, immutable versions, classification, retention | ABSENT | no model |
| Storage adapter (object storage) | ABSENT | no dependency, no code |
| eFile, notes, correspondence | ABSENT | |
| Committees, meetings, minutes, resolutions | ABSENT | |

## 6. Shared foundation

| Capability | State | Evidence |
|---|---|---|
| Atomic business write + audit | VERIFIED_EXISTING | interactive `$transaction` throughout |
| Notification outbox | PARTIAL | at baseline: no outbox, `sendNotification` "falls back to logging" (`src/lib/notifications.ts:30`) and built `<userId>@example.com` as the recipient address. **Since Slice 1** (`src/lib/notification-outbox.ts`): the approval decision writes a pending row in its own transaction; no delivery worker, no deduplication key |
| Idempotency keys for commands | PARTIAL | issuance accepts one; no persisted key column (`idempotencyKey` appears 0 times in the schema) |
| Revision conflict returning the current version | PARTIAL | 409 with a message; the current version is not returned |
| Record classification (public / internal / confidential / restricted) | ABSENT | |
| Minor / guardian / clinical / bank-detail protection | ABSENT | |

## 7. Everything else in the brief

Cricket affiliation and registration, trials and scouting, academies, selection, competitions and
fixtures, results import, tours, officials, welfare, leagues, finance, grants, procurement,
vendors, CMMS, stores, utilities, SOPs, readiness, event command, workforce, accreditation,
catering, hospitality, commercial rights, secretariat, complaints, public projections, national /
member exchange, imports beyond tickets, reporting: **ABSENT**. No model, route or page exists for
any of them. The existing `Match` stores its tournament as free text; there is no competition,
edition, season, team entry or fixture.

## 8. Reusability of existing structures (brief, verification item 4)

| Structure | Verdict | Reason |
|---|---|---|
| `AuditEvent` | Reuse as-is for tenant writes | correct and in-transaction. For a universal audit: `tenantId` is nullable and there is no append-only enforcement in the application |
| `ApprovalWorkflow` / `ApprovalStep` / `ApprovalDecision` | Preserve behind a compatibility layer | working and tested; too ticket-specific to extend directly |
| `Organisation` | Reuse as a *requester directory* only | it links requesters to a quota pool; it is not an administrative unit and grants no rights. Do not build the org hierarchy on it |
| `ImportJob` | Reuse its job/row pattern | real routes use it |
| `GateScan` | Reuse | real route and lib |
| `RequestAttachment` | Do not build on | unused; nothing depends on it. A proper document model should replace it |

## 9. Findings that affect safety

1. **The seed has no production guard.** `prisma/seed.ts` writes to whatever `DATABASE_URL`
   points at. In this programme it was only ever run through a wrapper pinned to a disposable port.
2. **Only 4 of 8 migrations are tracked in git.** A fresh clone cannot reproduce the schema.
3. **A user can approve their own request.** No separation-of-duties rule exists.
4. **`sendNotification` logs instead of delivering** when no provider is configured; nothing
   records the difference. It also constructed `<userId>@example.com` as the recipient address.
   The approval decision no longer uses it (Slice 1); `api/notifications/test` still does, for the
   signed-in user's own id only.
