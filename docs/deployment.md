# Deployment

## Environments

| Environment | Purpose | Database | Domain | Access |
|-------------|---------|----------|--------|--------|
| `development` | Local dev, synthetic data | Local PostgreSQL (Docker) | `localhost:3000` | Developer |
| `staging` | Integration testing, feature validation | Staging PostgreSQL | `staging.cr-sports.com` | Team |
| `production` | Live customer traffic | Production PostgreSQL (multi-tenant) | `app.cr-sports.com` | Customers |

## Prerequisites

- Node.js 20+ (LTS)
- PostgreSQL 15+
- Docker (for local DB)
- GitHub CLI (`gh`) for CI/CD
- Vercel CLI (optional, for preview deployments)

## Local Development

```bash
# 1. Start PostgreSQL
docker compose up -d postgres

# 2. Install dependencies
npm ci

# 3. Run migrations
npx prisma migrate dev

# 4. Seed synthetic data
npm run db:seed

# 5. Start dev server
npm run dev
```

## Environment Variables

| Variable | Development | Staging | Production | Required |
|----------|-------------|---------|------------|----------|
| `DATABASE_URL` | `postgresql://...` | `postgresql://...` | `postgresql://...` | ✓ |
| `NEXTAUTH_SECRET` | Random 32-char | Random 32-char | Random 32-char | ✓ |
| `NEXTAUTH_URL` | `http://localhost:3000` | `https://staging.cr-sports.com` | `https://app.cr-sports.com` | ✓ |
| `JWT_SECRET` | Random 64-char | Random 64-char | Random 64-char | ✓ |
| `SMTP_HOST` | `localhost:1025` (MailHog) | `smtp.sendgrid.net` | `smtp.sendgrid.net` | ✓ |
| `SMTP_USER` | — | SendGrid API key | SendGrid API key | ✓ |
| `SMTP_PASS` | — | SendGrid API key | SendGrid API key | ✓ |
| `SMTP_FROM` | — | `noreply@cr-sports.com` | `noreply@cr-sports.com` | ✓ |
| `SMTP_PORT` | `1025` | `587` | `587` | Optional |
| `SMTP_SECURE` | `false` | `false` | `false` | Optional |
| `REDIS_URL` | — | `redis://...` | `redis://...` | Optional |
| `SENTRY_DSN` | — | Sentry DSN | Sentry DSN | Optional |
| `FEATURE_FLAGS` | `all` | `ticketops,cms,accessops` | Per-tenant config | Optional |

## CI/CD Pipeline (GitHub Actions)

**Status:** ✅ Configured in `.github/workflows/ci.yml`

The CI pipeline runs automatically on every push and pull request:

1. **Lint** - ESLint checks for code quality
2. **Type Check** - TypeScript compilation validation (`tsc --noEmit`)
3. **Test** - Full test suite with PostgreSQL and Redis services
4. **Build** - Production build verification

See `.github/workflows/ci.yml` for the complete workflow configuration.

## Deployment Commands

```bash
# Staging (auto-deploy on merge to main)
git push origin main

# Production (manual tag)
git tag -a v1.0.0 -m "Release v1.0.0"
git push origin v1.0.0

# Rollback
git push origin v0.9.9:main --force  # staging
git tag -d v1.0.0 && git push origin :refs/tags/v1.0.0  # production
```

## Database Migrations

```bash
# Create migration
npx prisma migrate dev --name <description>

# Apply to staging
npx prisma migrate deploy

# Apply to production (via CI)
# Runs automatically on deployment
```

## Health Checks

| Endpoint | Expected Response | SLA |
|----------|-------------------|-----|
| `GET /api/health` | `{ "status": "ok" }` | < 200ms |

## Monitoring & Alerting

- **Uptime:** Pingdom / UptimeRobot on `/api/health`
- **Errors:** Sentry (all environments)
- **Performance:** Vercel Analytics + OpenTelemetry
- **Logs:** Structured JSON to stdout (collected by Loki/Datadog)
- **Alerts:** PagerDuty for `error_rate > 5%`, `db_down`, `deployment_failed`

## Backup & Recovery

| Asset | Frequency | Retention | Recovery |
|-------|-----------|-----------|----------|
| PostgreSQL | Daily (point-in-time) | 30 days | PITR to any second |
| Application code | Git history | Indefinite | `git checkout <tag>` |
| Environment config | GitOps (sealed secrets) | Indefinite | Re-apply from repo |

## Security

- All secrets stored in GitHub Environments (not repo)
- Production DB: private subnet, no public IP
- TLS 1.3 enforced everywhere
- CSP headers via `next.config.mjs`
- Rate limiting via middleware (per-tenant, per-IP)

---

## Production Readiness Status

**Last Updated:** 2026-12-03

| Category | Status | Action Required |
|----------|--------|-----------------|
| Core Application | ✅ Complete | None - 10/10 modules verified |
| Test Suite | ✅ Passing | None - 299 tests passing |
| CI/CD Pipeline | ✅ Configured | None - `.github/workflows/ci.yml` active |
| Environment Template | ✅ Created | Copy `.env.example` to `.env` and configure |
| Email Integration | ⚠️ Pending | Configure SMTP provider (SendGrid/AWS SES) |
| Production Database | ⚠️ Pending | Set up PostgreSQL with backups |
| Redis Cache | ⚠️ Optional | Configure for production rate limiting |
| Error Tracking | ⚠️ Pending | Set up Sentry or similar |
| HTTPS/SSL | ⚠️ Pending | Configure on hosting platform |
| Hosting Platform | ⚠️ Pending | Deploy to Vercel/AWS/Railway |

**Ready for staging deployment:** ✅ Yes (configure environment variables first)  
**Ready for production:** ⚠️ No (email integration and monitoring required)