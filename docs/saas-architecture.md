# CR Sports SaaS Architecture

## Tenant Isolation Model

### Row-Level Security (RLS) with Shared Database

- **Tenant ID Scoping**: Every domain model includes a `tenantId` field (String) with index for performance
- **Database-Level Enforcement**: PostgreSQL RLS policies ensure every query is scoped to the tenant context
- **Application-Level Enforcement**: Prisma middleware auto-injects `WHERE tenantId = ?` on all queries
- **Shared Infrastructure**: Single PostgreSQL database with RLS provides optimal cost/performance balance

### Data Model

```prisma
model Tenant {
  id        String   @id @default(cuid())
  name      String   @unique
  slug      String   @unique
  domain    String   @unique
  branding  Json
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt()
}

// All domain models include tenantId
model Venue {
  id          String   @id @default(cuid())
  // ... other fields
  tenantId    String?
  @@index([tenantId])
}
```

## Authentication Flow

### Subdomain-Based Tenant Resolution

1. **Request Received**: User accesses `andhra.aca-ticketops.com`
2. **Subdomain Extraction**: Extract `andhra` from host header
3. **Tenant Lookup**: Query `Tenant` table by `slug = 'andhra'`
4. **JWT Token Generation**: Include `tenantId` in JWT claims
5. **Session Storage**: Store `tenantId` in `SessionToken` record
6. **API Requests**: All subsequent requests include `tenantId` in JWT and are scoped accordingly

### Auth Flow Diagram

```
┌─────────────────┐    ┌──────────────────┐    ┌───────────────────────┐
│   User Agent    │───▶│ Subdomain Router │───▶│ Tenant Resolution API │
└─────────────────┘    └──────────────────┘    └───────────────────────┘
                                                        │
                                                        ▼
                                      ┌─────────────────────────────────────┐
                                      │     JWT Token Generation & Session   │
                                      │  - Includes tenantId in claims       │
                                      │  - Stores tenantId in SessionToken  │
                                      └─────────────────────────────────────┘
                                                        │
                                                        ▼
                                    ┌───────────────────────────────────────────────┐
                                    │            Tenant-Scoped API Requests          │
                                    │  - WHERE tenantId = ? in all database queries │
                                    │  - RLS policies enforce data isolation        │
                                    └───────────────────────────────────────────────┘
```

## Provisioning Pipeline

### Automated Tenant Onboarding

1. **Tenant Creation**
   - Create `Tenant` record with unique `slug`, `domain`, and `branding`
   - Generate initial admin user with `tenantRole: 'ADMIN'`

2. **Environment Configuration**
   - Configure database with RLS policies
   - Set up Redis rate limiting with tenant-scoped keys
   - Initialize SMTP provider with tenant-specific settings

3. **Deployment**
   - Deploy application to production environment
   - Configure DNS to point subdomain to application

4. **Onboarding**
   - Redirect tenant to `/tenants/onboard`
   - Guide through institution setup, stadium layout, inventory pools, and approval workflows

## Feature Flagging Architecture

### Tenant-Specific Feature Management

- **Feature Flags**: JSON column in `Tenant` model (`features: { notifications: true, sms: false, analytics: true }`)
- **API Integration**: `GET /api/tenants/{id}/features` returns current feature state
- **UI Integration**: React hooks read features from session or API
- **Gradual Rollouts**: Enable features for specific tenants before global rollout

## Multi-Tenancy Security Model

### Data Isolation

- **Row-Level Security**: PostgreSQL RLS policies prevent cross-tenant data access
- **Query Enforcement**: Prisma middleware ensures all queries include `tenantId` filter
- **Auth Validation**: All endpoints validate `tenantId` matches session context

### Attack Surface Reduction

- **IDOR Prevention**: All ID-based endpoints require `tenantId` validation
- **CSRF Protection**: JWT-based auth eliminates CSRF risk
- **Rate Limiting**: Per-tenant rate limits prevent one tenant from affecting others
- **Audit Logging**: All actions logged with `tenantId`, `userId`, and `entityType`