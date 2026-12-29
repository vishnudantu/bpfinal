# Implementation progress

Working document. Exists so work survives context compaction and session restarts.

Last updated: 2026-12-29 · HEAD `e3c9f0c` · staging `behindplay-app:visual`

---

## Completed and verified on staging

Nine fixes. Each was found by an external reviewer or by the product owner using the app —
**not** by the test suite, which passed 1,045 tests throughout every one of them.

| # | Fix | Commit |
|---|---|---|
| 1 | Dashboard "Active requesters" showed the same number as "Ticket requests" — one expression, two labels. Now counts distinct requester ids. | `bba6e60` |
| 2 | Sidebar highlighted two entries at once (`/selection/review` lit both "Selection" and "Squad review"). Only the most specific match now. | `0a884d1` |
| 3 | Appointments and Role grants died entirely when one fetch was refused. Now degrade per source and name the missing permission. Grants also fetched `/api/admin/users` twice. | `b8eabe3` |
| 4 | Coach's "Record skills baseline" had two fields and no way to record a measurement. Now takes skill rows. Backend already had a `baseline` Json column — UI-only fix. | `21b370c` |
| 5 | Scorecard asked for `personId,84,91,NOT_OUT`. Now two tables; players by name; overs as `10.3`; SR and economy calculated. Backend already carried fours/sixes/maidens — UI-only fix. | `1937903` |
| 6 | Ten technical labels rewritten (Cohort → Training group, Disposition → Decision, seven nav labels). | `7572538` |
| 7 | Six more pages fixed through one shared loader (`src/lib/load-sources.ts`) instead of six bespoke implementations. | `0149278` |
| 8 | Basic-auth script reported "removed" while removing nothing — the directive carried a matcher the pattern did not allow for. Now proves the edit happened before claiming it. | `8b40000` |
| 9 | Navigation restructured: 49 destinations across 6 groups → 12 business areas. Verified two ways: the `href` set and the `permission` gate multiset are both byte-identical to before. | `e3c9f0c` |

Also deployed earlier this session: governance module, activities, people membership, the
player/profile split, and the design-system pass (brand violet, glass, ambient light, 8-point grid).

---

## PHASE 1 — BLOCKED ON A DECISION. Read this first.

The brief asks for fifteen role-specific home screens: President, Secretary, CEO, Treasurer,
Director Cricket Operations, GM Game Development, Selectors, Coaches, District administrators,
Club administrators, Umpires, Players, Stadium managers, Match operations staff, SaaS owner.

**Only ten roles exist in this repository, and eight of them are ticketing operations roles:**

| Role | Permissions | What it is actually for |
|---|---|---|
| `SUPER_ADMIN` | 56 | Platform owner (SaaS vendor) |
| `MATCH_ADMIN` | 45 | The only broadly administrative tenant role |
| `SENIOR_MANAGEMENT` | 15 | Read-leaning oversight |
| `AUDITOR` | 13 | Read-only history |
| `TICKET_ALLOCATION_OFFICER` | 10 | Ticketing |
| `DISTRIBUTION_OFFICER` | 9 | Ticketing |
| `QUOTA_CONTROLLER` | 9 | Ticketing |
| `REQUEST_DESK_OPERATOR` | 8 | Ticketing |
| `DEPARTMENT_COORDINATOR` | 7 | Ticketing |
| `APPROVAL_AUTHORITY` | 6 | Approvals only |

There is **no** President, Secretary, Treasurer, Selector, Coach, Umpire, Player, District
administrator or Stadium manager role. `MATCH_ADMIN` is effectively the whole of association
administration, and it holds 45 permissions covering every module.

### Why this cannot be worked around

The brief says: *"Map these responsibilities to the actual permission and role architecture in
the repository. Do not invent permissions or silently grant access."*

Fifteen dashboards cannot be mapped onto ten roles where eight are ticketing-specific. Building
them would mean either inventing roles and permissions, or shipping identical dashboards under
different names — which the brief explicitly forbids ("No generic dashboard duplicated across
roles").

### Two ways forward — this needs a decision

**A. Create the roles.** Add President, Secretary, Treasurer, Selector, Coach, Umpire, Player,
District admin, Club admin, Stadium manager to the seed, each with a scoped permission set
derived from the existing ~60 permissions. This is real work with real consequences: permission
assignment is security-sensitive, and a wrong grant is worse than a missing one.

**B. Build what the existing roles support.** Four genuinely distinct experiences are possible
today, because the permission sets really do differ:

| Role | Genuinely distinct dashboard |
|---|---|
| `SUPER_ADMIN` | Association directory, onboarding, cross-tenant health |
| `MATCH_ADMIN` | The full association view — decisions, registrations, selections, tickets |
| `AUDITOR` | Change history and overdue items only, read-only |
| `SENIOR_MANAGEMENT` | Oversight across districts and finance, no write actions |

Recommendation: **B now, A next.** Four honest dashboards beat fifteen that are decoration, and
B does not touch the permission model.

---

## Remaining phases, with what is actually known

### Phase 2 — navigation personalisation
Twelve areas are in place. Missing: favourites, recently visited, global search, breadcrumbs.
`tabGroup` exists on nav items but the in-page tabs it was designed for were never built.

### Phase 3 — editing coverage
**Not yet audited.** No matrix exists. This phase is larger than it looks: most modules were
built create-first, with list and detail reads. Known gaps — published squads need revision
handling; scorecards need correction-with-reason; decisions are deliberately immutable and must
stay that way.

### Phase 4 — terminology
Fifteen substitutions done across two passes:

  Cohort -> Training group · Skills baseline -> First assessment · Disposition -> Decision
  Custodian -> Person responsible · Classification -> Who can view this
  plus the seven navigation labels in fix 6.

The remaining rows of the reviewer's table apply to text that does not currently appear in
user-facing markup — "Mutation", "Provisioning", "Entity", "Fixture ID" are backend or
documentation vocabulary here, not labels a user meets.

**Still open in Phase 4:** 119 generic error and empty-state strings ("Unable to load data",
"Invalid input", "Unable to create scorecard"). The reviewer's examples are the right shape —
"You do not have permission to appoint an official. Contact your association administrator." —
and that is a per-string rewrite, not a find-and-replace.

### Phase 5 — practical forms
Two fixed (scorecards, academies) plus searchable people/unit pickers. Not audited across the
product. The `OptionSelect` and `PersonPicker` components exist and can be applied broadly.

### Phase 6 — workflow audit
Not started. No module inventory exists.

### Phase 7 — cricket data import
`Logo/BEHINDPLAY_CRICKET_IMPORT_CLAUDE_CODE.md` exists but is **untracked** and has not been
read. Needs committing and reading before this phase can begin.

### Phase 8 — visual experience
Design tokens exist (brand violet, glass, ambient, 8-point grid). Not applied consistently —
the shared components were upgraded, individual pages were not.

### Phase 9 — validation
Every change so far ran: `tsc` (0 errors), ESLint (0 errors), `jest` (1,045 passing, 43 skipped
in 4 pre-existing opt-in DB suites), Docker production build, and post-deploy route checks.

**Not yet run:** the opt-in PostgreSQL integration suites, tenant isolation tests, browser E2E,
responsive viewport tests. HTTP 200 is not sufficient verification and none of this session's
dashboard work has been exercised in a browser.

---

## Known problems carried forward

1. **The test suite does not render pages.** Every crash this session came from a runtime
   mismatch the tests could not see. Two pages read `person.playingRoles` after it moved to
   `playerProfile`; TypeScript passed because each page declared its own interface.
2. **Local interfaces can lie about API responses.** Any page declaring what an endpoint returns
   can drift silently. Worth a lint rule or a shared response type.
3. **Production is far behind.** People, activities, governance, the player/profile split, the
   design system and all nine fixes are staging-only.
4. **The migrate image must ship with the app.** There is a schema change in the chain
   (`20261227020000_maidan_player_profile_split`) that an older migrate image would silently skip,
   leaving the app querying columns that no longer exist.
5. **Production has no grants for newer tables.** The `20261227010000_maidan_app_role_grants`
   migration fixes this, but only if the current migrate image is used.

---

## Production promotion checklist (needs sudo — not done)

1. Rebuild `behindplay-app:<tag>` **and** `behindplay-migrate:<tag>` from current HEAD.
2. Export both; confirm the migrate image contains 28 migration directories.
3. `sudo bash ~/finish-deploy.sh` on the VPS.
4. Verify `prisma migrate deploy` reports 28/28 and that `PlayerProfile` exists with
   `relrowsecurity=true` and `relforcerowsecurity=true`.
5. Confirm `btp_app_role` has grants on every new table, or `42501 permission denied`.
6. Do not copy staging or demo data into production.
---

## Phase 7 — reconnaissance complete, implementation NOT started

`Logo/BEHINDPLAY_CRICKET_IMPORT_CLAUDE_CODE.md` (210 lines) has been read. Findings below so
the next session does not repeat this inspection.

### What already exists — do not build duplicates

`ImportJob` and `ImportRow` are **already in the schema, already RLS-protected** (both
`relrowsecurity=true`, `relforcerowsecurity=true` on staging) and already carry a `tenantId`
with a composite relation. `ImportJob` has `jobNumber`, `importType`, `fileName`, `fileSize`,
`storagePath`, `status`, and row counters (`totalRows`, `validRows`, `invalidRows`,
`duplicateRows`, `importedRows`). `ImportRow` has `rowNumber`, `rawData`, `mappedData`,
`status`, `errors`, `warnings`.

That is a complete upload-and-preview substrate. The spec's instruction to "inspect
ImportJob and ImportRow before introducing equivalent tables" is satisfied: **extend them.**

`src/app/api/imports/route.ts` exists with a `GET`. Its current permissions cover ticket
requests, inventory and quotas — the spec is explicit that cricket imports must stay
**separate** from those. A new permission (e.g. `cricket:import`) is required rather than
reusing `requests:*`.

### What the spec requires and what it forbids

Implement now: authorised file upload, templates, player identity matching (two players with
the same name), scorecard approval with a separate reviewer, selector drill-through from a
runs figure to the innings behind it.

**Explicitly forbidden:** scraping CricHeroes. Their terms prohibit it; an open-source licence
cannot confer rights to provider data. Live sync and historical backfill need a separate
documented provider agreement and must not be built speculatively. "Connect CricHeroes" should
only appear when configured.

### Scope assessment

This is a multi-day feature — migration, templates, parsing, matching, preview UI, approval
workflow, statistics integration and tests. It was **not started**. The session ended before it
began, and starting it would have left it half-built.

### One constraint to respect

The spec asks whether `Match` belongs to ticket operations. It does — `Match` carries
`requestOpensAt`, `allocationDeadline` and ticket inventory links. Cricket fixtures must not be
collapsed into it without an intentional relationship.

---

## DECISION — tenancy model (confirmed by the product owner, 2026-12-29)

> "This product will be used by both BCCI and the states. Under states there would be
> districts and clubs."

The model is therefore:

| Level | What it is | Mechanism |
|---|---|---|
| **BCCI** | Its own tenant | Holds national records: national teams, national selections, BCCI office |
| **A state association** | Its own tenant | Fully isolated by RLS from every other state |
| **A district** | An `OrgUnit` of kind `DISTRICT` under the state tenant | Tree via `parentId` |
| **A club** | An `OrgUnit` of kind `CLUB` under the district | Tree via `parentId` |

### Why this is the right shape for the existing code

`OrgUnit` is already a tree — `parentId`, `parent`, `children` — and `DISTRICT` and `CLUB` are
already in `ORG_UNIT_KINDS`. Districts under clubs needs no schema change at all.

`ORG_UNIT_KINDS` has **no `STATE`**, and does not need one: a state is a tenant, not an org unit.
Adding `STATE` would be wrong — it would put every state's players behind one `tenantId`, and
there is no org-unit scoping in the isolation layer, so that would be a real leak rather than a
hypothetical one.

### The one genuinely open question

**How does BCCI see state data?** Not through the `platform` scope. That scope returns
`{ action: 'unrestricted' }` — it bypasses tenant filtering entirely — and it was designed for
the SaaS vendor. Handing it to BCCI would let a national officer read every state's players
with no audit trail and no way to scope it.

BCCI needs a governed cross-tenant read: authorised, per-state or all-states, logged. That does
not exist and must be built deliberately. Options include a `NationalDelegation` grant table
scoped by state and purpose, or per-record publication (a state publishes a player or a
selection to national level, which BCCI can then see).

**Recommendation: per-record publication.** It matches how cricket actually works — a state
nominates a player, BCCI sees nominations, not the whole register — and it keeps isolation
intact by making the exception explicit and auditable rather than broad.

### What this unblocks

District and club management is now clearly in scope and safe to build: districts and clubs
are org units inside a state tenant, which is exactly what the schema supports.

But it is **read-only today** — `/monitoring` and `/monitoring/clubs` have zero create and zero
edit, while `POST /api/org-units` exists. The backend can make a district; the UI never offers
it. That is the first journey to build, and it is now unambiguous.

---

## New requirements (product owner, 2026-12-29) — not started

### 1. Finance is revenue-only today

The Finance & facilities group holds Revenue and Check ticket totals. **There is no expenditure
anywhere in the product.** A Secretary needs both: money coming in and money going out, and
critically the *balance* — a budget that only records income cannot say whether anything is
affordable.

What is needed: expense records against a budget line, with the approval trail that already
exists for ticket allocations reused rather than rebuilt. Approved expenditure must be
immutable and correctable only by revision, per the editing rules above.

### 2. Apex minutes need to be uploaded, with OCR

The governance module stores minutes as **typed text** in `Meeting.minutes`. Nothing can be
attached, so the adopted minutes that actually exist — on paper, or scanned — have nowhere to go.

Required:
- Attach the minutes document to a sitting (the adopted one, and every previous one)
- OCR the scan, so a historical minute becomes searchable
- Keep the typed summary and the original scan as **separate things**. The scan is the record;
  the transcription is an interpretation of it. Overwriting one with the other would destroy the
  evidence, which is the opposite of what this module is for.

The schema already anticipates this: `Meeting.uncertainty` exists precisely because "scanned
historical minutes routinely carry dates and approval statuses that are not certain". OCR output
should populate that field rather than be presented as fact.

`Document`, `DocumentVersion` and `EFile` already exist and are tenant-isolated — check whether
they can carry an attachment before adding anything.

### 3. Built but not yet exposed: district and club correction

`updateOrgUnit` and `PATCH /api/org-units` now exist, with three hierarchy guards (no self-parent,
no descendant-parent, no code taken by a different unit) and audit logging.

**The UI does not use them yet.** `/monitoring` and `/monitoring/clubs` are still read-only, and
`/organisation` still offers create only. The backend is ready; the screens are not.
