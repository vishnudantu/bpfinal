# Behindplay | Cricket Data Import Centre

**Implementation instructions for Claude Code**  
**First association** · Andhra Cricket Association (ACA)  
**First provider** · CricHeroes  
**Working directory** · `C:\cr` on Windows, PowerShell 5.1

## 1. Your assignment

Implement the feature in the existing Behindplay application. Deliver working code, database migrations, sample files, screens and automated tests. Continue through the independent work even when provider access is pending. A plan, a mock dashboard or a working parser alone is insufficient.

The first demonstration must let a district administrator import records, resolve two players with the same name, correct a score and submit the match for approval. A separate reviewer must approve it. A selector must then be able to click a player's runs and open the innings behind that number.

Build for multiple state associations. Keep all matching, files, permissions and statistics inside the signed-in association. ACA is the pilot. It must never be a hard-coded default.

### Working rules

- Read the repository instructions. Check the current branch, remote, working tree and package scripts. Preserve unrelated edits. Use a feature branch and the project's existing package manager.
- Inspect existing functionality once. Extend it where possible. Keep a short checklist of completed work and outstanding evidence. Avoid restarting completed phases.
- Run locally against an isolated database. Prepare staging instructions. No live staging or production changes, real invitations, external messages or real data imports are authorised by this document.
- Do not print credentials, read unrelated private files or send player records to external AI services.
- Keep changes focused. Test the smallest failing case before rerunning a large suite. Do not run multiple heavy builds and browsers concurrently. After two identical failures, inspect the relevant input, logs or database state before another attempt.
- Report a genuine blocker once, state which feature it affects and continue everything else that can be verified.

## 2. What the GitHub research established

Use these pinned references for design research. Live extraction was not tested. None establishes complete association coverage.

| Reference | Useful findings | Decision |
|---|---|---|
| [pupattan/cricheroes](https://github.com/pupattan/cricheroes/blob/eb1d570ed76bd47a69f1aceb7078b09e9a50c4fc/cricheroes/cricheroes.py) | Python and Selenium. Team profiles, members, recent match summaries, team statistics and leaderboards. Match records include tournament, date, venue, score and result. | Use the field inventory for the team and fixture importer. Its 2023 HTML dependencies are fragile. The MIT licence covers code subject to its conditions. |
| [Mahipal Dudi team script](https://github.com/mahipaldudi0905-cloud/cricheroes-profile-/blob/e6f4e9fc22cf1698810d8944f61e98d3049adbdd/cricheroes_scraper.py) and [spreadsheet script](https://github.com/mahipaldudi0905-cloud/cricheroes-profile-/blob/e6f4e9fc22cf1698810d8944f61e98d3049adbdd/cricheroes_batch.py) | One starts from a team. The other expects a spreadsheet containing profile links or IDs. Both illustrate player attributes and career summaries. | Reimplement the spreadsheet mapping experience independently. No repository-wide reuse licence was identified. Team or player IDs alone cannot enumerate ACA's archive. |
| [DesiCrics](https://github.com/1-harshr/DesiCrics/tree/66d777fafeef93907b1b4ebde49e119ed361ddf9) | Independent cricket scoring application. No dedicated association import implementation was identified. | Study scoring and mobile workflows for a later release. Do not copy source or assets without permission. |

### Access boundary

The [ACA page](https://cricheroes.com/association/38/andhra-cricket-association/home?yearId=104) identifies association 38 and a filter value of 104. Confirm the season represented by that filter. Do not treat the page as the complete historical archive.

[CricHeroes terms](https://cricheroes.com/terms-of-services) prohibit scraping. Do not install or run third-party scrapers, automate the website, guess private endpoints or reuse browser credentials. An open-source licence cannot give rights to provider data.

**Implement now** — upload authorised files, recognise profile links as identifiers without fetching them, import historical records, approve scorecards, compare players and test a simulated update feed.

**Requires separate provider access** — live data retrieval, historical backfill from an API and scheduled synchronisation. Enable only under a documented agreement and tested interface. Show “Connect CricHeroes” only when configured. Otherwise show “Upload exported records” and explain which files are needed.

## 3. Inspect Behindplay before changing the schema

The previously reviewed repository was [bpfinal, maidan-os-programme](https://github.com/vishnudantu/bpfinal/tree/maidan-os-programme). Your local branch may have advanced. Verify these paths and constraints against the checkout.

| Location | Engineering instruction |
|---|---|
| `prisma/schema.prisma` | Reuse existing Person, Team, Competition, Edition, Fixture, Scorecard, BattingLine, BowlingLine and FieldingLine records. Inspect ImportJob and ImportRow before introducing equivalent tables. |
| `src/app/api/imports/route.ts` | Existing operational permissions relate to ticket requests, inventory and quotas. Keep those permissions separate from cricket imports. |
| `src/lib/scorecards.ts` and `src/app/api/scorecards/route.ts` | Follow existing validation and approval rules. Check the existing CONNECTOR source and the creation path that produces SUBMITTED cards. Keep preview data separate. |
| `src/lib/cricket-stats.ts` | Trace every report and selection query. Only an active, approved match version can contribute to official statistics. |
| `src/lib/tenant-prisma.ts` | Use the tenant-scoped transaction wrapper for requests and background work. Test batch and interactive transactions. |
| `scripts/generate-tenant-models.cjs` | Rebuild the tenant registry when required. Include new table policies and runtime grants in forward migrations. |

Confirm whether the existing Match model belongs to ticket operations. Keep cricket fixtures independent of ticketing unless an intentional relationship already exists. Never rewrite an applied migration.

## 4. Build the administrator experience

Add **Import cricket records** under Competitions. Provide a second link from Settings → Data imports. Both open the same screen. Only authorised staff see these actions.

| Screen | What the user does | Required behaviour |
|---|---|---|
| Choose records | Choose exported CricHeroes records, Excel, CSV or JSON. Download an example. | Show association, accepted file types and limits. Offer a scorecard entry form for paper records. |
| Choose scope | Choose all supplied records or filter by season, competition, district, team or player. | Keep related teams and scorecards together. Explain when a partial selection can only supply a player summary. |
| Check columns | Match headings such as “Batsman Name” to “Player name”. | Show example values. Save mappings per association and file version. Preserve leading zeros. |
| Review | View New, Already here, Changes, Needs attention and Excluded. | Show actual counts for each record type. Clicking a number opens the matching records. |
| Resolve problems | Compare possible matches and correct individual fields. | Offer Link, Create new, Keep separate and Decide later. Explain the effect before changing an existing link. |
| Import | Confirm the exact scope and number of approved changes. | Require a current preview. Block incomplete matches. Offer to import the other valid matches. |
| History | Open a run, review errors, resume, correct or undo. | Show progress, operator, time, affected records, approval state and changes. Download a sanitised issue report. |

Use the application's existing visual system. Prioritise a readable scorecard and clear next action. Avoid unexplained abbreviations, technical identifiers, raw JSON and free-text status codes. Use a searchable player picker, team picker, date picker and ordinary numeric fields. Show field-level errors next to inputs. Preserve work across refresh. Support keyboard navigation, readable contrast and visible focus.

Test 1280 × 720 and 390 × 844. A long dialog must scroll internally, with Save and Cancel reachable. Use a full page for complex scorecard edits. Every business field needs a correction path. Keep source identifiers, signed history and audit evidence protected from direct edits.

## 5. Define and ship the file templates

Create downloadable UTF-8 CSV examples and an equivalent XLSX workbook with named sheets. Support JSON for structured exports. The headers below are Behindplay's **proposed import format**. No provider contract is implied. Generate the templates from the same definitions used to validate uploads.

| Sheet | Core columns |
|---|---|
| Seasons | season_id, season_name, start_date, end_date |
| Competitions | competition_id, season_id, name, age_group, category, format, scheduled_overs, balls_per_over, level |
| Teams | team_id, team_name, district_id, club_id, season_id |
| Players | player_id, display_name, profile_link, playing_role, batting_hand, bowling_style, city |
| Squads | team_id, player_id, competition_id, from_date, to_date |
| Grounds | ground_id, name, city, district_id |
| Matches | match_id, competition_id, match_number, date, ground_id, team_a_id, team_b_id, toss_winner, decision, match_status, official_result, source_revision |
| Appearances | match_id, team_id, player_id, participation, captain, wicketkeeper |
| Innings | match_id, innings_no, batting_team_id, bowling_team_id, runs, wickets, overs_text, wides, no_balls, byes, leg_byes, penalty_runs, declared, super_over |
| Batting | match_id, innings_no, player_id, position, runs, balls_faced, fours, sixes, batting_status, dismissal, bowler_id |
| Bowling | match_id, innings_no, player_id, legal_balls, maidens, runs_conceded, wickets |
| Fielding | match_id, innings_no, player_id, catches, stumpings, run_outs |
| Officials | match_id, official_id, name, duty |
| Career summaries | player_id, scope, as_of, matches, innings, runs, highest, average, strike_rate, thirties, fifties, hundreds, bowling_innings, overs_text, wickets, catches, run_outs, stumpings |

Add optional sections for district and club directories, tours, groups, points tables, awards, dismissal participants, fall of wickets, partnerships, revised targets and delivery events when supplied. Keep original scoring conventions and field definitions. Record time zone, file version, source association and declared counts in a manifest.

**Support three independent levels of detail.**

1. Player directory and career summaries. Import without requiring a match file. Label scope and date. Mark unknown coverage explicitly.
2. Fixtures and match summaries. Show results without inventing playing XIs, dismissals or innings.
3. Match and innings evidence. Submit validated cards for approval. Add delivery-level detail when provided.

Never combine career summaries with match totals. A player's entire CricHeroes career may include games outside ACA. Display it separately from verified ACA performances.

### Upload safety

Check actual content, size, record count, sheet count and decompressed size. Stream large inputs. Reject macros, external links that require retrieval, malformed references and duplicate headers. Never evaluate spreadsheet formulas. Neutralise formula injection in exports. Store files privately under tenant-scoped keys. Keep original authorised evidence for the permitted retention period. Do not log row contents or credentials.

## 6. Match records reliably

- Use a stable connection per association and provider. Key links by tenant, connection, object type and provider ID, including parent scope where the provider only guarantees local uniqueness.
- Prefer an existing confirmed link, then a unique verified association registration ID where permitted. Names, initials, city and teams are clues for the reviewer. Never auto-merge by name alone.
- If an export has no stable identifier, assign a reviewed persistent mapping before recurring updates. A new file row number is an unsafe player key.
- Keep historical district and club memberships. Transfers and merged external profiles require an audited resolution. A match appearance cannot confer registration, eligibility, a login or permissions.
- Check for existing manually entered fixtures using teams, competition, date, ground and match number. Flag double-headers and conflicts.
- Support authorised corrections to mappings. Preview affected matches, statistics and selections. Require approval for changes to signed evidence.

### Storage and repeated uploads

Reuse existing tables where suitable. Persist the connection, batch, staged rows, external links, match versions, approval history and reversal details. Store the uploader, file checksum, parser version, original record reference, normalised content hash, scope, action, reason and timestamps.

The existing Scorecard uniqueness rule includes tenant, source and external ID. Give each imported side and revision its own deterministic external ID within the field length limit. For example, `ch:aca38:M101:T1:v2`. Maintain a separate stable match key. Ensure only one approved version is active per match. Include both sides atomically.

- Same key and same meaningful content → unchanged, even when row order differs.
- Same key and changed content → review changes. Preserve local edits and flag conflicts.
- Superseded revision → do not replace newer evidence.
- Missing from a partial upload → leave the existing record alone.
- Explicit provider withdrawal → review before retiring a record.
- Concurrent jobs → lock the match key, validate the expected version and enforce database uniqueness.

Preview may write private staging rows. It must not change official cricket records. Apply each complete match in one transaction. Persist failure details separately. Resume after the last durable checkpoint. Reversal must preserve later edits and shared people. Restore the earlier approved version where safe and recalculate dependent reports.

## 7. Cricket rules that must pass

- Treat overs as cricket notation. For six-ball overs, 8.2 is 50 legal balls. Wides and no-balls do not advance that count. Preserve balls faced separately.
- Keep batting lines against the batting side and bowling and fielding lines against the opposition. Preserve actual innings order, declarations, follow-ons and separate super overs.
- Validate total runs against batter runs plus applicable extras. Validate bowling figures under the scoring rules. A run-out is not a bowler wicket. Retired hurt, retired out, did not bat and absent are distinct outcomes.
- Preserve official results for rain-reduced matches, draws, ties, abandonments, walkovers and no results. Do not derive a winner from raw runs when a revised target applies.
- Preserve 35-over and other local formats. Check existing RED_BALL, ONE_DAY and T20 mappings. Do not silently squeeze unsupported outcomes into the closest category.
- Distinguish unavailable from zero. Show a dash for undefined averages. Calculate batting average from runs and dismissals, strike rate from runs and balls faced, bowling average from runs conceded and credited wickets, and economy using legal balls and the applicable over length.
- Count distinct matches for appearances. Count innings separately. Recompute ratios from underlying totals. Keep unapproved cards, superseded revisions and practice games out of official figures by default.

### Mandatory synthetic test case

Create an in-progress innings for Team A against Team B. The two batters are 34 off 28 and 25 off 22, both not out. Extras are three wides and one bye. The two bowlers have bowled 26 and 24 legal balls and conceded 33 and 29 runs respectively.

Expected result is **63/0 after 8.2 overs**. The batters contributed 59 runs and the bowlers conceded 62. Preview must accept the arithmetic and keep the match out of completed selection evidence. Change the total to 64 without changing the lines and verify that the mismatch is flagged.

Also supply a complete two-sided match with a correction changing a batter's 34 to 35. Adjust the innings, bowling and result consistently. After approval, the player gains exactly one run and no additional appearance. Undo must restore the prior figures.

## 8. Give selectors a reason to use it

Implement **Players → Compare players** using approved evidence. Support age category, season, district, competition, format, role, date range and stage. Include women's competitions and senior cricket. Allow comparison over common competitions and a defined date range.

A Secretary or Director of Cricket Operations should be able to open an Under-19 squad, choose a selected opener and an omitted eligible opener, compare opportunities and recent innings, inspect opposition and knockout performance, then send a recorded question through the existing review workflow.

| Question | Evidence and guardrail |
|---|---|
| Who performed consistently over three seasons? | Show innings, dismissals, runs and opportunities by season. Display missing competitions. |
| Who received fewer opportunities? | Separate squad inclusion, playing XI appearances and actual innings. |
| Which players progressed through age groups? | Use dated selection records and confirmed identity links. Missing data does not prove a player dropped out. |
| Which districts developed state players? | Use historical affiliation and selection dates. Show the denominator and unresolved affiliations. |
| Who performed against stronger teams or in difficult conditions? | Show opponent and venue splits first. Only classify strength or conditions if a documented, approved measure and sufficient data exist. |

Display the number of matches behind every figure. Link totals to individual innings. Keep eligibility and selection decisions separate from rankings. Preserve the evidence considered at the time of each decision. Hide comparisons that lack the required data and explain what is missing.

## 9. Security, background processing and future sync

Use separate permissions for preview, resolving identities, applying imports, approving scorecards and undoing a batch. Enforce them in the server and worker. A district operator must remain within the assigned district even when the tenant is shared. Never trust association or district scope supplied by the browser.

Enable and force PostgreSQL row-level security on new tenant-owned tables. Apply tenant-scoped foreign keys and explicit least-privilege grants. Test as the restricted application role, previously `btp_app_role`. Cover files, exports, job status, background writes and statistics caches. Keep junior records private. Exclude identity documents, contacts and exact birth dates from ordinary score imports.

Implement a durable job with bounded concurrency, progress, cancellation between transactions and resumable checkpoints. Start with one worker. Use existing queue infrastructure where available. Proposed internal actions under `/api/cricket-imports` are upload, preview, resolve, apply, status, retry, issues and undo. Adapt names to project conventions.

Create an interface for future provider updates with methods for listing available seasons, fetching changes, reading a match and saving a cursor. Test it with a synthetic provider. Keep real credentials server-side. Implement live calls only against supplied documentation. Handle temporary failures with bounded backoff. Pause on access refusal. Require an explicit source deletion record and review before retiring data.

Request from the [provider](https://cricheroes.com/contact-us) all available ACA seasons, official IDs, spreadsheets or JSON, dictionary, counts by competition, allowed uses, junior-data rules, correction and deletion semantics, API limits and sample limited-overs, multi-day and revised matches. Do not contact them automatically.

## 10. Implementation order and proof

| Milestone | Deliverable | Pass condition |
|---|---|---|
| 1. Baseline | Current schema and permission review, synthetic cases and templates | Existing failures separated from new failures. |
| 2. Preview | CSV, XLSX and JSON import, mapping and issue review | The same source in all three formats produces equivalent records. No official record changes. |
| 3. Apply | Tenant-safe matches, identity resolution, sign-off, correction and undo | Repeated and reordered uploads produce no duplicate performance. |
| 4. Selector view | Player comparison with links to approved innings | The corrected score changes the comparison exactly once. |
| 5. Resilience | Simulated update feed, checkpoint restart and concurrency tests | Interrupting and restarting the worker neither skips nor duplicates a match. |
| 6. Release preparation | Production image smoke test, documented staging rehearsal and rollback | Evidence includes actual commands, exit codes, counts and remaining gaps. |

Run focused tests, type checks, lint, the full automated suite, restricted-role PostgreSQL tests, browser workflows and a production build using repository scripts. Check fresh database installation and upgrade from an existing test backup. Confirm the Linux image starts with its own LF entrypoint. Never report a skipped test or empty result as passed.

Include negative tests for identical IDs in different associations, unauthorised districts, same-name players, stale previews, malformed spreadsheets, duplicate rows, incomplete scorecards, concurrent retries and undo after a later manual correction.

For each season, report expected matches, unique received, missing, unexpected and duplicate rows. Assign every unique received match one outcome. Verify that new + changed + unchanged + blocked + excluded + failed equals unique received. If the provider supplied no control totals, display **Coverage unverified**. Successful parsing cannot prove a complete history.

## 11. Finish and hand over

Return the changed files, forward migrations, sample workbook, CSV and JSON examples, browser screenshots, test results, staging instructions and rollback procedure. Give a nontechnical administrator a short walkthrough beginning with the exact navigation path. List any unverified provider requirements separately.

Use three separate status lines in the handover.

- **File import** — state what was implemented and demonstrated with synthetic or approved files.
- **ACA historical coverage** — list actual seasons reconciled, or state that the export is pending.
- **Live synchronisation** — distinguish simulated tests from verified provider access.

Future work includes native live scoring, scorer assignments, mobile score entry and live notifications. Keep that work outside this implementation. Make the current performance records reusable by a future Behindplay scoring system.
