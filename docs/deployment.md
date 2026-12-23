# ACA TicketOps — Deployment & Production Guide

## Environments

| Environment | Purpose | Database | Domain | Access |
|---|---|---|---|---|
| `development` | Local dev, synthetic data | Local PostgreSQL (Docker) | `localhost:3000` | Developers |
| `staging` | Integration testing, feature validation | Staging PostgreSQL | `staging.andhracricket.com` | Internal QA / Team |
| `production` | Live ticket operations | Production PostgreSQL | `operations.andhracricket.com` | Authorized Staff |

---

## Prerequisites

- Node.js 20+ (LTS)
- PostgreSQL 16+
- Docker & Docker Compose (for containerized deployment)
- Git

---

## Quick Start (Local Development)

```bash
# 1. Start isolated PostgreSQL database via Docker Compose
docker compose up -d postgres

# 2. Run database setup script (creates database, applies schema, seeds test data)
node scripts/demo-db.cjs

# 3. Build and start application
npm run build
node scripts/start-demo.cjs
```

Open `http://localhost:3000` and sign in with the administrator account generated in `.env.demo` (`office@andhracricket.com`).

---

## Environment Variables Reference

Copy `.env.example` to `.env` and configure the following variables:

| Variable | Description | Required / Default |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string (`postgresql://user:pass@host:5432/db`) | Required |
| `JWT_SECRET` | Secret key for signing session tokens | Required (32+ chars) |
| `POSTGRES_PASSWORD` | PostgreSQL superuser password | Required in Docker |
| `REDIS_URL` | Redis connection URL for distributed rate limiting | Optional (falls back to local memory) |
| `SMTP_HOST` | Outbound SMTP server hostname | Optional (falls back to mock logging) |
| `SMTP_PORT` | Outbound SMTP server port | `587` |
| `SMTP_SECURE` | Enable TLS (`true`/`false`) | `false` |
| `SMTP_USER` | SMTP authentication username | Optional |
| `SMTP_PASSWORD` | SMTP authentication password | Optional |
| `SMTP_FROM` | Sender email address (`noreply@...`) | Required if using SMTP |
| `NODE_ENV` | Environment mode (`production` or `development`) | `production` |

---

## Docker Deployment & Orchestration

The platform provides a production-ready multi-stage `Dockerfile` and `docker-compose.yml`.

### Build & Run
```bash
# Validate compose configuration
./deploy.sh check

# Build container images
./deploy.sh build

# Start services in production mode
docker compose --profile migration up -d
```

### Database Migrations in Production
Production deployments use `prisma migrate deploy` (executed safely by the Compose `migrate` service). **`prisma db push` is strictly prohibited in production.**

For upgrading existing databases, see the detailed [Operations Runbook](operations-runbook.md#1-migration-runbook).

---

## Health Checks & Monitoring

- **Endpoint**: `GET /api/health`
- **Response**: `{ "status": "ok" }` (HTTP 200)
- **SLA**: < 200ms response time.
- **Logging**: Pino structured JSON logs output to `stdout` for container log shippers (Datadog, AWS CloudWatch, Loki).

---

## Backup & Disaster Recovery

- **Automated Backups**: Use the built-in backup utility (`src/lib/backup.ts`) via `pg_dump` and `pg_restore`.
- **Retention**: Daily snapshots retained for at least 30 days in encrypted cloud storage (S3 / MinIO).

---

## Production Readiness Status

See `PRODUCTION_READINESS.md` and `ISSUES.md` for the complete implementation checklist and verification status.
