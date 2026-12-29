# Behindplay — module readiness and blockers

Assessed 2026-12-29 · HEAD `475b3fa` · staging `behindplay-app:visual`

**How to read the readiness scale.** "Complete" means a person can do the whole job in the
product — create it, correct it, retire it, and see it reflected where it is used. Almost nothing
here is complete. Most modules can *create* a record and none can reliably *correct* one, which
is the single largest gap in the product.

| Grade | Means |
|---|---|
| **Complete** | Create, edit, retire/restore, correct with history, and used somewhere |
| **Partial** | Create works; edit or correction missing |
| **Read-only** | Can view; cannot change anything |
| **Stub** | Screen exists, backend capability missing or unreachable |

---

## Module readiness

### Governance — Partial
Meetings, agendas, decisions, actions, attendance, minutes. Search now works across titles,
minutes and resolutions.

- **Missing:** minutes cannot be uploaded. Typed text only, so the minutes that exist as scans
  have nowhere to go. OCR required, and its output belongs in `Meeting.uncertainty` — the field
  exists for exactly this.
- **Missing:** no edit path for a draft sitting's details.
- **Working as intended:** decisions are immutable and superseded rather than edited. That is not
  a gap.

### Positions — **Complete** (finished this session)
Create, edit, retire, restore, all audited with old values. The reference example of what
"finished" looks like here.

### Districts & clubs — Partial
`OrgUnit` create, edit, and hierarchy protection are done and the cycle guard is proven — a unit
cannot be placed under its own descendant.

- **Missing:** `/monitoring` and `/monitoring/clubs` are still read-only. Editing exists only on
  the Structure page.
- **Missing:** assigning officers to a district.
- **Missing:** affiliating a club to a district.

### Players — Partial
Registration works, and the player/profile split is sound: the register lists players, not every
person.

- **Missing:** multi-step registration with documents. It is a flat form.
- **Missing:** duplicate detection — two people with the same name can be created freely.
- **Missing:** eligibility calculation. Staff enter a date of birth and reason about age
  themselves.

### Officials & coaches — Partial, and recently broken by me
Separate registration exists at **Training → Coaches & officials**.

- **Fixed this session:** the person list came from the players register, so a non-playing umpire
  could not be registered at all. Now lists everyone.
- **Missing:** certification expiry reminders.
- **Missing:** availability tracking.

### Roles & permissions — Partial
Custom roles can be created with per-permission selection.

- **Missing:** role *editing*. A role can be created and not corrected.
- **Missing:** roles are global only. "Umpire for Kurnool district" cannot be expressed — an
  association needs scope, not just a permission list.

### Scorecards — Partial
The form is usable: two tables, players by name, overs entered as `10.3`, strike rate and economy
calculated.

- **Missing:** auto-loading both playing elevens.
- **Missing:** importing an existing scorecard, which is what a scorer actually wants.
- **Missing:** correction after approval, with a reason.

### Academies & training — Partial
Assessment rows now work: skill, previous score, current score, coach's observation.

- **Missing:** videos, individual goals, scheduled review.
- **Missing:** attendance for a whole group at once.

### Finance — **Read-only, and incomplete**
Revenue exists. **There is no expenditure anywhere in the product**, so nothing can say whether
anything is affordable. A budget that records only income is not a budget.

### Ticketing — Partial, the most developed area
Requests, allocations, inventory, quotas, distribution, gate scanning, reconciliation.

- **Known defect, fixed:** the dashboard showed the same number under two labels.
- **Missing:** expenditure side of match operations.

### E-files — Partial
Create and view. Recently relabelled — "Custodian" is now "Person responsible".

- **Missing:** note sheets, file movement, department routing.

### Reporting — Read-only
Reports and revenue. No role-specific saved views, so every user sees the same numbers.

### Audit / change history — Read-only
Records changes. Not yet a useful investigation tool — no filtering by entity or actor.

---

## Where I am genuinely stuck

### 1. How BCCI sees state data — needs your decision

The tenancy model is settled: BCCI and each state are separate tenants, with districts and clubs
as org units underneath. But **BCCI's view across states is unbuilt and cannot be improvised.**

The `platform` scope returns `{ action: 'unrestricted' }` — it bypasses tenant filtering entirely,
by design, for the SaaS vendor. Handing that to a national officer would let one person read every
state's register with no scoping and no audit trail.

Recommendation: **per-record publication.** A state nominates a player, BCCI sees nominations.
That matches how cricket works and keeps the exception explicit and auditable.

Until this is decided, anything built for BCCI risks being thrown away or leaking.

### 2. Which roles exist — needs your decision

Fifteen role-specific dashboards were requested. Ten roles exist; eight are ticketing
operations. There is no President, Secretary, Treasurer, Selector, Coach, Umpire, Player, District
administrator or Stadium manager.

Four genuinely distinct dashboards are possible today. Fifteen would require inventing roles —
a permission decision that is not mine to make.

### 3. The edit gap is systematic, not incidental

**Create exists almost everywhere. Edit exists in two places — org units and positions, both
added this session. Delete, archive and correction-with-history exist nowhere.**

This is not a list of oversights. It is one missing discipline applied consistently across ~30
modules. Fixing it means auditing every module, which is why nothing has been claimed about it.

---

## What verification I have and have not done

**Run:** `tsc` (0 errors), ESLint (0 errors), 1,056 jest tests passing, Docker production build,
post-deploy API checks, and end-to-end API tests for district and position editing — including the
rejection cases and the audit record.

**Never run:** tenant isolation tests, permission tests, browser end-to-end tests, responsive
viewport tests. The 43 skipped tests are the four pre-existing opt-in database suites.

By the standard "an HTTP 200 alone is insufficient verification", **most of this product is
under-verified.** No browser has loaded these pages in this session. Two runtime crashes reached
staging that 1,045 tests had passed over, because the tests exercise the schema and the services —
never the pages.

---

## Two bugs I caused

Both from the player/profile split, both found by other people rather than by tests:

1. The squad pages read `person.playingRoles` after it moved to `playerProfile`. One did
   `for (const role of undefined)`, which crashed the page.
2. The officials form read `/api/selection/people`, which after the split returns only players —
   so a non-playing umpire could not be registered at all.

The shared shape: **an endpoint kept working but silently answered a narrower question than its
caller expected.** Worth a lint rule or shared response types, because the same thing will happen
again.

---

## Production

**Five-plus releases behind**, untouched. Promoting needs `sudo` and the **rebuilt migrate image** —
there is a schema change in the chain (`player_profile_split`) that an older migrate image would
silently skip, leaving the app querying columns that no longer exist.

Also required on promotion: the `app_role_grants` migration. The application connects as a
non-superuser, and migration-created tables are owned by the superuser — without those grants every
new table returns `42501 permission denied`. That failure is silent until a user hits it.