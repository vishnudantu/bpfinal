# Behind The Play Deployment Guide

## Overview

This document describes the secure, reproducible deployment process for Behind The Play on Contabo VPS `vmi3864415` (157.173.99.159).

### Architecture Summary

- **Docker Compose**: Isolated staging and production deployments
- **Caddy**: Central reverse proxy with automatic HTTPS
- **Multi-Application VPS**: No global package installation — all dependencies containerized
- **Port Allocation**:
  - Staging: `127.0.0.1:3102` → app container port `3000`
  - Production: `127.0.0.1:3101` → app container port `3000`

## Prerequisites

### Local Machine (Windows)
- Docker Desktop
- OpenSSH client (built into Windows 10/11)
- PowerShell 5.1 or newer
- Git

### Remote VPS (`vmi3864415`)
- Ubuntu 24.04.5 LTS
- Docker Engine 29.10.2
- Docker Compose v5.8.1
- Caddy v2.11.9
- UFW firewall (ports 22, 80, 443 open)

## Deployment Steps

### 1. Prepare Local Environment

```powershell
# Navigate to repository root
cd C:\cr

# Build Docker image for staging
docker build --target runner -t behind-the-play-staging .
```

### 2. Transfer Infrastructure Files

```powershell
# Copy infrastructure files to VPS
scp -r .\infrastructure\contabo\* vishnu@157.173.99.159:/srv/behindtheplay/staging/
```

### 3. Run Preflight Check on VPS

```bash
# On VPS
chmod +x /srv/behindtheplay/server-preflight.sh
/srv/behindtheplay/server-preflight.sh
```

### 4. Deploy Staging

```bash
# On VPS
cd /srv/behindtheplay

docker compose -f compose.staging.yml --project-name btp-staging up -d --remove-orphans

# Verify health check
curl https://staging.behindtheplay.com/api/health | jq .
```

### 5. Configure Caddy

```bash
# Copy staging Caddy config
sudo cp staging.caddy /etc/caddy/sites-enabled/staging.behindtheplay.com.caddy

# Validate and reload
sudo caddy validate --config /etc/caddy/Caddyfile
sudo caddy reload
```

## Post-Deployment Verification

| Check | Command |
|-------|---------|
| Application health | `curl https://staging.behindtheplay.com/api/health` |
| Database connectivity | `docker compose -f compose.staging.yml --project-name btp-staging exec postgres psql -U btp_staging -c '\q'` |
| Redis connectivity | `docker compose -f compose.staging.yml --project-name btp-staging exec redis redis-cli -a change-me-to-a-strong-password ping` |
| SSL certificate | `curl -I https://staging.behindtheplay.com` |

## Rollback Procedure

If deployment fails:

```bash
# Stop current services
docker compose -f compose.staging.yml --project-name btp-staging down

# Restore previous release from backup
# (See DISASTER_RECOVERY.md for full procedure)
```

## Security Compliance

- ✅ All containers run as non-root user
- ✅ No Docker socket mounted
- ✅ Private Docker networks only
- ✅ Secure runtime secrets via environment variables
- ✅ Tenant isolation verified in application and database layer
- ✅ HTTPS enforced by Caddy
- ✅ Security headers applied globally

---
*Document version: 1.0.0 | Last updated: 2026-12-22*