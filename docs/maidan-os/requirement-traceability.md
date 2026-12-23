# MAIDAN OS — requirement traceability

Every major requirement of `Logo/MAIDAN_OS_MASTER_BRIEF_V3.md`, including the inherited V2
operational specification (its §1–§15) and the twelve cross-module acceptance tests (§11).

Status: **VERIFIED_EXISTING** (exercised on a real database or by a passing test) ·
**IMPLEMENTED** (built in this programme and tested) · **PARTIAL** (some of it works) ·
**BLOCKED** (cannot proceed; reason given) · **NOT_STARTED**.

A Prisma model, a menu entry, an empty page or an adapter interface is never marked IMPLEMENTED.

Baseline date: 2026-12-23. See `implementation-ledger.md` for commands and results.

## Summary

Counted from the rows below (not estimated):

| Status | Count |
|---|---|
| VERIFIED_EXISTING | 11 |
| IMPLEMENTED | 8 |
| PARTIAL | 39 |
| BLOCKED | 2 |
| NOT_STARTED | 126 |
| **Total** | **187** |

About three quarters of the programme is not started. Release 0 (baseline, ticket reproduction,
onboarding), Slice 1 (transactional notification outbox), Slice 2 (organisation / position /
membership / grants / document-version foundation) and Slice 3 (U19 wicketkeeper selection pilot
— data model, service and API) are done; Releases 3–6 and the pilot's UI are not.

## A. Tenancy, organisation profiles and authority

| # | Requirement | Status | Evidence / note |
|---|---|---|---|
| A1 | Platform tenant creation: name, slug, admin, strong password, branding | IMPLEMENTED | `src/app/api/platform/tenants/route.ts`; 86 tests |
| A2 | Requires platform session, `tenantId` null, `SUPER_ADMIN`, admin host | IMPLEMENTED | tests for each; route guard + session layer |
| A3 | Reject duplicates and reserved slugs | IMPLEMENTED | 409; slug refused against the host resolver's own list |
| A4 | Atomic tenant + administrator, no sample data, no excessive privilege | IMPLEMENTED | rollback tests; only `MATCH_ADMIN` |
| A5 | Onboarding captures time zone, financial year, languages, org structure, authority matrix, enabled modules, number series, season categories, venue templates | PARTIAL | `TenantProfile` model holds all of them; no capture UI or write route yet |
| A6 | Authorised edits with effective dates | NOT_STARTED | |
| A7 | State-association and national-board profiles, selected at provisioning | NOT_STARTED | |
| A8 | Offices, departments, districts, clubs, academies, venues, programmes, participating associations | PARTIAL | `OrgUnit` model + `POST/GET /api/org-units`; hierarchy by `parentId`; no UI |
| A9 | Affiliation distinct from administrative membership | NOT_STARTED | |
| A10 | Person, User/login, Position, Membership, RoleGrant separated | PARTIAL | `Position`, `Membership`, `RoleGrant` are separate from `User`; no standalone Person record (login-less person) yet |
| A11 | A directory contact gets no login or authority | VERIFIED_EXISTING | `Requester` is a directory row; only `User` signs in |
| A12 | Multiple organisations per user; active role/season context; organisation switching | NOT_STARTED | one `tenantId` per user |
| A13 | Grant start/end dates, scoped revocation | IMPLEMENTED | `RoleGrant` with `startsOn`/`endsOn`/`orgUnitId` + `revokeGrant`; 24 service tests; DB trigger + date CHECK |
| A14 | Position-based authority, acting appointments, effective-dated changes | PARTIAL | `Position` + `PositionAppointment` (overlap refused unless acting); no acting-approval flow |
| A15 | Delegation, substitutions, conflicts of interest, recusals | NOT_STARTED | |
| A16 | Temporary access requests; expiring break-glass with reason and elevated audit | NOT_STARTED | |
| A17 | Effective-permission preview; read-only view-as simulator | PARTIAL | `effectivePermissions` computes dated, scoped, deduplicated roles/permissions; no preview UI |
| A18 | Tenant activate / deactivate | NOT_STARTED | columns exist; nothing sets them |

## B. Shared transaction, security and privacy foundation

| # | Requirement | Status | Evidence / note |
|---|---|---|---|
| B1 | Tenant, role, state validated on the server | VERIFIED_EXISTING | tenant extension + route guards |
| B2 | Record, purpose, venue/event and expected revision validated on every write | PARTIAL | revision claim on approval and allocation; not elsewhere |
| B3 | Tenant-aware foreign keys and uniqueness | VERIFIED_EXISTING | `tenant_expand`, `tenant_constrain`, `tenant_rls` migrations apply cleanly |
| B4 | No ambiguous cross-tenant references in APIs, jobs, search, downloads, exports | PARTIAL | enforced in routes; no search, downloads or background jobs exist to test |
| B5 | Business change + audit event commit atomically | VERIFIED_EXISTING | `src/lib/audit.ts`; real-database suites |
| B6 | Notification outbox record in the same transaction | PARTIAL | implemented and verified on the real database for the approval decision (`src/lib/notification-outbox.ts`; a refused decision leaves no row). Only that one event uses it; every other write path still has no outbox |
| B7 | Idempotency keys for retried commands | PARTIAL | issuance only, not persisted as a key |
| B8 | Revision conflict returns the current version for review | PARTIAL | 409 with a message; version not returned |
| B9 | Record classification (public, internal, confidential, restricted) | NOT_STARTED | |
| B10 | Minor, guardian, identity, bank, welfare, safeguarding, clinical protection | NOT_STARTED | |
| B11 | Management views expose only permitted availability fields | NOT_STARTED | |

## C. Universal request and approval engine

| # | Requirement | Status | Evidence / note |
|---|---|---|---|
| C1 | Existing ticket workflow preserved behind a compatibility layer | VERIFIED_EXISTING | unchanged; 5 + 10 real-database tests |
| C2 | Shared policy and decision services | NOT_STARTED | |
| C3 | Configurable request types (17 listed) | NOT_STARTED | |
| C4 | Request fields (reference, amount, cost centre, SLA, watchers, confidentiality, …) | NOT_STARTED | |
| C5 | Request revisions, line items, linked records, evidence, watchers | NOT_STARTED | |
| C6 | Main state machine: Draft → Submitted → Scrutiny → Review → Approved / Rejected / Withdrawn | PARTIAL | `DRAFT, UNDER_REVIEW, APPROVED, PARTIALLY_APPROVED, REJECTED, RETURNED, CANCELLED`; no scrutiny stage, no withdrawal |
| C7 | Nested states (clarification, return for revision, reassignment, hold, escalation, deferment, cancellation, expiry) | PARTIAL | return-for-clarification and cancel exist |
| C8 | Rejection distinct from return for correction | VERIFIED_EXISTING | `REJECTED` vs `RETURNED` |
| C9 | Versioned, immutable approval policies | NOT_STARTED | |
| C10 | Stages: single, sequential, parallel, any, all, quorum | PARTIAL | sequential only |
| C11 | Conditions (amount bands, venue, department, sensitivity, …) | NOT_STARTED | |
| C12 | Technical review, financial concurrence, thresholds, escalation | NOT_STARTED | |
| C13 | Recusal, delegation, in-flight migration rules | NOT_STARTED | |
| C14 | Policy simulation before activation | NOT_STARTED | |
| C15 | Decision binds user, principal, authority, delegation, revisions, evidence hash, time, reason, effective date | PARTIAL | user, action, quantities, remarks, time |
| C16 | Material change invalidates or reopens approvals | PARTIAL | revising quantities resets the steps; no notion of "material" terms |
| C17 | Separation of duties; self-approval prevention | NOT_STARTED | a requester assigned their own step can approve it |
| C18 | Independent vendor / bank-change verification; delivery / payment separation | NOT_STARTED | |
| C19 | Conflict warnings, duplicate and fragmentation detection | NOT_STARTED | |
| C20 | Emergency ratification without backdating | NOT_STARTED | |
| C21 | Delegation, out-of-office, escalation, SLA timers, aging buckets | NOT_STARTED | |
| C22 | V2 §4.5 edge cases (13 listed) | PARTIAL | approver reassignment mid-flow, contradictory parallel decisions, policy edited after submission, revised amount crossing a threshold, quote expiry, missing evidence, two roles one signature, reschedule recalculation, emergency repair, offline drafts: none. Quantity cannot be reduced by a later step: yes |

## D. Documents, eFile, correspondence and governance

| # | Requirement | Status | Evidence / note |
|---|---|---|---|
| D1 | Stable documents and immutable versions with the listed metadata | PARTIAL | `Document` + `DocumentVersion` (checksum, size, storageKey, classification, review/scan status); no storage adapter or upload route yet |
| D2 | Metadata in PostgreSQL, binaries behind a storage adapter | PARTIAL | metadata in `Document`/`DocumentVersion`; binary storage adapter (`lib/documents`) not yet built |
| D3 | Upload quarantine, validation, scan states, visible retry / failure | NOT_STARTED | |
| D4 | Permission recheck on every download | NOT_STARTED | |
| D5 | Permission-filtered metadata and full-text search; saved searches | NOT_STARTED | |
| D6 | Previews, download history, bulk import with exception rows, reviewed OCR | NOT_STARTED | |
| D7 | Expiring links; audit-pack export with a version manifest | NOT_STARTED | |
| D8 | Access rules applied to snippets, thumbnails, counts, exports, jobs | NOT_STARTED | |
| D9 | Retention schedules, holds, approved disposal, disposal receipts; holds block disposal | NOT_STARTED | |
| D10 | Official eFile: numbered cover, desk / custodian, inward receipt, movement, due date, decision summary | NOT_STARTED | |
| D11 | Numbered note drafts and immutable signed notes; corrections by later note | NOT_STARTED | |
| D12 | Reproduce the exact evidence pack an authority saw | NOT_STARTED | |
| D13 | Inward / outward correspondence, acknowledgement, reply deadlines, templates, approved PDF | NOT_STARTED | |
| D14 | Office bearers, terms, committees, declarations, meetings, quorum, minutes, resolutions, actions | NOT_STARTED | |

## E. Cricket affiliation, people and player registration

| # | Requirement | Status |
|---|---|---|
| E1 | District, club and academy onboarding, evidence, inspection, approval, renewal, suspension | NOT_STARTED |
| E2 | Stable person ID; tenant-scoped seasonal registrations with the listed fields | PARTIAL | `Person` model (login optional, name variants, DOB, roles, hand, style, district, verification); no registrar merge UI |
| E3 | Eligibility evaluation against season / category rules; returned and replacement proof | IMPLEMENTED | `Season.eligibilityRule` + `EligibilityCheck` with outcome and `ruleSnapshot`; unreadable proof keeps nomination under review; history retained |
| E4 | Transfers, releases, disputes with effective dates and retained history | NOT_STARTED | |
| E5 | Likely-duplicate detection, registrar review, reversible merges | NOT_STARTED | |
| E6 | Public exports exclude DOB, contact, guardian, proof, selector comments | IMPLEMENTED | `publishedSquad` projects approved fields only (name, roles, hand, style, district); test asserts DOB/contact absent |

## F. Trials, scouting, academies and selection

| # | Requirement | Status |
|---|---|---|
| F1 | Trial publication, eligibility, capacity, nominations, walk-ins, check-in | NOT_STARTED |
| F2 | Independent assessor assignment; versioned role-specific rubrics | NOT_STARTED |
| F3 | Observations, optional footage, shortlists, camp invitations; missing shown as unknown | PARTIAL | `Assessment` records independent observations (missing keys = unknown); no shortlist/camp flow |
| F4 | Track promising players across seasons; scout opinion, verified figures, committee decision distinct | PARTIAL | `Assessment.opinion` kept separate from the committee's `Selection.rationale`; no cross-season tracking |
| F5 | Academy cohorts, nets, coach availability, attendance, skills baselines, development plans, scholarships, progression, release reasons | NOT_STARTED | |
| F6 | Selection panels, attendance, recusals, quorum, frozen pool, evidence snapshots, rankings, rationale, reserves, signature | PARTIAL | `Selection` with rationale + `evidenceSnapshot`, `Recusal` (conflicted selector refused); no attendance/quorum/rankings |
| F7 | Approved-field-only squad publication; withdrawals and replacements as linked decisions; reproducible prior publications | PARTIAL | `Squad` revisions (immutable, `publishedSquad` projects approved fields); replacement is a later revision, not a linked decision |
| F8 | U19 wicketkeeper pilot end to end | PARTIAL | data model + service + API for nomination → eligibility → assessment → recusal → selection → squad → handover; no UI and no browser run |

## G. Competitions, results, tours, officials, welfare and leagues

| # | Requirement | Status |
|---|---|---|
| G1 | Seasons, competitions, editions, categories, age groups, men's and women's, playing-condition versions | NOT_STARTED | `Match.tournament` is free text |
| G2 | Entry deadlines, team entries, groups, knockouts, fixtures; legacy matches kept usable | NOT_STARTED |
| G3 | Team, official and ground conflict detection; fixture-change approval and notification | NOT_STARTED |
| G4 | Scoring-provider import adapters, identity checks, correction queue, source lineage | NOT_STARTED |
| G5 | Versioned points and tie-break rules; provisional vs official standings | NOT_STARTED |
| G6 | Touring parties: staff, availability, itinerary, travel, rooming, kit, allowances, replacements, claims | NOT_STARTED |
| G7 | Officials registers, credentials, assessments, availability, appointments, reports, fees | NOT_STARTED |
| G8 | Welfare and safeguarding referrals, case assignment, return-to-participation clearance | NOT_STARTED |
| G9 | Leagues and franchises: owners, player pool, retention / draft, squad constraints, sponsors; auction only where adopted | NOT_STARTED |

## H. National board and member exchange

| # | Requirement | Status |
|---|---|---|
| H1 | Calls for submissions, due dates, validation, correction returns, revisions, acceptance, receipts | NOT_STARTED |
| H2 | Packages record sender, recipient, purpose, field allowlist, exact versions, expiry, access history | NOT_STARTED |
| H3 | Corrections supersede and require acknowledgement; revocation and disposition of exported copies | NOT_STARTED |
| H4 | National administrator sees board-owned data and released packages only; members never see each other's | NOT_STARTED |
| H5 | Signed manifests and controlled import between installations | NOT_STARTED |
| H6 | Live service-to-service federation | NOT_STARTED — must not be claimed |

## I. Finance, grants, procurement, contracts and vendors

| # | Requirement | Status |
|---|---|---|
| I1 | Budgets by year, cost centre, event, programme; allocation, sanction, commitment, receipt, invoice, settlement, reconciliation tracked independently | NOT_STARTED |
| I2 | Grants: purpose, instalments, milestones, evidence of use, balance, utilisation review, exceptions | NOT_STARTED |
| I3 | Vendor registration, restricted KYC, qualifications, conflicts, guarantees, performance, renewals | NOT_STARTED |
| I4 | Requisitions, specifications, RFQ / tender, restricted bids, scoring, comparable statements, sanction, immutable PO revisions | NOT_STARTED |
| I5 | Delivery certification and invoice matching; three-way match against independently verified receipt | NOT_STARTED |
| I6 | Partial delivery, quality rejection, tax and duplicate validation, disputed amounts, payment recommendation | NOT_STARTED |
| I7 | Recommendation never implies a bank payment executed | NOT_STARTED |

## J. Facilities, CMMS, stores and utilities

| # | Requirement | Status |
|---|---|---|
| J1 | Venue zones, stands, blocks, rooms, pitch squares, gates, seats, assets, QR references, inspections, warranties, AMC, failure history | NOT_STARTED | `Venue` has name, city, state and seating layout only |
| J2 | Defects, severity, work orders, crews, permits, contractors, preventive maintenance, parts, timesheets, costs, verification, rework, clearance | NOT_STARTED |
| J3 | Stores: receipts, issue vouchers, movements, reorder levels, transfers, stocktakes, wastage, supplier linkage | NOT_STARTED |
| J4 | Utility readings and cost reporting | NOT_STARTED |
| J5 | A failed critical test remains a blocker regardless of checklist percentage | NOT_STARTED |
| J6 | Damaged seating: controlled exception and reassignment without erasing issuance | NOT_STARTED | cancelling an allocation currently cancels the request |

## K. SOP, readiness, event command, workforce and accreditation

| # | Requirement | Status |
|---|---|---|
| K1 | Versioned SOP templates, publication, relative T-offset tasks, prerequisites, evidence, dependencies, reviewers, recurrence, criticality, archival | NOT_STARTED |
| K2 | Execution instances retain their original template version | NOT_STARTED |
| K3 | Task assignment, execution, evidence, verification, reopening, blocking, authorised expiring waivers | NOT_STARTED |
| K4 | Reschedule preserves completed sign-offs, recalculates pending offsets with a change digest, flags reinspection | NOT_STARTED |
| K5 | Readiness gates, hard stops, department boards, data freshness, blockers, owners, authorised clearance | NOT_STARTED |
| K6 | Event command clock, incident log, dispatch, communications timeline, shift handover, post-event review | NOT_STARTED |
| K7 | Workforce rosters, shifts, duty points, collision detection, rest rules, briefing, check-in, entitlements, handover | NOT_STARTED |
| K8 | Accreditation zones, validity, passes, vehicle permits, lost-credential revocation, gate records | NOT_STARTED |

## L. Catering, hospitality and commercial rights

| # | Requirement | Status |
|---|---|---|
| L1 | Departmental headcounts by service window; consolidated requirements and revisions | NOT_STARTED |
| L2 | Dietary and zone requirements; vendor quotations with taxes, minimum guarantees, delivery | NOT_STARTED |
| L3 | Comparable statements that flag non-comparable quotations rather than ranking them | NOT_STARTED |
| L4 | Approvals, PO revisions, delivery runs, receipts, accepted / rejected / wasted quantities, quality incidents, invoice matching, scorecards | NOT_STARTED |
| L5 | Revised quantities update commitments and notify without silently changing confirmed dispatches | NOT_STARTED |
| L6 | Hospitality suites, invitations, occupancy, service obligations | NOT_STARTED |
| L7 | Sponsor contracts, category exclusivity, rights inventory, branding positions, entitlements, fulfilment evidence, receivables; flag resale of an exclusive asset | NOT_STARTED |

## M. Secretariat, personnel, support and public information

| # | Requirement | Status |
|---|---|---|
| M1 | Positions, appointments, duties, leave, substitutions, training, compliance deadlines, restricted complaints | NOT_STARTED |
| M2 | Actions assigned to positions while retaining the individual who acted | NOT_STARTED |
| M3 | Categorised complaints / support cases with SLAs, assignment, redaction, resolution, verification | NOT_STARTED |
| M4 | Reviewed public projections for fixtures, squads, notices and results; publication permissions kept separate | NOT_STARTED |

## N. Preserve and complete ticket operations

| # | Requirement | Status | Evidence / note |
|---|---|---|---|
| N1 | Ticket operations remain one workspace | VERIFIED_EXISTING | unchanged |
| N2 | Requested, approved, reserved, confirmed, issued kept separate | VERIFIED_EXISTING | separate columns; asserted in the reproduction suite |
| N3 | Partial approval tested | VERIFIED_EXISTING | atomic-approval suite; reproduction suite |
| N4 | Exhausted pools tested | VERIFIED_EXISTING | "stock is short" → 409, nothing changes |
| N5 | Concurrent confirmation tested | PARTIAL | competing approvals tested; allocation **confirmation** under concurrency not tested in this baseline |
| N6 | Idempotent retry tested | VERIFIED_EXISTING | issuance replay; approval replay |
| N7 | Issuance, handover and returns tested | PARTIAL | issuance tested; handover and return not in this baseline |
| N8 | Event restrictions connected to future inventory without deleting history | NOT_STARTED | |
| N9 | Allocation / status issue verified before ownership migration | IMPLEMENTED | reproduced; no semantics changed |

## O. Workspaces, search, reporting and UX

| # | Requirement | Status | Evidence / note |
|---|---|---|---|
| O1 | Role-based My Inbox and command workspaces on real data | NOT_STARTED | the dashboard shows aggregates; no decisions / deadlines / blockers inbox |
| O2 | Every metric drills down to source records with filters and freshness | NOT_STARTED | |
| O3 | Organisation / role / season switchers; venue / event quick switch; command palette | NOT_STARTED | |
| O4 | Permission-aware global search; saved filters and views; deep links | NOT_STARTED | |
| O5 | Accessible tables; bulk-action previews; mobile review, check-in, evidence capture | NOT_STARTED | |
| O6 | Offline drafts show pending sync and never imply server acceptance | NOT_STARTED | |
| O7 | Accessible contrast, reduced motion, narrow screens, real empty states | PARTIAL | contrast fixed on the pages audited; reduced motion honoured; narrow screens checked for public and sign-in pages only |
| O8 | Light and dark support where implemented properly | PARTIAL | both themes exist; application pages audited at desktop width only |
| O9 | No synthetic KPI figures | PARTIAL | the dashboard shows "—" when empty; `prisma/seed.ts` creates synthetic sample data |
| O10 | Six defined reports with definitions, denominators, filters, source records, refresh time, permission-aware export | NOT_STARTED | existing ticket reports only |

## P. Imports, notifications, jobs, integrations and automation

| # | Requirement | Status | Evidence / note |
|---|---|---|---|
| P1 | Versioned CSV / XLSX templates, row validation, dry run, job IDs, resumable retry, reconciliation | PARTIAL | `ImportJob` / `ImportRow` and a real import route exist; no dry run, no versioned templates |
| P2 | Interrupted retries do not duplicate accepted rows | NOT_STARTED | not tested |
| P3 | Durable notification outbox, deduplication, retries, receipts, visible failures | PARTIAL | outbox rows are written in-transaction (`src/lib/notification-outbox.ts`). **No delivery worker, no retries, no receipts, no deduplication key.** An unreachable recipient is recorded `SKIPPED` with the reason. No provider is contacted, so none can be mistaken for working |
| P4 | In-app notifications | PARTIAL | templates and a notification model exist; delivery not verified |
| P5 | Configuration-bound email / SMS / WhatsApp adapters | BLOCKED | no provider credentials; must not be pretended working |
| P6 | Adapters for object storage, scoring, accounting, digital signatures | BLOCKED | no providers authorised |
| P7 | Sent never equated with read; internal sign-off never equated with a digital signature | NOT_STARTED | |
| P8 | AI assistant (last priority) | NOT_STARTED | |

## V2 operational specification, remaining items

| # | Requirement | Status |
|---|---|---|
| V1 | Seven workspaces | NOT_STARTED | navigation is ticket-oriented |
| V2 | Permission policy inputs (tenant, org, venue, department, record type, owner, event, amount, period, vendor, classification, action, state, delegation, acting role) | PARTIAL | tenant, record type, action, state |
| V3 | Admin roles cannot overwrite ledgers, self-grant financial authority, view unrelated confidential documents or bypass safety gates | NOT_STARTED |
| V4 | Role screen: capability matrix, effective permissions preview, cloning, start / end dates, approval, bulk revocation, audit | PARTIAL | role create / edit exists |
| V5 | Every request has a sequential reference scoped to organisation and financial year | PARTIAL | `requestNumber` is a UUID |
| V6 | Informal comment vs official note vs binding sanction distinguished | NOT_STARTED |
| V7 | Notes workspace with different permission and retention policies | NOT_STARTED |
| V8 | SOP life cycle Draft → Internal Review → Approved → Published → Retired | NOT_STARTED |
| V9 | Task execution states incl. Waived under policy; critical waiver with authority, rationale, evidence, expiry, review | NOT_STARTED |
| V10 | Hard stops cleared only by authorised officers, never by a numeric score | NOT_STARTED |
| V11 | Timeline template T−30 to T+7 with per-event calendars | NOT_STARTED |
| V12 | Department readiness board with data freshness | NOT_STARTED |
| V13 | Live command and post-match review | NOT_STARTED |
| V14 | Roster collisions and configurable rest limits | NOT_STARTED |
| V15 | Catering as a fully integrated vertical slice (9 steps) | NOT_STARTED |
| V16 | Flagship workflows: broken chairs, generator battery, vendor invoice, committee resolution | NOT_STARTED |
| V17 | Facilities, CMMS, stores, procurement, finance, accreditation, governance, personnel, commercial, events, utilities, support, insights | NOT_STARTED |
| V18 | Interface: global shell, command centre, approval detail, eFile, SOP builder, match workspace, general tables | NOT_STARTED | app shell with sidebar exists |
| V19 | Logical data model without duplicating existing tables | NOT_STARTED | |
| V20 | Integrations: versioned templates first; source IDs, delivery attempts and failures stored; credentials per installation | NOT_STARTED | |
| V21 | Security baseline: MFA for privileged approvers, CSRF / XSS / SSRF, signed URLs, virus scanning, append-only audit, rate limits, backups and tested restore | PARTIAL | MFA enrol and verify exist; session cookies hashed; rate limit process-local; no audit append-only enforcement, no upload path |
| V22 | Tenant owns registrations, competitions, cases, grants and documents | NOT_STARTED | |

## Cross-module acceptance tests (brief §11)

| # | Test | Status | Note |
|---|---|---|---|
| X1 | Two associations, identical names / codes; membership switching; removal blocks inbox, search, API, downloads, exports | PARTIAL | tenant isolation is verified existing; no memberships to switch or remove |
| X2 | Corrected proof keeps prior decisions; material change opens review | NOT_STARTED | |
| X3 | Tour export permitted fields; coach's view excludes scans, clinical notes, bank details | NOT_STARTED | |
| X4 | Two concurrent final decisions publish exactly one revision | PARTIAL | concurrent **approvals** are serialized (409 for the loser); there are no published revisions |
| X5 | Fixture reschedule recalculates pending SOP offsets, preserves completed evidence, flags reinspection | NOT_STARTED | |
| X6 | Damaged seating with issued tickets: restrict, identify, reassign without erasing issuance | NOT_STARTED | |
| X7 | Critical failure visible at 98 % completion | NOT_STARTED | |
| X8 | Partial catering delivery → quantity and disputed-invoice variances | NOT_STARTED | |
| X9 | One member state cannot see another's submission or correction | NOT_STARTED | |
| X10 | A document hold blocks scheduled disposal | NOT_STARTED | |
| X11 | Interrupted import retries without duplicates and reconciles | NOT_STARTED | |
| X12 | Legacy ticket scenarios pass before and after ownership migration | PARTIAL | "before" is recorded (15 real-database tests); no ownership migration has happened |

## Blocked items and what unblocks them

| Item | Blocks | Unblocks when |
|---|---|---|
| P5 messaging providers | no authorised provider credentials | an operator supplies credentials and consents to a test send |
| P6 storage, scoring, accounting, signature providers | no authorised provider | the same |
| RLS integration suite | needs the restricted database role created by `scripts/create-app-role.sql` | that role is created on the disposable database |
