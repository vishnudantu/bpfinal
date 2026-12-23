# Behind The Play Disaster Recovery Plan

## Overview

This plan ensures rapid recovery from infrastructure failure, data loss, or security incidents. It follows the **RTO/RPO targets**:

- **Recovery Point Objective (RPO)**: 24 hours (daily backups)
- **Recovery Time Objective (RTO)**: 
  - Staging: ≤ 15 minutes
  - Production: ≤ 60 minutes

## Recovery Scenarios & Procedures

### 🔴 Scenario 1: Application Container Crash

**Symptoms**: `docker ps` shows app container as `Exited`, health check fails

**Procedure**:
1. `docker compose -f compose.staging.yml --project-name btp-staging up -d app`
2. `curl https://staging.behindtheplay.com/api/health`
3. If still failing, check logs: `docker compose -f compose.staging.yml --project-name btp-staging logs app`

### 🟡 Scenario 2: PostgreSQL Data Corruption

**Symptoms**: `psql` errors, application throws `DatabaseError`, audit logs show inconsistent writes

**Procedure**:
1. Stop services: `docker compose -f compose.staging.yml --project-name btp-staging down`
2. Restore latest backup: `./restore.sh staging /srv/behindtheplay/backups/staging/btp_staging-$(date -d 'yesterday' +%Y%m%d)*.sql.gz`
3. Verify restore: `curl https://staging.behindtheplay.com/api/health`

### 🔴 Scenario 3: Complete VPS Failure

**Symptoms**: Server unreachable, no SSH access, hardware failure

**Procedure**:
1. Provision new Ubuntu 24.04 VPS with identical specs
2. Install Docker, Docker Compose, Caddy, and git
3. Clone this repo: `git clone https://github.com/vishnudantu/cr-sp.git /srv/behindtheplay`
4. Transfer encrypted backups from off-server storage
5. Run `./restore.sh staging <backup-file>` and `./restore.sh production <backup-file>`
6. Configure Caddy and reload
7. Deploy: `docker compose -f compose.staging.yml --project-name btp-staging up -d`

### ⚫ Scenario 4: Security Breach (e.g., credential leak)

**Symptoms**: Unauthorized logins, suspicious audit events, unexpected tenant data access

**Procedure**:
1. **Immediate containment**:
   - Rotate all secrets: `JWT_SECRET`, `DATABASE_URL`, `REDIS_PASSWORD`, `SMTP_PASSWORD`
   - Revoke all active sessions: `prisma.sessionToken.deleteMany({ where: { expiresAt: { lt: new Date() } } })`
2. **Forensic analysis**:
   - Export audit logs: `docker compose -f compose.staging.yml --project-name btp-staging exec postgres pg_dump -U btp_staging audit_event > forensic-audit.sql`
   - Review failed login attempts: `grep '401' /var/log/nginx/access.log | tail -100`
3. **Recovery**:
   - Restore from last clean backup
   - Deploy updated image with patched auth logic
   - Notify affected tenants and update compliance documentation

## Backup & Retention Policy

| Backup Type | Frequency | Retention | Storage Location |
|-------------|-----------|-----------|------------------|
| PostgreSQL dump | Daily | 30 days | `/srv/behindtheplay/backups/{staging|production}/` |
| Encrypted backups | Daily | 90 days | Off-server S3 bucket (AES-256 encrypted) |
| Docker image snapshots | Weekly | 12 weeks | Local `/srv/behindtheplay/releases/` |
| Audit logs | Real-time | 180 days | PostgreSQL `audit_event` table + external logging |

## Verification & Testing

- **Quarterly DR drills**: Full restore test on isolated environment
- **Automated backup verification**: Script validates checksums and restores to test DB daily
- **Tenant isolation test**: Randomly query tenant A's data from tenant B's session — must fail

## Contacts & Escalation

| Role | Contact | SLA |
|------|---------|-----|
| Infrastructure Owner | vishnu@behindtheplay.com | 24/7, <15 min response |
| Security Incident Response | security@behindtheplay.com | 24/7, <5 min response |
| Compliance Officer | compliance@behindtheplay.com | Business hours |

---
*Document version: 1.0.0 | Last updated: 2026-12-22*