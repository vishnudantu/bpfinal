# MAIDAN OS | Cricket administration and operations
**Master project brief, version 3 | 5 December 2026**  
**Build root:** `C:\cr` · **Repository:** https://github.com/vishnudantu/cr-sp · **Build environment:** Claude Code on Windows

## 1. Product mandate

Give a cricket body one operating record for its season. A district registrar should be able to submit a player once, a selector should see the evidence available at the time of selection, a manager should receive the approved squad, and finance should reconcile the tour against that same squad and sanction. A stadium manager should be able to follow a fault from inspection through repair, payment recommendation and match clearance. These two journeys define the product better than its menu.

A state association must be able to run independently. A national board must be able to run its own programmes and invite member associations to participate in specific competitions, submissions and grants. Ticket operations are one workspace within event operations. A player, committee meeting, grant or office file must exist independently of a ticket request or match.

## 2. Starting position and engineering decisions

Reviewed the public master branch README, package.json and Prisma schema. The package is aca-ticketops. Its foundation includes Next.js 15.5.29, React 18, TypeScript, PostgreSQL, Prisma 5, Jest and Playwright tooling. The schema includes Match, Venue, Organisation, RoleAssignment, ApprovalWorkflow, Allocation, TicketIssuance, GateScan, ImportJob and AuditEvent. The README describes sequential approvals, separate allocation confirmation and serializable issuance. Runtime behaviour, local changes and production data require local verification. Source references: [README](https://github.com/vishnudantu/cr-sp/blob/master/README.md), [manifest](https://github.com/vishnudantu/cr-sp/blob/master/package.json), [schema](https://github.com/vishnudantu/cr-sp/blob/master/prisma/schema.prisma).

| Existing structure | Decision for the expansion |
|---|---|
| Organisation links requesters and quotas | Preserve those references. Introduce tenant ownership and explicit affiliation separately. A requester directory entry grants zero administrative rights. |
| RoleAssignment defaults to GLOBAL and can reference a match | Introduce expiring memberships and scoped grants. Review every global grant before enabling a second customer. |
| Match stores tournament as text | Introduce competition, edition, season, team entry and fixture. Map existing Match IDs to fixtures where verified. Keep legacy events without a known competition usable. |
| ApprovalWorkflow belongs to ticket operations | Preserve its state transitions. Extract common policy and decision services incrementally behind a compatibility layer. |
| RequestAttachment and AuditEvent exist | Inventory storage, access checks and retention. Introduce stable document-version references and domain-specific audit events. |
| README flags disconnected storage, communications and MFA | Treat provider setup, privileged sign-in and recovery drills as release work. A package dependency alone proves no integration. |

Use a modular monolith with the existing application and database. Each domain owns its writes. Shared services handle identity, policy, files, audit, tasks and delivery of notifications. Defer service extraction until operating evidence justifies it.

## 3. Deployment and authority

| Capability | State association profile | National board profile |
|---|---|---|
| Organisation setup | State office, districts, affiliated clubs, academies and venues | Board departments, programmes, national squads and participating associations |
| Season administration | District entries, state trials, club leagues and state squads | National calendar, domestic competition entries, host appointments and national camps |
| Information exchange | Submit an approved squad, venue certificate or utilisation statement | Issue a call for submissions, validate packages, return corrections and accept revisions |
| Financial control | Department budgets, district grants, venue works and claims | Programme budgets, member grants, milestones, utilisation review and exceptions |
| Leadership reports | District coverage, player pipeline, competition delivery and venue readiness | Participation, submission completeness, host readiness and grant utilisation across authorised returns |

Use the same release and select the profile at provisioning. Support dedicated installations with separate databases, storage, keys, domains and backups. Offer hosted multi-tenancy after isolation testing. Onboarding captures branding, time zone, financial year, languages, org structure, authority matrix, enabled modules, number series, season categories and venue templates. Allow authorised edits with effective dates. Venue setup happens once and is reused across events.

A national administrator gets access to board-owned records and explicitly shared packages. For example, a state can share a verified eligibility outcome, squad list and named supporting documents for a competition while keeping private scout notes and unrelated proofs within the state. Record sender, recipient, purpose, field allowlist, exact versions, expiry and access history. Corrections create a superseding package and receiver acknowledgement. Revocation limits future access and records the disposition of previously exported copies. Independent installations can begin with a signed manifest and controlled import before introducing service-to-service exchange.

## 4. Cricket operations modules

| Workspace and owner | Required workflow and output |
|---|---|
| Affiliation and registration, registrar | Onboard districts, clubs and academies. Track affiliation evidence, inspection, approval, renewal and suspension. Register players by season and category. Process transfers, release requests and disputes with effective dates and retained history. |
| Talent identification, scouting lead | Publish district trials with capacity, eligibility and assessment rubric. Accept nominations and walk-ins, check in applicants, assign independent assessors, record role-specific observations and footage, shortlist and invite to camp. Track promising players across seasons. |
| Academies and development, head coach | Manage cohorts, nets, coach availability, attendance, skills baselines, individual plans, review dates and scholarships. Show progress against the player's own goals and record reasons for progression or release. |
| Selection, committee secretary | Convene panel, capture attendance, recusals and quorum, freeze eligible pool, compare evidence, record rationale and reserves. Publish only approved squad fields. Process withdrawals and replacements through a linked decision. |
| Competitions, tournament director | Model seasons, editions, age groups, men's and women's competitions, playing-condition versions, entry deadlines, team registration, group stages and knockouts. Detect team, official and ground clashes. Approve fixture changes and notify affected parties. |
| Results and performance, competition office | Import scorecards with provider IDs, match identity checks and a correction queue. Capture verified result, individual figures and source. Apply versioned points and tie-break rules. Publish provisional and official standings separately. |
| Team and tour management, team manager | Turn a sanctioned squad into a touring party with staff, availability, itinerary, travel legs, rooming, transport, kit, allowances, attendance and close-out. Manage replacements, cancellations and claims against the approved tour version. |
| Coaches and match officials, appointments officer | Register coaches, umpires, scorers, referees and observers. Track credentials, assessments, availability, conflicts, appointments, replacements, match reports, feedback, fees and settlement references. |
| Player welfare, authorised welfare and clinical staff | Provide restricted referrals, safeguarding case assignment, welfare follow-ups and return-to-participation clearance. Team managers receive availability and permitted restrictions. Clinical evidence and confidential reports require separate case access. |
| Leagues and franchises, league office | Configure franchise registration, team owners, player pool, retention or draft rules, squad constraints, contract periods, sponsor obligations and team submissions. Enable auction functions only for a competition that adopts them. |

### Talent record and first cricket pilot

Use a stable person ID with tenant-scoped player registrations, affiliations and external identifiers. A player can later become a coach or official. A login is optional. Store name variants, date of birth, playing roles, batting hand, bowling style, home district, season category, contact permissions, guardian relationship where applicable, verification status and evidence versions. Route likely duplicates to a registrar. Preserve both source histories and a reversible merge trail.

Assessments capture assessor, date, session, conditions, rubric version, scale, observation and optional evidence. Display missing observations as unknown. Keep scout opinion, verified match figures and the committee decision distinguishable. Record selection reasons and conflicts. Rankings support review. The authorised panel signs the outcome.

**Pilot journey:** A district nominates a U19 wicketkeeper. A registrar returns an unreadable proof, receives a replacement and verifies eligibility against the season rule. Two assessors file independent observations. A conflicted selector recuses. The committee records the player as a reserve and later approves a replacement. The manager receives the revised list. Both published squads, eligibility evidence and decision histories remain reproducible. Guardian access is limited to the linked player. A public squad export excludes date of birth, contact details and selector comments.

## 5. Documents, files and governance

**Document management.** Give every document a stable ID, owner, classification, category, linked subject, retention class and lifecycle. Each version records filename, content type, size, checksum, storage key, uploader, time, reason and review status. Keep metadata in PostgreSQL and private binaries in object storage. Upload into quarantine, validate type and size, scan, then release for review. Failed uploads and scans have visible retry states. An expired certificate stays in history and drops out of current compliance.

**Finding and issuing records.** Provide permission-filtered full-text and metadata search, optional OCR with review, saved searches, version comparison, expiring links, download history, bulk import with preview and exception rows, and audit-pack export with a version manifest. Apply access rules to snippets, previews, thumbnails, counts, exports and background jobs. Recheck permissions when serving downloads. Support retention schedules, holds, approved disposal and a disposal receipt. Treat acknowledgement, internal sign-off and provider-backed digital signature as separate evidence types.

**Official eFile.** Open a numbered file from correspondence, a player dispute, a grant or a repair. Track inward receipt, current desk, numbered note sheets, referenced document versions, movement, due date, decision, outward dispatch and acknowledgement. Signed notes are immutable. A correction becomes a subsequent note. A secretary can retrieve the exact attachments seen by the authority when sanction was issued.

**Governance and approvals.** Maintain office bearers, terms, committees, mandates, declarations, agenda, papers, quorum, minutes, resolutions and action closure. Bind decisions to role, scope, revision, policy, delegated principal, time and reason. Support single, sequential, parallel and quorum decisions, technical review, financial concurrence, returns, recusals and time-limited delegation. Publish effective-dated policies after simulation. Material changes reopen affected approvals. Escalation assigns attention. A competent officer supplies the decision. Obtain each body's actual limits, quorum and eligibility rules during onboarding.

## 6. Corporate, venue and match operations

| Module | Operating requirement and acceptance evidence |
|---|---|
| Budgets, grants and finance | Track allocation, sanctioned amount, commitment, receipt, invoice and settlement independently by year, cost centre, event and programme. A district grant has purpose, instalments, evidence of use, balance and review. Finance exports a reconciled settlement reference to accounting. |
| Procurement, contracts and vendors | Requisition, technical specification, RFQ or tender, restricted bids, comparable commercial statement, sanction, PO revision, delivery certification and three-way invoice match. Track vendor qualifications, conflicts, guarantees, renewals and performance. |
| Venues, facilities and stores | Configure stands, rooms, pitch squares, gates, assets and zones. Log defects, inspections, preventive work, warranties, contractors, parts, utility readings and stock transfers. A failed generator test blocks the linked clearance until independent verification. |
| Event planning and command | Instantiate versioned SOPs at offsets from event dates. Assign dependencies, evidence, reviewers, shifts and escalation contacts. Display critical blockers, freshness, department owner and next action. Preserve completed signoffs on reschedule. Maintain incident and shift-handover logs through post-event review. |
| Workforce and accreditation | Roster employees, stewards, contractors and volunteers by shift and duty point. Detect overlaps. Track briefing, passes, zone validity, lost credentials, vehicle permits and revocations. |
| Catering and hospitality | Consolidate departmental headcounts per day, meal and service point. Compare four vendors including taxes, minimum guarantees and delivery. Reconcile ordered, delivered, accepted, rejected and wasted meals with the invoice. Manage suites, invitations, occupancy and service obligations. |
| Commercial rights | Track sponsor contracts, category exclusivity, rights inventory, branding positions, event entitlements, proof of fulfilment, renewal and receivables. Flag a second sale of the same exclusive asset. |
| Ticket operations | Reuse requests, approvals, inventory, quotas, allocation, issue, handover, return and reconciliation. Show requested, approved, reserved, confirmed and issued quantities separately. Trace the reported missing Allocated status against the actual transition and query. Test partial approval, exhausted pools and repeat confirmation against existing data. |
| Secretariat and personnel | Maintain positions, appointments, duty records, leave, substitutions, training, compliance deadlines and restricted complaints. Assign actions to positions and record the individual who acted. |
| Communications and public information | Publish authorised fixtures, squads, notices and results through a reviewed public projection. Provide a separate product website describing capabilities and architecture. Tenant branding, public content and internal case files have distinct publication permissions. |

## 7. Workspaces and reporting

Start users at the work they own. A secretary sees files awaiting decision, committee actions and approaching deadlines. A selector sees eligible candidates and missing observations. A stadium manager sees the next fixture, overdue inspections and unresolved blockers. A board programme officer sees submissions due by member body and exceptions requiring review.

Use an organisation switcher with the active role and season visible. Provide saved filters, keyboard search, drill-down tables, bulk actions with previews, mobile check-in and evidence capture, accessible contrast and reduced motion. Use a clean, flat interface without gradients. Handle long names, mobile widths, low bandwidth and locally configured labels. Offline drafts must show pending sync until the server accepts them.

| Report | Definition and decision supported |
|---|---|
| Talent pathway | Unique players at nominated, attended, assessed, shortlisted and selected stages by cohort and season. Show denominators, missing data and district coverage. |
| Development and participation | Training attendance per scheduled session, completed development reviews, registered teams and players by competition and category. Restrict small or sensitive cohorts. |
| Secretariat | Time at current desk, median decision time, overdue actions and returned files by stage. Allow drill-down to the signed record. |
| Finance | Approved budget, outstanding commitments, certified expenditure and payments by programme. Show reporting period and accounting reconciliation date. |
| Venue readiness | Open critical blockers by venue and event with owner, evidence freshness and clearance status. Critical failures remain visible at any completion percentage. |
| Federation returns | Due, submitted, returned and accepted packages by member and edition. Use the latest accepted version for totals and show its effective date. |

All reports need metric definitions, applied filters, source records, last refresh and permission-aware export. Use real empty states. Reconcile imported totals before publication.

## 8. Implementation contracts and data protection

- **Identifiers and relationships.** Tenant owns registrations, competitions, cases, grants and documents. Competition edition owns team entries and fixtures. Selection decisions reference eligibility and assessment snapshots. Tour rosters reference squad revisions. Cross-organisation exchange uses package IDs and receipts. Add tenant-aware foreign keys and uniqueness where appropriate.
- **Commands.** Representative actions are submit nomination, verify eligibility, record assessment, publish squad, supersede document and accept member return. Validate scope and expected revision server-side. Commit business changes, audit entry and notification outbox atomically. Retries use an idempotency key. A conflicting revision returns the current version for review.
- **Privacy.** Classify public, internal, confidential and restricted records. Scope access by membership, role, purpose, subject and case assignment. Protect minors' records, identity proofs, bank details and medical information separately. Give safeguarding officers a restricted intake and escalation path. Confirm consent, retention and disclosure schedules with each deploying body before collecting live records.
- **Integrations.** Begin with versioned CSV/XLSX templates, row validation, dry run, import job ID and reconciliation output. Add adapters for authorised scoring, accounting, digital signatures, object storage and messaging. Store source IDs, delivery attempts and failures. Configure credentials per installation. Verify external access rights before provider-dependent delivery.
- **Deployment.** Provide development, staging and production configurations, private storage, privileged MFA, scoped service accounts, secrets rotation, structured logs, job monitoring, encrypted backups and a tested restore process. Document operator ownership, recovery objectives, expected volumes and peak workloads at discovery. Test registration deadline, document retrieval and matchday issuance loads separately.
- **Automation.** Permit reminders, missing-evidence detection, permission-filtered summaries and draft minutes with source references. Selection, sanctions, payments, confidential disclosures and safety clearances require attributable human decisions.

## 9. Existing data transition

1. Audit the local working tree, branch, migrations and actual schema. Inventory references to ACA, GLOBAL, default venues, seeds, hardcoded authority and globally unique identifiers. Record counts and ticket quantity totals per match and pool.
2. Rehearse on a restored, access-controlled copy. Introduce nullable ownership fields and an explicit legacy association mapping. Backfill in restartable batches. Quarantine ambiguous rows for review. Verify orphan counts, grants, attachments, issued serials, allocations, returns and audit links.
3. Compare before/after reports and existing API behaviour. Make ownership required after reconciliation. Switch reads in stages with feature flags, then enable another organisation. Record rollback steps, backup timestamp and restore evidence.
4. Protect production from demo bootstrap, destructive reset and reseeding. Keep issued identifiers and historical signed records stable. Rehearse rollback with post-cutover writes accounted for.

## 10. Delivery sequence and sign-off

| Release | Deliverable | Exit evidence |
|---|---|---|
| 0. Local audit | Map code, schema, data ownership, active branch, tests and differences from remote | Path-backed capability matrix with verified, partial, absent and unknown states. Ticket lifecycle baseline and migration rehearsal plan. |
| 1. Platform foundation | Organisation profiles, scoped membership, private document versions, audit, minimal decision workflow | Two test associations can use identical names and codes. Direct reads, downloads, search and exports respect membership. Existing ticket totals reconcile. |
| 2. First cricket pilot | District nomination through eligibility, trial assessment, signed squad and manager handover | Run the U19 scenario with synthetic records and operational staff. Demonstrate correction, recusal and replacement. |
| 3. Season administration | Competitions, officials, academies, scorecard imports, player plans and tours | Publish a fixture revision, resolve an appointment conflict, correct a result and close a tour claim. |
| 4. Association office | Full eFile routing, committees, contracts, procurement, budgets and grants | Reproduce a decision pack, reconcile a grant and match an invoice against independent receipt. |
| 5. Venue and event delivery | Maintenance, stores, catering, staffing, accreditation, SOPs, readiness and commercial rights | Run a pre-match rehearsal through operational handover and post-match settlement. |
| 6. National deployment | Member submissions, cross-installation exchange, delegated host operations and authorised aggregate reporting | Two independent states submit revisions. National staff review only released fields. Restore and tenant isolation drills pass. |

Sequence is a planning recommendation. Test the national submission contract in release 1 with synthetic member data so later federation work can reuse the model. Estimate each release after the audit using team capacity, integration dependencies, migration effort and named UAT owners.

## 11. Cross-module acceptance tests

1. A user serves two associations. Switching membership changes search, inbox, exports and API results. Removing one grant blocks subsequent access in that scope.
2. A district uploads corrected proof after verification. Prior decisions retain the original version. A material change opens review and blocks dependent publication until resolved.
3. A tour manager exports the sanctioned party and permitted travel fields. A coach's view excludes identity scans, clinical notes and bank details.
4. Two selectors submit the final decision concurrently. Exactly one revision is published. The other receives a conflict and can reload.
5. A fixture moves after 100 SOP tasks were generated. Pending offsets update with a change digest. Completed inspections stay historically accurate and relevant ones are flagged for reinspection.
6. A damaged seating block has issued tickets. Restrict future inventory, identify affected allocations and track authorised reassignment without erasing issuance.
7. A critical load test fails with 98% checklist completion. The event shows the unresolved failure and authorised clearance requirements.
8. A vendor partially delivers catering. Finance sees the quantity variance and the disputed amount. Payment recommendation uses verified receipts.
9. A national grant reviewer returns one state submission for correction. A second state cannot see either version. The board report updates when the correction is accepted.
10. A document under hold reaches scheduled disposal. Disposal is blocked, the reason is logged and only authorised records staff can resolve the hold.
11. An interrupted import is retried. Existing accepted rows stay unique, rejected rows carry actionable reasons and financial or roster totals reconcile.
12. Legacy tickets pass the same request, approval, confirmation, issue and return scenarios before and after the ownership migration.

## 12. Claude Code handoff

Place this brief beside the existing project files in C:\cr. Start Claude Code from that directory. Use the following opening prompt.

~~~text
Read MAIDAN_OS_MASTER_BRIEF_V3.md. Work in the existing C:\cr repository. Start with a read-only audit. Run Get-Location, git status --short --branch and git rev-parse HEAD. Inspect local project instructions, docs, package manifest, Prisma schema and migrations, session and permission checks, API handlers, approval and ticket transitions, imports, exports, tests and deployment configuration. Account for modified and untracked work without changing it.

Return a table of capability, evidence path, current behaviour, gap and recommended change. Trace the approved-to-allocated issue using the actual write path, confirmation step and inventory query. Identify what is reusable for state and national profiles, the smallest safe ownership migration, and the first talent and document workflow. Include adverse cases, affected files, data reconciliation, rollback and realistic dependencies. Flag everything that requires runtime verification. Stop after the audit report. Leave source, databases, dependencies and git state untouched.
~~~

**Implementation prompt for an approved slice**

~~~text
Implement the agreed slice in C:\cr using the audit findings. State its user journey, ownership boundary, affected paths, existing services to reuse and acceptance tests. Preserve unrelated local work and legacy records. Implement the normal and failure paths from the real UI through the database, including permission checks, revision history and retry handling. Use isolated fixtures. Run relevant checks, report actual results, show the acceptance scenario and list remaining gaps. Keep repository progress notes aligned with demonstrated behaviour. Treat production migration and rollout as separate operations.
~~~

## Operational specification inherited from V2

The following detailed requirements supplement the master scope. Association names in examples are illustrative. Apply the organisation profiles, implementation order and working directory specified above.
## 1. Product thesis and moat

MAIDAN OS is the operating record for a cricket association and stadium, covering regular administration as well as event operations. Every decision must link its origin, authority, supporting evidence, dependencies, approved financial commitment, execution, verification and retrospective accountability. Its competitive differentiation is a reusable, configurable operational graph, not a generic dashboard.

The platform must answer in seconds: What needs my decision? Who is responsible? What is blocked? What can endanger match readiness? What did the association spend, why, under whose authority and what was delivered? How did we handle a similar event last time?

Five compounding product assets:
1. **Decision graph**: request -> office note -> approval -> commitment -> work order -> proof -> invoice -> closure, always queryable.
2. **Venue operational graph**: asset -> location -> maintenance history -> contractor -> risk -> event dependency.
3. **Event memory**: versioned T minus 30 to T plus 7 playbooks, completion evidence, recurring incident patterns and postmatch learnings.
4. **Policy execution engine**: each association configures approval authorities, thresholds, separation rules, delegation, SOPs and escalation chains without source code forks.
5. **Evidence ledger**: immutable attributed history, approved artifacts, change records and measurable operational performance.

## 2. Shared foundation and system boundaries

Workspaces: Command; Governance & Approvals; Events & Matchday; Facilities; Business & Procurement; Association & Personnel; System Administration.

Shared cross-domain services: identity, organisation/venue/event context, scoped authorization, workflow engine, tasks/SLA engine, document/evidence system, notes and correspondence, audit history, alerts and notifications, global search, dashboards, exports, integration adapters.

Use a multi-tenant modular monolith unless the existing repo audit disproves compatibility. Identity, documents, workflow, event operations, finance and maintenance remain separate domains with typed service contracts. Never duplicate approval logic in each feature. No write permission is inferred from a visible button. No privileged action should depend on model output.

## 3. Organisation structure and access control

Hierarchy (configure to fit approved ACA bylaws and delegation policy): Platform -> Association -> Office/Department -> Venue -> Zone/Asset -> Event/Project -> Record. Users may have several memberships and act for multiple scopes with explicit grants. Also model job positions separately from people; authority attaches to approved position and scope, not names hardcoded into code.

Example positions/personas, **not a claim of actual ACA delegated powers**: President, Secretary, Treasurer, Chief Executive/Administrator, Apex Council Member, Stadium Director, Venue Manager, Head of Grounds, Chief Engineer, Electrical Supervisor, Finance Officer, Procurement Officer, Security Controller, Medical Coordinator, Catering Coordinator, Tournament/Event Director, Compliance Officer, Vendor, External Auditor, Observer.

Permission policy needs: tenant ID, organisation, venue, department, record type, record owner, event, amount and budget period, vendor affiliation, document classification, action, current state, valid delegation and approved acting role. Admin roles cannot automatically overwrite ledgers, self-grant financial authority, approve own requests, view unrelated confidential documents or bypass safety gates.

Role screen: matrix of capabilities; effective permissions preview; role cloning from template; grant start/end dates; approval by authorized admin; bulk revocation; permission audit; safe 'view as' simulator with no write ability; temporary access requests; emergency break-glass with reason, narrow scope, expiry and elevated review.

## 4. The universal approvals engine (make this a first-class product)

### 4.1 Record and workflow types

Requests can represent: maintenance sanction, procurement requisition, contract award, tender exception, budget transfer, payment recommendation, event proposal, ticket allocation, venue booking, travel, hospitality, overtime, catering, staffing, leave, document publication, SOP exception, vendor empanelment, incident corrective action, committee resolution or any future configurable custom request.

**Every request** should include: sequential reference number scoped to organisation/financial year; request type; title; summary; initiating department; requestor; owner; venue/event/project; requested amount (when relevant); currency and tax treatment; cost centre and funding source; priority; risk level; required-by date; source ticket or asset; justification; line items; attachments; linked records; watchers; confidentiality; submitted at; version; current stage; current assignee; SLA clock; final decision and reason; related tasks; action history.

**Approval state machine**: Draft -> Submitted -> Under Scrutiny -> In Review -> Approved / Rejected / Withdrawn. Nested states: Clarification Requested, Returned for Revision, Reassigned, On Hold, Escalated, Deferred, Cancelled and Expired. Every transition is validated; names/configurable display labels may differ but domain semantics must remain unambiguous.

A valid decision stores: acting principal, real authenticated user, authority role, delegation if any, action, exact record revision and policy revision, timestamp, reason/remarks, evidence snapshot/hash and effective date. Modification of material terms (amount, vendor, risk classification, scope, quantity, contract dates or delivery obligations) requires explicit invalidation of dependent prior approvals or policy-defined re-review. Never silently carry a prior approval into a materially modified request.

### 4.2 Policy builder

Visual policy designer with controlled publication: request type -> rule set -> stages -> condition -> eligible approvers -> quorum -> time limit -> next stage. Stages support single approver, sequential multiple approvers, parallel approvals, any one of a group, all of a group, committee quorum and final concurrence. Conditions support: amount bands, venue, department, funding type, sensitivity, safety classification, vendor exception, emergency flag, additional tax exposure and contract risk. Provide preview/simulation of policy against sample requests before activation.

Every policy has draft, review, approved, active and retired versions with effective date and migration policy for in-flight requests. A published policy must be immutable; edits create a new version. Preserve actual policies used for each historical decision.

Approval thresholds must be configurable, not invented. Examples: Tier A department authority within approved annual limit; Tier B venue director concurrence; Tier C finance verification and Secretary approval; Tier D Apex Council or authorized committee resolution. Actual thresholds, official powers, quorum and names must come from verified governance documents before production.

### 4.3 Separation of duties and fraud controls

Hard controls: requester cannot self approve where barred by policy; vendor creator cannot independently approve that vendor's sensitive changes; proposer cannot alone certify vendor delivery and approve payment; bank account changes require independent verification; sanction must not automatically mean payment execution; financial approver cannot retrospectively forge evidence. Distinguish recommendation, administrative approval, technical clearance, financial concurrence, sanction, order issue, receipt certification and payment marking.

Additional rules: never exceed granted approval limit by splitting line items or multiple requisitions to the same purpose; detect near duplicate proposals, round-sum fragmentation and related party declarations; introduce conflict of interest recusal and automatic eligible substitute resolution. Test server side authorization, not just front end UI.

### 4.4 Delegation, substitutions and escalation

Formal delegation needs original principal, delegate, scope, value limit, start/end, reason, approved policy, nondelegable actions, autoexpiry and revocation history. Out of office mode prompts delegation but does not automatically grant authority. Escalation routes to designated supervisor or alternate in line with formal policy; escalation never manufactures approval. SLA timers support reminders, pause with reason, workday calendars and deadline exceptions. Aging buckets: due soon, overdue, critical blocker, awaiting external party.

### 4.5 Edge cases

- Approver on leave or resigned midway.
- Parallel approvers give contradictory decisions.
- Policy edited after submission.
- Revised amount crosses a new authority threshold.
- Withdrawn request already has issued PO; invoke cancellation and reversal workflows.
- Vendor quote expires after technical clearance.
- Request submitted without mandatory evidence.
- Same user belongs to multiple approval roles; policy defines whether one signature can satisfy more than one stage (default no for segregated duties).
- Event rescheduled; due dates/SOP deadlines are recalculated with audit and notification.
- Emergency repair proceeds under narrowly documented provisional authority, with later ratification recorded as a separate action; never backdate approval or automatically make it valid.
- Temporary network outage; requestor drafts offline but no effective sanction is issued without server acknowledgement.
- One delegated approver is reassigned; original and delegated identities remain visible.
- Rejected vs returned for correction must be distinct; both preserve history.

## 5. Digital file movement, notes and official correspondence

This is a distinct major module. Build an **eFile** system, not just a comments field.

**File cover**: unique eFile ID, category, department, subject, author, related event/asset/vendor, confidentiality, retention class, ownership and current custodian; linked letters/circulars/attachments, full movement log and decision summary. A file may contain several note sheets and multiple approvals. Support creating a file from an incident, work order, contract or procurement request without retyping existing data.

**Note sheets**: sequential numbered notes, author/designation/date, rich text, mentions, editable draft until submitted, signed immutable snapshot when submitted, file references, inline citations to related records, recommendation vs decision semantics, optional attachments, visibility rules and signatures. Distinguish an informal team comment from an official office note and a binding sanction. Never permit editing an already signed note; use a followup note correcting it.

**Correspondence**: inward/outward registers, sender/recipient, receipt method/date, subject, attachments, confidentiality, acknowledgement, reply due date, reminders, dispatch reference and correspondence linkage. Templates for office orders, sanction proceedings, meeting agenda, minutes, inspection memorandum, show cause, completion certificate and vendor communication. Generate official PDF only after appropriate approval and with branding/date/reference number.

**File routing**: forward for remarks, seek clarification, add note, recommend, submit for sanction, return to origin, escalate, close, reopen with reason. Show movement timeline, current desk, dwell time, reminders and pending file count by department. Support multiple linked files without losing chain of custody; prevent unauthorized removal of attachments after signature.

**Notes workspace**: persistent personal notes, shared event handover notes, official eFile notes, shift handover notes and incident annotations with different permission/retention policies. Search must never surface restricted content from inaccessible notes. Staff notes cannot be promoted to official decisions without explicit reviewed action.

## 6. SOP and playbook engine

Do not store SOPs as PDFs alone. Model **published SOP template -> versioned tasks -> generated execution instance -> evidence -> verification -> clearance**.

SOP template fields: code and version; title; owner; scope venue/match type; legal or internal authority source; trigger (calendar, event state, work order, incident, meter threshold); relative due dates (T minus N hours/days, T plus N); prerequisites; location/asset; responsible role; checklist items; guidance, safe work conditions, required photos/readings/permits; escalation; reviewer role; criticality; recurrence; form schema; archival/expiry rules.

SOP life cycle: Draft -> Internal Review -> Approved -> Published -> Retired. Updates do not retroactively change past event tasks. Capture acknowledgment that relevant crew have read the current version, with mandatory training where required.

Task execution: Not Started -> Assigned -> In Progress -> Submitted for Verification -> Verified / Reopened / Blocked / Waived under policy. Every critical waiver must have authority, rationale, evidence, expiry and review. Photos, geolocation only when authorized, timestamp, serial number/readings, inspector signature, attachment integrity and exception reason recorded.

Dependency graph: floodlight readiness requires DG load test, fuel, electrical clearance, battery health and vendor completion; gate readiness requires turnstile tests, staffing, signage, radio check and emergency access. Completion percentage cannot override hard stop conditions. Certification and statutory clearance remain with competent human authorities; app status is only a record.

SOP catalogs (not exhaustive): pitch/outfield, grounds covers, irrigation, dressing rooms, practice nets, floodlights, DG power, batteries, substations, HVAC, lifts, water, toilets, waste, pest control, fire safety, emergency exits, CCTV, IT/network, broadcast, commentary facilities, medical and ambulances, security, police liaison, parking/traffic, ticket scanning, accreditation, crowd support, public address, cleaning, catering, media/VIP hospitality, signage, accessibility, cash handling and postmatch handover.

## 7. Match readiness and event mission control

**Timeline template:** T minus 30 planning and contract sanctions; T minus 14 mobilisation; T minus 7 technical testing; T minus 3 to T minus 1 final operational checks; match day live operations; T plus 1 to T plus 7 postmatch restoration and settlements. Allow per-event custom calendars and automatic due date adjustment with override review.

**Readiness board** for each department: status, tasks complete, critical blockers, owner, last inspection, evidence state, waiting on whom, deadline, proposed remediation, related incident and cost impact. Status codes should be explicit: Not Started, On Track, At Risk, Blocked, Submitted, Verified. Board requires a data freshness timestamp.

**Hard stops**: critical fire/life safety, invalid essential certificates, unsafe stands, essential power failure, uncontrolled exit blockage or other organization-defined critical hazards. Hard stops are reviewed and cleared only by authorized officers, not by matching a numeric readiness score.

**Live command**: common event clock; command log; incidents, geo zone, severity and time; action owner; cross department dispatch; communications timeline; handovers; police/medical coordination; issue board; before/after evidence; postmatch incident review. Security-sensitive information may require restricted views and secure handling. UI must never substitute for on-ground emergency protocols.

## 8. Departments and pre-match workforce planning

Departments: grounds, stadium engineering, electrical, DG/floodlights, mechanical/HVAC, IT/network, broadcast technical, police, private security, crowd management, medical and ambulance, fire/emergency, ticketing, accreditation, housekeeping, facilities, catering, logistics, venue admin, VIP and media hospitality, transport and stores.

For each assignment: person/team, supervisor, shift start/end, T minus offset, duty point/gate/zone, mobile contact where authorized, check-in, credential category, uniform/PPE, briefing, meal entitlement, transport, supplier company, overtime policy, incident escalation and handover.

Roster collisions and rest/time limits should be configurable. Do not assume a police deployment count until confirmed by the relevant authority.

## 9. Catering as a fully integrated vertical slice

The existing catering comparison workbook should be an Excel import/reference, not a live source of truth. Specific workflow:

1. Match created, match date and service windows configured.
2. Departments submit T minus 3, T minus 2, T minus 1 and Match Day headcount by breakfast/lunch/tea/dinner.
3. Catering officer consolidates quantities, dietary requirements and venue zone/gate without disclosing unnecessary individual details.
4. Up to four or more hotels submit buffet/bento options, itemized menu, per unit price, GST, packaging, setup, delivery charges, minimum guarantee, capacity, pickup/drop schedule, vendor documents and quotation expiry.
5. Comparable statement calculates per hotel/menu/service window total including taxes and delivery; flags mismatched inclusions and non-comparable quantities rather than silently ranking them.
6. Procurement/finance/competent sanction chain reviews; approved purchase order becomes immutable revision with amendment process.
7. Dispatch schedule per service drop tracks gate, time, supervisor, drivers, meal quantity, packing state, temperature/evidence checks where policy requires, handed over vs received and shortfall.
8. Actual received/consumed/wasted/rejected counts, complaint/quality incident, vendor service certification and invoice three-way verification.
9. Settlement and post-event vendor scorecard.

Useful data fields: event_id, event_phase, service_date, service_time_window, department, headcount_source/version, required_quantity, buffer_quantity, delivered_quantity, meal_type, menu_version, vendor_id, quotation_id, quote_line_id, net_unit_price, GST_rate, delivery_fee, buffet_staff_cost, minimum_order, cost_center, PO_id, receipt_id, officer_verified_by, rejected_count, wastage_count, issue_notes, delivery_photo, status.

Approval changes must update commitments and notify delivery teams without silently changing confirmed vendor dispatches. Any next-day revised headcount shows variance and reapproval status.

## 10. Other flagship workflows

**Broken chairs before international match**: incident/defect -> affected stand/seat zones -> event seat restriction proposal -> engineering estimate -> approval file with notes -> quotations and vendor comparison -> sanction -> purchase order -> installation photos and quality inspection -> independent clearance -> controlled inventory release. Historical issued tickets require an exception handling process rather than deletion.

**Generator battery replacement**: maintenance issue -> DG asset history -> engineer technical note, failure readings and photos -> risk/blocker on event board -> budget check -> quotations -> competent authority approval -> procurement -> supervised installation -> load test evidence -> safety clearance and verified completion -> invoice matching.

**Vendor invoice**: contract + PO -> service delivery evidence -> goods/service receipt -> quality confirmation by nonrequesting official -> tax and duplicate validation -> finance review -> payment recommendation -> exported authorized settlement reference. Actual bank movement remains external unless separately approved, implemented and secured.

**Committee resolution**: agenda -> meeting notice -> attendance/quorum -> minutes -> recorded resolution (subject to approved governance rules) -> assigned actions -> progress and documents -> closure with evidence -> searchable institutional history.

## 11. Additional modules to make the product complete

- **Facility hierarchy**: venues, stands, blocks, rooms, lifts, gates, utility corridors, seats, infrastructure assets, QR codes, inspections, warranties, AMC, working hours and failure history.
- **Preventive maintenance and CMMS**: fault severity, service level, crew, parts, permit to work, vendor, timesheet, costs, independent inspection and rework.
- **Stores**: consumables, stock in/out, reorder, issue vouchers, receipt evidence, intervenue transfers, supplier linkage, stocktakes, wastage.
- **Procurement and tenders**: vendor registration, compliance/KYC under role restrictions, RFQ, sealed submissions, tech/financial scoring, commercial negotiation, PO, modifications, delivery and performance review.
- **Finance and contracts**: budgets, annual sanction limits, commitments, expenses, cash advances, tax/GST fields, performance guarantees, contract renewals, asset capitalization references, audit queries and controlled export.
- **Ticketing**: preserve existing allocation engine; later integrate request approval and event restrictions with transactional quota and seat control.
- **Accreditation and security**: zones, restricted access, staff/contractor validity, vehicle access, lost card revocation and gate records, respecting privacy and official authority.
- **Governance**: office orders, meeting papers, committee resolutions, delegated authority, disclosures, compliance calendar and statutory filing references.
- **Personnel**: staff directory, duties, shift rosters, permissions, leave, app-specific training, contractor supervision and attendance where authorized.
- **Commercial**: hospitality boxes, signage/rights inventories, sponsor deliverables, concession/vendor agreements, venue hire and receivables.
- **Events**: resource reservations, rooms, fixtures, venue conflicts, accreditation, host broadcast requests, parking, permits, event settlements.
- **Utilities**: meter readings, diesel consumption, energy, water, maintenance costs, environmental KPIs.
- **Customer support and complaints**: categorized complaint, event link, service level, anonymization/redaction, assignment, resolution and verification.
- **Insights and export**: daily pending approvals, average dwell time, overdue critical SOPs, spend vs committed, repeat equipment faults, service quality, readiness change log, evidence completeness and audit pack.

## 12. Interface design requirements

A high quality operations console must be efficient with dense information, not just decorative.

**Global shell**: branded wordmark and tenant switcher; persistent left navigation with workspaces; quick switch for venue and event; searchable command palette; top quick-create; notifications; My Inbox counter; profile and acting authority indicator.

**Command Centre**: My Decisions (approval cards with amount, age, risk and next action), Match Countdown, Readiness by Department, Action Required Today, Incidents and Critical Issues, Pending Bills, Venue Fault Heatmap, chronological Activity and Handover feed. Every metric clickable to source records and its refresh timestamp.

**Approval detail**: wide main pane with request, justification, quote comparison, linked files and notes; narrow right decision pane showing routing, financial authority, policy rationale, available budget, previous signatures, conflict warnings, forward/return/escalate controls. A sticky desktop action bar should never conceal mandatory evidence. Design needs a mobile compact review interface for quick authorized decisions.

**Digital eFile**: file metadata/header, two tabs 'Note Sheet' and 'Correspondence', chronologically numbered notes with immutable signed cards, movement timeline, linked docs, route dropdown, visibility tags, export to official proceeding.

**SOP builder**: nested step editor, due offset, role, evidence requirement, dependency diagram, stage preview, publication workflow, diff of versions and simulated match calendar.

**Match workspace**: event command banner, day clock, tabs for Readiness / Tasks / Workforce / Vendors / Catering / Incidents / Tickets / Finance / Files / Postmatch; department owners; live blocker sidebar; gate and stand views where actual source data exists.

**General tables**: filters, saved views, row selection, bulk actions gated by permissions, column manager, pinned identifiers, CSV export, keyboard shortcuts, clear status chips, deep links, unread updates, comment mentions, side panel record inspection. Support responsive layouts, screen readers, reduced motion, long Telugu names and optional Telugu UI translations later.

**Design direction**: original premium operational UI, modern typography, spacious top-level shell, meaningful visual hierarchy, deep detail tables, conservative surfaces, accessible contrast, dark/light mode, configurable association brand. No synthetic KPI figures, dummy transactions in production, arbitrary stock photos, copied proprietary UI or client-only mock approvals.

## 13. Logical data model (adapt to repository; do not duplicate existing tables)

Common: tenants, organizations, organizational_units, venues, departments, positions, memberships, role_grants, role_permissions, delegated_authorities, conflicts_of_interest, audit_events, idempotency_keys.

Approval engine: approval_policy, approval_policy_version, approval_stage_definitions, approval_stage_rules, approval_route_simulations, approval_instances, approval_steps, approval_decisions, approval_delegations, approval_escalations, approval_exceptions, requests, request_revisions, approval_evidence_links.

Files: efiles, file_movements, file_memberships, note_drafts, signed_notes, correspondence_inward, correspondence_outward, document_versions, document_access_grants, signatures, confidentiality_labels, record_retention_policies.

SOPs: sop_template, sop_template_versions, sop_steps, sop_step_dependencies, event_sop_instances, event_tasks, event_evidence, reviewer_signoffs, readiness_gate_definitions, readiness_gate_results, waiver_requests, incident_links, shift_handover_notes.

Operations: venues, zones, assets, defects, inspections, work_orders, preventive_maintenance_plans, staff_duties, contractor_assignments, material_requisitions, stock_movements, vendor_service_receipts, incident_records, incident_updates.

Finance/vendor: vendors, quotes, quote_line_items, comparative_statements, purchase_requisitions, budgets, commitments, purchase_orders, po_revisions, receipts, invoices, invoice_match_results, payment_recommendations.

Catering: meal_service_windows, departmental_headcounts, catering_requirement_revisions, meal_package_options, delivery_runs, meal_delivery_receipts, quality_issues, meal_reconciliations.

All records: enforce tenant scope; relevant venue/event scope; actor identity; creation/change timestamps; revision sequence; read/write policies and retention classification. Use immutable decision events and durable outbox messages, not mutable history text.

Avoid ambiguous cross tenant references; enforce tenant foreign key guards and server-side principal context. Use transactional write patterns and domain-level tests. For routes/actions, verify scoped authorization and conflict of interest on the server. Use migrations only after explicit approval and backup/checkpoint validation.

## 14. Notifications, jobs and integrations

Channels: in app; approved email; optional SMS and WhatsApp only after authorized provider connection and consent/operational basis where applicable. Push digests to avoid noise; urgency escalates by policy. Triggers: assigned approval, imminent SLA breach, expired quote, missing evidence, SOP overdue, readiness hard stop, vendor delay, certificate approaching expiration, committee task overdue and change of approved PO.

Retry with outbox/queue, deduplication and delivery receipts. Disclose failed notifications and do not equate 'sent' with 'read'. Calendar integration needs timezone correctness, especially T-offset event date changes. Export to Excel / PDF with scoped access and reproducible filter criteria; never create an unlogged administrative export.

AI (after robust database foundation): permission checked assistant summarizing eFiles, locating relevant SOP versions, suggesting missing evidence, drafting committee minutes and identifying repetitive vendor issues. Show source links and confidence/unknowns. Human approval is mandatory for all consequential transitions; no automated sanction, payment, ticket issue or life safety clearance.

## 15. Security and resilience baseline

Apply OWASP ASVS 5 principles suitable to actual threat model. MFA for privileged approvers. CSRF/XSS/SSRF/injection defenses. Confidential document access via signed URLs and virus scanning. Explicit permission checks for APIs/background jobs. Independently verify uploads, signatures and file ownership. Audit must be append only to routine admins; preserve corrective events. Set security-sensitive audit retention and recovery plans with legal review. Rate limits, structured log correlation, backups and tested restore. Event critical features should have documented offline/fallback procedures, not unverified offline guarantees.

External references for product requirements and safety planning (not a claim of certification):
- SGSA operations manual: https://sgsa.org.uk/safety-management/operations-manual/
- SGSA Green Guide: https://sgsa.org.uk/green-guide/
- ISO 41001 facility management: https://www.iso.org/standard/68021.html
- OWASP ASVS: https://asvs.owasp.org/

