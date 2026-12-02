# Production readiness — current state

This document reflects the verified state of the codebase. Historical completion claims have been
removed; see `README.md` for setup and architecture, and `ISSUES.md` for the detailed checklist.

## Verified

- Prisma schema validates and the client generates.
- `npm run type-check`, `npm run lint`, `npm run build`, and `npm test` (299 tests) pass.
- Browser verification: login → dashboard → requests/matches/inventory/quotas/approvals/
  distribution → logout, with no browser errors.
- Database-backed, revocable sessions; fresh permissions per request; no fallback JWT secret.
- Transactional approval, allocation confirmation, and issuance with concurrency guards.
- Match create/edit/delete (delete blocked when operational records exist).
- Venue capacity editing and inventory quantity adjustment with audit events.
- Live admin users/roles/settings, audit log, and reports with CSV/Excel/print output.
- MFA (TOTP): enrollment, verification, recovery codes, enable/disable, login-time challenge,
  and rate-limited MFA attempts (Redis-backed with local fallback).
- Rate limiting: shared Redis-backed limiter when `REDIS_URL` is configured, process-local
  fallback otherwise; applied to login, MFA, and password changes.
- Notifications: SMTP client (STARTTLS/AUTH LOGIN), notification service with email/SMS/webhook
  channels and mock fallback when providers are unconfigured.
- Observability: pino structured JSON logging with request metrics and security-event logging.
- Backups: `pg_dump`/`pg_restore` backup and restore utility.
- Health endpoint: `GET /api/health` returns `{ status: 'ok' }`.

## Remaining before a public launch

1. **Migration review and baselining** — the committed initial migration
   (`prisma/migrations/20261124062341_init`) is **create-only** (new databases only). It has been
   verified against a fresh database but has not had a human SQL review. For an existing populated
   database, either baseline the migration after confirming the schema matches
   (`prisma migrate resolve --applied 20261124062341_init`) or write a transition migration.
   Production deploys with `prisma migrate deploy` — never `db push`.
2. **Secrets and TLS** — provide production `DATABASE_URL`, `JWT_SECRET`, `POSTGRES_PASSWORD`,
   `ADMIN_INITIAL_PASSWORD`, and HTTPS termination. No fallback secrets are permitted.
3. **Integrations** — SMTP, SMS, WhatsApp, MinIO/S3 are not connected to live providers; Compose
   services are opt-in profiles only and the UI states these are unavailable. SMTP client code is
   present and ready for configuration.
4. **Operations** — backups, monitoring, and log aggregation are not wired to a scheduler or
   external collector; the code exists but is not automated.
5. **Security review** — no formal OWASP audit or load test has been performed.

## Dependency audit

- `next` 15.5.29, `zod` 4.6.7, `exceljs` 4.4.0 (replacing vulnerable `xlsx`).
- `postcss` pinned to 8.5.23 via an override for the Next.js runtime.
- Remaining: `uuid@8.3.2` transitive through ExcelJS (moderate, `Missing buffer bounds check`).
  The importer does not pass attacker-controlled buffers to UUID; track for a future upgrade.

## Time to launch

Once the migration SQL has been human-reviewed and secrets and TLS are in place, the core
application can be deployed to a single container host. Provider integrations and observability
automation are separate workstreams.
