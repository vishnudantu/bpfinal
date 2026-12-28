# Behindplay / MAIDAN OS — review brief

A working document for an external reviewer. Written to be accurate rather than flattering;
the "known problems" section is the part that matters most.

---

## 1. What it is

A multi-tenant SaaS for **cricket associations** — the bodies that run district, state and
national cricket. The premise from the product owner:

> Behindplay should be the working home of a cricket association: the place where people plan
> cricket, make decisions, complete work and preserve institutional history.

It is not a scoring app and not a fan app. It is the **administration** system: the people,
the fixtures, the money, the governance and the record.

Two distinct products share one codebase, separated by hostname:

| Host | Audience | What they see |
|---|---|---|
| `staging.behindplay.com` | The vendor (SaaS owner) | Tenant directory, onboarding, cross-tenant administration |
| `<tenant>.staging.behindplay.com` | An association's staff | Everything below |

The tenant is resolved from the **first DNS label of the Host header**. An account belonging to
`alpha` cannot sign in on the platform host — the app reads `staging`, finds no such tenant, and
rejects with a generic "Invalid email or password".

---

## 2. Scale

| | |
|---|---|
| Commits | 68 |
| Lines of TypeScript/TSX | ~40,200 |
| Prisma models | 109 (100 tenant-owned) |
| Database migrations | 28 |
| Page routes | 66 |
| API route handlers | 136 |
| Test files | 73 (1,045 tests passing) |

---

## 3. Stack

- **Next.js 15** App Router, React 19, TypeScript strict
- **PostgreSQL 16** via **Prisma 5.22**
- **Tailwind** + **shadcn/ui** (full Radix primitive set)
- **motion** (Framer Motion's successor) for animation
- **Zod** for validation at every boundary
- Docker Compose; Caddy for TLS and routing

---

## 4. The multi-tenancy model — the most important thing to understand

Isolation is enforced in **two independent layers**, deliberately redundant:

**Layer 1 — a Prisma client extension** (`src/lib/tenant-prisma.ts`) rewrites every query to
scope by the session's tenant. It classifies each model into one of:

- `PLATFORM_ONLY_MODELS` — `Tenant`, `Role`, `Permission`, `RolePermission`, `PlatformSetting`.
  A tenant session querying these is **refused**.
- **Tenant-owned models** — queries get a `tenantId` filter; writes get one injected.
- **Account tables** — `User`, `RoleAssignment`, scoped through the user.

Anything unclassified is **refused by default**. A new table added to the schema is closed until
someone classifies it.

**Layer 2 — PostgreSQL row-level security.** Every tenant table has:

```sql
ALTER TABLE "X" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "X" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "X"
  USING ("tenantId" = current_setting('app.tenant_id', true)::text
         OR current_setting('app.is_platform', true)::boolean = true)
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::text);
```

`FORCE` matters: it applies the policy to the table **owner** too, so a bug that connects as the
owner cannot bypass isolation.

Every foreign key is **composite**, pairing `tenantId` with the referenced id:

```sql
FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id")
```

That makes it impossible at the database level to reference a row in another tenant, even if
application code were bypassed entirely.

### Tenant scopes

`AsyncLocalStorage` carries a scope through the request: `tenant` | `platform` | `user` | `none`.

- `none` refuses **every** model before the platform-only list is consulted
- `platform` is unrestricted — the SaaS owner sees across tenants, but **cannot write** tenant
  records (`requireTenantId()` throws 403)
- `tenant` is scoped to one tenant
- `user` is for sign-in before a session exists; may touch only that account

### A known sharp edge

Returning a bare promise from a scope callback loses the tenant. It must be `async () =>` with
awaits inside. This bit us repeatedly and is the kind of thing a reviewer should look for.

---

## 5. Modules

### Governance (newest, least tested by real use)
Meetings, agenda items, decisions, actions, attendance, minutes.

Design rules that shape the schema:
- **A decision is immutable.** A changed decision is superseded by a new one, never edited. There
  is no update route.
- **Adoption is separate from drafting minutes.** A meeting sits at `MINUTES_DRAFTED` until
  adopted; the difference is stored, not implied.
- **An action cannot close without saying what was done.** A closure note is required.
- **Declared conflicts of interest are recorded**, not assumed away.
- **Uncertainty is a field.** Scanned historical minutes carry dates that are not certain; there
  is a column for saying so rather than inventing a date.

### Players vs People
Split deliberately, and recently. See §6.

### Ticketing
The oldest and most complete module: match ticket requests, allocations, inventory pools,
quotas, distribution, issuance, returns, gate scanning, reconciliation, revenue.

### Selection
Seasons, nominations, eligibility checks, assessments, recusals, squad review, squad publication.

### Administration
Users, roles, permissions, invitations, MFA, audit log, settings, imports/exports, workflows.

---

## 6. The player/person split

This was a structural correction. Originally `Person` carried `battingHand`, `bowlingStyle`,
`playingRoles` and `homeDistrict` directly — so **every human in the system**, including an
administrator who had never held a bat, had a cricketer's attributes.

`Person` is now just a human. Those attributes moved to `PlayerProfile`, one-per-person,
nullable. A person may be one, both, or neither.

Consequences worth reviewing:
- The players register now lists **players**, not every person.
- Creating a person still accepts cricket attributes on the same request (the caller's contract
  is unchanged) but stores them on a profile, and creates none when there's nothing to store.
- The migration copies data before dropping columns, and enables RLS **after** the copy — a
  forced policy would have refused every row before it was written.

---

## 7. Design system

Built as shared tokens and components rather than per-page, so changes propagate.

**Palette.** Brand colours: cyan `#00AEED`, violet `#5C29F4`, pink `#FF165D`.

A deliberate constraint: **cyan on white measures ~2.5:1 and fails WCAG AA for text.** The
violet measures ~5.8:1 and passes. So violet is the primary — every surface that holds text — and
cyan appears only in gradients, focus rings and decoration where it carries no label.

**Depth** is four layers, back to front: ambient light → page surface → glass panels → content.
Glass alone on a flat page is just a grey rectangle, so every glass surface is paired with ambient
light behind it.

**An 8-point grid** drives spacing, radii and icon boxes. Touch targets step 40 / 44 / 48; 44 is
the WCAG 2.2 minimum.

**Text hierarchy** is three named roles — `text-display`, `text-section`, `text-body`.

**Motion** has one vocabulary with a stagger ceiling, and is opt-out under
`prefers-reduced-motion` and `prefers-reduced-transparency`.

---

## 8. Known problems — please read this section first

These are real, found and acknowledged. Several were found by the product owner using the app,
not by the test suite.

### 8.1 The test suite does not cover the user experience
1,045 tests pass. They validate services against the schema and the tenant extension. They do
**not** render pages. The consequence was concrete: the player/profile split broke two pages at
runtime and every check I ran passed.

### 8.2 Local interfaces can lie about API responses
Two pages declared their own `interface` saying `playingRoles` was flat on `person`. After the
split the API nested it. TypeScript checked the page against its own belief and found nothing.
One page did `for (const role of m.person.playingRoles)` on `undefined`, which threw a TypeError
and blanked the page.

This is a **class** of bug, not a one-off. Any page declaring what an API returns can drift silently.

### 8.3 A CSS-only transformation hid a validation error
Four inputs carried `className="font-mono uppercase"`. The CSS rendered what was typed in
capitals while the value stayed lowercase, so the field displayed `FIN` and submitted `fin`. The
user saw a valid-looking value that was then rejected, with no way to see the discrepancy.
Fixed by uppercasing on entry — but it's the general pattern worth hunting for.

### 8.4 Raw identifiers in forms
Forms asked for `Person ID` and `Unit ID` typed by hand. No association staff member knows what a
cuid looks like. Replaced with searchable pickers, but other modules may still have the same
shape.

### 8.5 Navigation is under-built
The sidebar consolidates ~45 destinations into six groups. **In-page tabs were designed but never
built**, so several groups hold multiple destinations with nowhere to put them. This is the
largest known usability gap.

### 8.6 The design system is applied unevenly
The shared components were upgraded, but not every page consumes the motion presets or the new
surface utilities.

### 8.7 The migrate image must ship with the app
The application connects as a non-superuser role. Migration-created tables are owned by the
superuser, and ownership confers nothing on a different role — so a migration that creates a table
without granting it produces `42501 permission denied`. This broke silently once, and again when
the app image was rebuilt without the migrate image, causing a migration to be skipped.

### 8.8 Production is behind
Production runs an older image. People, activities, governance, the player/profile split and the
design system have gone only to staging.

---

## 9. What would be most useful to review

In priority order:

1. **Information architecture.** Six sidebar groups holding ~45 destinations, with tabs
   designed but unbuilt. How should this be restructured?
2. **The interface for a first-time user.** An association secretary recording an apex member, or
   a clerk raising a ticket request. Are the flows discoverable?
3. **Visual hierarchy and density.** The tables in particular — they were described as boring.
4. **Anything in §8 that looks under-addressed**, and what else has the same shape.
5. **Whether the governance module's design rules are right** — immutable decisions, separate
   adoption, mandatory closure notes.

---

## 10. Access for review

- SaaS owner: `https://staging.behindplay.com/login` — `platform@example.com`
- Association: `https://alpha.staging.behindplay.com/login` — `alpha-admin@example.com`

Passwords are held in `~/staging-creds.txt` on the server.

The staging tenant contains realistic **Andhra Cricket Association** structure — the ACA-VDCA
Stadium, Indira Gandhi Municipal Stadium, Kurnool and Tirupati grounds, district associations,
BCCI, sponsors. The **people are deliberately fictional** with invented contact details, because
fabricating named individuals and presenting them as an association's members would be invented
data about real people.