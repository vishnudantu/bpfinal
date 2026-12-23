# Behind The Play Server Architecture

## Overview

Behind The Play is deployed as a **multi-tenant, containerized SaaS application** on a Contabo VPS (`vmi3864415`) using Docker Compose and Caddy. This architecture ensures isolation, scalability, security, and zero-downtime deployments.

### Key Principles

- ✅ **No global installations**: All dependencies (Node.js, PostgreSQL, Redis) run in containers
- ✅ **Isolation by design**: Staging and production use separate Docker networks, volumes, and credentials
- ✅ **Caddy as central reverse proxy**: Handles HTTPS, TLS termination, security headers, and routing
- ✅ **Standalone Next.js output**: No Node.js runtime required on host — only Docker
- ✅ **Least-privilege database access**: Dedicated users with minimal permissions per environment
- ✅ **Tenant data isolation**: Enforced at three layers — application middleware, Prisma queries, and PostgreSQL RLS policies

## Infrastructure Diagram

```
┌───────────────────────────────────────────────────────────────────────┐
│                            Public Internet                            │
└───────────────────────────────────────────────────────────────────────┘
                                      │
                                      ▼
                   ┌───────────────────────────────────────────────┐
                   │                Caddy v2.11.9                 │
                   │  • Automatic HTTPS (Let's Encrypt)          │
                   │  • Reverse proxy for staging/production      │
                   │  • Security headers & health checks         │
                   └───────────────────────────────────────────────┘
                                      │
                     ┌───────────────┼───────────────────────────────┐
                     │               │                               │
           ┌─────────▼────────┐  ┌────▼────────────────────────┐  ┌────▼────────────────────────┐
           │   staging network  │  │    production network       │  │     other applications        │
           │                    │  │                           │  │                               │
           │  ┌─────────────┐   │  │  ┌────────────────┐     │  │  ┌────────────────────────┐   │
           │  │  postgres   │   │  │  │   postgres     │     │  │  │ Other app containers │   │
           │  │  (staging)   │   │  │  │ (production)   │     │  │  │                        │   │
           │  └─────────────┘   │  │  └────────────────┘     │  │  └────────────────────────┘   │
           │                    │  │                           │  │                               │
           │  ┌─────────────┐   │  │  ┌────────────────┐     │  │                               │
           │  │    redis    │   │  │  │      redis     │     │  │                               │
           │  │  (staging) │   │  │  │  (production) │     │  │                               │
           │  └─────────────┘   │  │  └────────────────┘     │  │                               │
           │                    │  │                           │  │                               │
           │  ┌─────────────┐   │  │  ┌────────────────┐     │  │                               │
           │  │     app     │   │  │  │       app      │     │  │                               │
           │  │ (staging)   │   │  │  │ (production)  │     │  │                               │
           │  └─────────────┘   │  │  └────────────────┘     │  │                               │
           └────────────────────┘  └──────────────────────────┘  └───────────────────────────────┘
```

## Component Details

| Component | Version | Role | Notes |
|-----------|---------|------|-------|
| **Docker Engine** | 29.10.2 | Container runtime | Uses overlay2 storage driver |
| **Docker Compose** | v5.8.1 | Orchestration | Uses project-name isolation (`btp-staging`, `btp-production`) |
| **Caddy** | v2.11.9 | Reverse proxy & HTTPS | Auto-renews certificates; no manual cert management |
| **PostgreSQL** | 16.13-alpine3.23 | Database | RLS policies enforce tenant isolation |
| **Redis** | 7.4.8-alpine3.23 | Cache & rate limiting | Password-protected, append-only persistence |
| **Next.js App** | 15.5.29 | Application | Standalone mode, JWT auth, multi-tenant middleware |

## Network & Security

- **Private Docker networks**: `btp-staging` and `btp-production` are isolated bridge networks
- **No exposed ports**: Only Caddy listens on 80/443 — all app ports are internal (`127.0.0.1:3101`, `127.0.0.1:3102`)
- **UFW firewall**: Blocks all inbound traffic except SSH (22), HTTP (80), and HTTPS (443)
- **Fail2ban**: Protects SSH and web interfaces from brute-force attacks
- **Resource limits**: CPU/memory caps prevent one service from starving others

## Multi-Tenancy Enforcement

| Layer | Mechanism | Verification |
|--------|------------|--------------|
| **Application** | Prisma middleware injects `WHERE tenantId = ?` on all queries | Verified in `src/lib/prisma.ts` |
| **Database** | PostgreSQL Row-Level Security (RLS) policies | `pg_policy` tables confirmed in schema |
| **Auth** | JWT tokens include `tenantId`; validated before every API call | Verified in `src/lib/auth.ts` and `src/app/api/auth/login/handler.ts` |
| **Storage** | Tenant-scoped object keys in MinIO (if enabled) | Configurable via `TENANT_ID` prefix in upload paths |

---
*Document version: 1.0.0 | Last updated: 2026-12-22*