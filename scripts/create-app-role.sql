-- Creates the restricted PostgreSQL role the application connects as, and nothing else.
--
-- This is an OPERATOR step. It is deliberately not a migration: migrations carry no credentials,
-- and the role's password must never live in the repository. Run it once per database, as a
-- superuser or a role with CREATEROLE, BEFORE pointing the application at the database:
--
--   psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -v app_role=aca_app -f scripts/create-app-role.sql
--
-- Then set the application's password out of band (it is prompted for, never echoed):
--
--   psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -v app_role=aca_app \
--     -c '\password :app_role'
--
-- and connect the application with DATABASE_URL=postgresql://aca_app:<password>@host/db.
--
-- What this role is:
--   LOGIN, NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOINHERIT is NOT set (roles may be granted
--   to it later), and above all NOBYPASSRLS. It owns nothing. Row-level security (migration
--   20261223010002_tenant_rls) is therefore enforced for EVERY statement it issues, and the
--   application's Prisma extension is what sets the transaction-local tenant context.
--
-- What it may do:
--   USAGE on schema public, and on the sequences (for serial defaults).
--   SELECT/INSERT/UPDATE/DELETE on the application tables. No CREATE on the schema: the role
--   can never add tables, alter the schema or install objects. Migrations run as the owner.
--
-- The application's own tenant rules still apply on top of this; these grants are the outer
-- ceiling. Grants are restricted to the tables the application actually reaches.

-- -----------------------------------------------------------------------------
-- 1. The role. No password here: set it with \password (above) so it is never in a file.
--    :app_role is substituted by psql; the identifier is quoted to allow any valid name.
-- -----------------------------------------------------------------------------
CREATE ROLE :"app_role" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT;

-- -----------------------------------------------------------------------------
-- 2. Schema and sequences: usage only.
-- -----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO :"app_role";
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO :"app_role";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO :"app_role";

-- -----------------------------------------------------------------------------
-- 3. Data access. Tenant-owned tables (37), protected by row-level security.
-- -----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON
  "Allocation", "AllocationItem", "ApprovalDecision", "ApprovalStep", "ApprovalStepDefinition",
  "ApprovalWorkflow", "AuditEvent", "DistributionBatch", "ExportJob", "GateScan", "ImportJob",
  "ImportRow", "InventoryPool", "Match", "MatchSession", "NotificationLog",
  "NotificationTemplate", "Organisation", "QuotaAllocation", "QuotaPool", "QuotaTemplate",
  "QuotaTransfer", "Request", "RequestAttachment", "RequestComment", "RequestItem",
  "RequestReminder", "Requester", "RequesterMergeLog", "SystemSetting", "TicketCategory",
  "TicketHandover", "TicketIssuance", "TicketReturn", "TicketSerial", "TicketValidity", "Venue"
TO :"app_role";

-- -----------------------------------------------------------------------------
-- 4. Platform and account tables (8). NOT row-level secured: they have no tenant column.
--    Every one of these is read by the session path (src/lib/auth-server.ts) before a tenant
--    context exists, and written only by platform-scope administration. The Prisma extension
--    refuses them to a tenant session; the database cannot, because they are shared by design.
--      User             account identity; tenantId NULL for the platform administrator
--      Role, RolePermission, Permission   RBAC definitions, read on every request
--      RoleAssignment   a user's roles, read on every request (include on User)
--      SessionToken     session lookup at sign-in and on every request
--      Tenant           tenant lookup on every request and by host resolution
--      PlatformSetting  vendor secrets, platform administrator only
-- -----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON
  "User", "Role", "RolePermission", "Permission", "RoleAssignment", "SessionToken",
  "Tenant", "PlatformSetting"
TO :"app_role";

-- -----------------------------------------------------------------------------
-- 5. Migration bookkeeping. `prisma migrate deploy` must record what it applied, and
--    `migrate status`/`migrate diff` must read it. Only the migration role needs to write;
--    the application role only reads, so a compromised application cannot mark a migration done.
-- -----------------------------------------------------------------------------
GRANT SELECT ON TABLE "_prisma_migrations" TO :"app_role";

-- Future tables created by later migrations get the same ceiling, so a new tenant-owned table
-- is reachable by the application without a second manual grant round. RLS itself is NOT
-- defaulted: every new tenant-owned table must still get ENABLE/FORCE and a policy in its
-- migration, which is the deliberate, reviewed step.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app_role";
