# CR Sports Tenant Onboarding Runbook

## Overview

This runbook documents the complete tenant onboarding process for CR Sports SaaS. It covers the technical implementation, user-facing workflow, and operational procedures for successfully onboarding new tenants.

## Technical Implementation

### Architecture

- **Subdomain Routing**: Tenants access the application via unique subdomains (`andhra.aca-ticketops.com`)
- **Tenant Resolution**: Application extracts subdomain and resolves to `Tenant` record in database
- **JWT Claims**: `tenantId` included in all JWT tokens for session context
- **Data Isolation**: All database queries scoped to `tenantId` with RLS enforcement

### Components

- **Onboarding Wizard**: Multi-step React component at `/tenants/onboard`
- **API Endpoints**: `/api/tenants/onboard` for saving configuration
- **Middleware**: Redirects tenants to onboarding if branding is incomplete
- **Database Schema**: `Tenant` model with `branding`, `inventoryPools`, `approvalWorkflows`

## User-Facing Workflow

### Step 1: Institution Setup

1. **Welcome Screen**: "Welcome to Your Institution"
2. **Institution Name**: Enter organization name (e.g., "Andhra Cricket Association")
3. **Branding Configuration**:
   - Logo URL upload
   - Primary and secondary color selection
   - Brand name and tagline
4. **Validation**: Real-time validation of required fields

### Step 2: Stadium Layout Builder

1. **Interactive Seating Map**: SVG-based visual editor
2. **Section Management**:
   - Drag and drop sections to position them
   - Add new sections with custom names and capacities
   - Edit section properties (name, capacity, dimensions)
3. **Layout Export**: Save layout as JSON configuration

### Step 3: Inventory & Ticket Configuration

1. **Ticket Categories**: Define categories with names, display names, and pricing tiers
2. **Inventory Pools**: Configure seating sections with:
   - Stand/block/gate names
   - Row and seat ranges
   - Ticket formats (PHYSICAL/DIGITAL/QR_CODE)
   - Pricing tiers and quantities
3. **Approval Workflows**: Set up multi-step approval processes with:
   - Approver types (ROLE/USER/DEPARTMENT)
   - Timeout deadlines
   - Escalation rules
   - Partial vs. full approval requirements

### Step 4: Review & Confirmation

1. **Configuration Summary**: Visual summary of all settings
2. **Validation Checks**: System verifies all required configurations
3. **Final Confirmation**: "Complete Setup" button saves configuration
4. **Dashboard Redirect**: Automatic redirect to tenant dashboard

## Operational Procedures

### Pre-Onboarding Checklist

- [ ] Verify tenant domain registration and DNS configuration
- [ ] Confirm tenant has valid payment method on file
- [ ] Validate tenant contact information and admin credentials
- [ ] Ensure infrastructure resources are available (database, Redis, SMTP)

### Onboarding Execution

1. **Tenant Creation**: Create `Tenant` record with initial configuration
2. **Admin Account Setup**: Create first admin user with `tenantRole: 'ADMIN'`
3. **System Notification**: Send welcome email with onboarding link
4. **Support Assignment**: Assign customer success representative

### Post-Onboarding Verification

1. **Data Validation**: Verify tenant data isolation in database
2. **Feature Testing**: Test ticket request, approval, and issuance flows
3. **Performance Monitoring**: Verify response times meet SLA (p95 < 200ms)
4. **Security Audit**: Validate no cross-tenant data leaks exist

## Troubleshooting Guide

### Common Issues

| Issue | Symptoms | Resolution |
|-------|----------|------------|
| **Tenant not redirected to onboarding** | User sees dashboard instead of setup wizard | Check middleware configuration and `tenantBranding` in session payload |
| **Seating map not loading** | Blank white screen or error message | Verify SVG dependencies and browser compatibility |
| **Inventory pool save fails** | Error toast appears, configuration not saved | Check API endpoint permissions and database constraints |
| **Approval workflow not appearing** | Missing in UI or not applied to requests | Verify approval workflow association with tenant and match records |

### Support Resources

- **Documentation**: `docs/tenant-onboarding-runbook.md`
- **API Reference**: `/api/tenants/onboard` documentation
- **Monitoring Dashboard**: `https://monitoring.aca-ticketops.com/tenants`
- **Customer Success**: `success@aca-ticketops.com`

## Version History

| Version | Date | Changes |
|---------|------|---------|
| 1.0 | 2026-12-22 | Initial release - complete onboarding wizard implementation |
| 1.1 | 2026-12-22 | Added troubleshooting guide and support resources |