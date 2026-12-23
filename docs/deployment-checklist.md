# CR Sports SaaS Deployment Checklist

## Pre-Deployment Verification

- [ ] Tenant model and all `tenantId` fields added to Prisma schema
- [ ] Database migration generated and applied successfully
- [ ] Auth system updated to resolve tenant from subdomain and include `tenantId` in JWT claims
- [ ] All API endpoints scoped to tenant context (`WHERE tenantId = ?`)
- [ ] Row-Level Security (RLS) policies verified in PostgreSQL
- [ ] Tenant onboarding wizard fully implemented and tested
- [ ] Redis rate limiter hardened to fail closed in production
- [ ] SMTP integration wired and test email endpoint working
- [ ] MFA enrollment and verification flows complete and tested
- [ ] Load testing baselines established (p95 < 200ms, error rate 0%)

## Production Environment Setup

- [ ] PostgreSQL database with RLS enabled
- [ ] Redis instance configured for rate limiting and caching
- [ ] SMTP provider (SendGrid/SES) credentials configured
- [ ] TLS certificates installed for all domains
- [ ] CI/CD pipeline configured with deploy stage
- [ ] Monitoring and logging infrastructure deployed (Pino → Datadog/Loki)
- [ ] Automated backup schedule configured (daily encrypted snapshots)

## Tenant Onboarding Procedure

1. **Tenant Creation**
   - Create new tenant record in database
   - Generate unique subdomain (e.g., `andhra.aca-ticketops.com`)
   - Assign tenant ID and branding configuration

2. **Initial Configuration**
   - Redirect tenant to `/tenants/onboard`
   - Guide through institution setup (name, logo, colors)
   - Configure stadium layout using interactive seating map
   - Define inventory pools and ticket categories
   - Set up approval workflows and role assignments

3. **Verification & Go-Live**
   - Confirm all configurations saved correctly
   - Test end-to-end ticket request flow
   - Verify tenant data isolation (no cross-tenant access)
   - Sign off and enable production traffic

## Post-Deployment Validation

- [ ] Verify tenant-specific branding renders correctly
- [ ] Test multiple tenants simultaneously (data isolation)
- [ ] Validate subdomain-based routing works for all routes
- [ ] Confirm all API endpoints return 403 for unauthorized tenant access
- [ ] Verify audit logs capture tenant context for all actions
- [ ] Test backup and restore procedure for tenant data
- [ ] Validate automated backups are running and encrypted
- [ ] Run security scan for IDOR vulnerabilities across all endpoints