# ACA TicketOps — Production Operational Runbook

This comprehensive operational runbook covers deployment, database migrations, secret management, TLS termination, external integrations (SMTP, SMS, Webhooks, Redis), and enterprise backup/disaster recovery procedures for the **ACA TicketOps** platform.

---

## 1. Migration Runbook

The application uses **Prisma ORM** with versioned SQL migrations stored in `prisma/migrations/`. 

### Important Architectural Rules
- **Never use `prisma db push` in production.** `db push` bypasses migration history and can cause data loss or schema drift.
- **Production deploys use `prisma migrate deploy`.** The Docker Compose `migrate` service automatically executes `prisma migrate deploy` after verifying PostgreSQL is healthy and refusing any create-only migration execution without prior review.

### Scenario A: Deploying to a Fresh Database
1. Ensure `DATABASE_URL` points to the target empty PostgreSQL 16 database.
2. Run the migration container or command:
   ```bash
   npx prisma migrate deploy
   ```
3. Seed initial master data and administrator account:
   ```bash
   npm run db:seed
   ```

### Scenario B: Upgrading an Existing Populated Database
If deploying against an existing pre-populated database where the schema was previously established or bootstrapped:
1. Verify that the database schema matches the expected migration state.
2. Baseline the initial migration so Prisma records it as already applied without re-running create statements:
   ```bash
   npx prisma migrate resolve --applied 20261124062341_init
   ```
3. Run pending incremental migrations:
   ```bash
   npx prisma migrate deploy
   ```

### Rollback Strategy
- Database migrations that introduce irreversible breaking column drops should be avoided or split into multi-phase additive changes (expand-and-contract pattern).
- If a migration fails or corrupts state:
  1. Stop application containers.
  2. Restore the database from the most recent pre-migration backup using `pg_restore`.
  3. Revert application code to the prior stable release tag.

---

## 2. Secrets & TLS Configuration

All runtime secrets must be supplied via environment variables (`.env` or orchestrator secret stores like Kubernetes Secrets / AWS Secrets Manager). **No fallback secrets are built into production code.**

### Mandatory Production Secrets
| Variable | Description | Minimum Requirement |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string with credentials | Encrypted at rest (TLS) |
| `JWT_SECRET` | Secret used to sign session cookies | At least 32 random characters (Hex/Base64) |
| `POSTGRES_PASSWORD` | Strong password for PostgreSQL database user | At least 16 complex characters |
| `ADMIN_INITIAL_PASSWORD` | Initial password for `office@andhracricket.com` | Changed immediately upon first login |

### TLS Termination & HTTPS
- The Next.js application container listens on port `3000` over plain HTTP internally.
- **TLS Termination** must be handled at the infrastructure edge by an Application Load Balancer (ALB), Nginx reverse proxy, Cloudflare, or Kubernetes Ingress Controller equipped with a valid SSL/TLS certificate (e.g., Let's Encrypt ACM).
- Ensure `X-Forwarded-Proto: https` headers are correctly forwarded so cookies are marked `Secure`.

---

## 3. External Integrations

### Email (SMTP)
The built-in zero-dependency SMTP client (`src/lib/smtp.ts`) supports STARTTLS and AUTH LOGIN.
- **Environment Variables**:
  - `SMTP_HOST` (e.g., `smtp.sendgrid.net` or AWS SES endpoint)
  - `SMTP_PORT` (`587` for STARTTLS, `465` for implicit TLS)
  - `SMTP_SECURE` (`true` or `false`)
  - `SMTP_USER` (API user / username)
  - `SMTP_PASSWORD` (API password / secret key)
  - `SMTP_FROM` (`noreply@andhracricket.com`)
- If SMTP variables are unconfigured, the notification service logs messages locally in mock mode for development.

### SMS / WhatsApp / Webhooks
- Outbound webhooks support **HMAC-SHA256 signature verification** via the `X-CR-Signature` header when a webhook secret is provided.
- Configure SMS gateway URLs and API tokens via environment variables when connecting external telecom providers.

### Shared Rate Limiting (Redis)
- For multi-replica production deployments, configure `REDIS_URL` (e.g., `redis://:password@redis-cluster:6379`).
- The Redis rate limiter uses atomic Lua scripts for distributed sliding-window rate limiting on login, MFA, and password change endpoints.
- Falls back to process-local memory if Redis is unreachable.

---

## 4. Operations, Monitoring & Backups

### Health Checks
- **Endpoint**: `GET /api/health`
- **Expected Response**: `{ "status": "ok" }` (HTTP 200)
- **SLA**: Response time < 200ms. Used by load balancer health probes and uptime monitors (Pingdom / UptimeRobot).

### Structured Logging & APM
- The application uses **Pino** (`src/lib/observability.ts`) to output structured JSON logs to `stdout`.
- In production, log streams are ingested into centralized collectors (Datadog, AWS CloudWatch, or Grafana Loki).
- Security events (failed logins, privilege escalations, rate limit breaches) emit explicit structured security alert logs.

### Automated Backups & Disaster Recovery
The codebase includes an enterprise backup utility (`src/lib/backup.ts`) leveraging `pg_dump` and `pg_restore`:
- **Create Backup**:
  ```bash
  npx ts-node -e "import { databaseBackupService } from './src/lib/backup'; databaseBackupService.createBackup();"
  ```
- **Restore Backup**:
  ```bash
  npx ts-node -e "import { databaseBackupService } from './src/lib/backup'; databaseBackupService.restoreBackup('./backups/backup-file.sql');"
  ```
- **Recommendation**: Schedule daily automated snapshots via Cron pointing to secure S3/MinIO bucket storage with a 30-day retention policy.
