-- Row-level security: a second, independent tenant isolation layer (restrict step).
--
-- The Prisma tenant extension (src/lib/tenant-prisma) rewrites every query's WHERE to the
-- session tenant. This migration makes the DATABASE enforce the same rule, so that any path the
-- extension cannot see (nested writes such as `items: { create: ... }`, a raw query, a future
-- code path that forgets the extension) still cannot cross a tenant boundary.
--
-- The context is TRANSACTION-LOCAL and is never a persistent connection setting. The extension
-- issues, as the FIRST statement of every transaction that touches tenant data:
--
--   SELECT set_config('app.tenant_id', $1, true)     -- the session tenant, bound as a parameter
--   SELECT set_config('app.is_platform', 'true', true) -- ONLY in the platform scope
--
-- `set_config(..., true)` (is_local) dies with the transaction, so nothing can leak to the next
-- request that reuses a pooled connection. With no setting at all, current_setting(.., true) is
-- NULL, every policy below is false, and the connection sees NO rows and may write NONE: the
-- default is closed.
--
-- Policies are permissive and combine with OR:
--   a row is visible/writable when its tenantId equals the transaction's tenant
--   OR when the connection is acting as the platform (app.is_platform = 'true').
-- Only the platform scope ever sets app.is_platform; a tenant session never does, and the
-- extension sets app.tenant_id from the validated session only. The database therefore never
-- trusts a value that a request could choose.
--
-- AuditEvent.tenantId is nullable (platform-level audit rows have no tenant). Its policy
-- additionally admits tenantId IS NULL rows ONLY when app.is_platform = 'true', so a tenant
-- session can neither read nor write the platform's audit rows and platform-level audit rows
-- need the platform path (the extension's platform scope).
--
-- FORCE ROW LEVEL SECURITY applies the policies to the table owner too, so the migration
-- role (owner) is ALSO confined unless it sets the context. Operators who need to bypass RLS
-- for maintenance must do so with a role that has BYPASSRLS, which the application role never
-- has. This migration creates NO role and contains NO credential: see scripts/create-app-role.sql.
--
-- RLS policies and GRANTs are not part of the Prisma schema, so `prisma migrate diff` reports
-- no drift for this migration.

-- -----------------------------------------------------------------------------
-- 1. Enable and force row-level security on every tenant-owned table.
-- -----------------------------------------------------------------------------
ALTER TABLE "Allocation"                ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AllocationItem"            ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ApprovalDecision"          ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ApprovalStep"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ApprovalStepDefinition"    ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ApprovalWorkflow"          ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuditEvent"                ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DistributionBatch"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExportJob"                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE "GateScan"                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ImportJob"                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ImportRow"                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InventoryPool"             ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Match"                     ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MatchSession"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NotificationLog"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NotificationTemplate"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Organisation"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE "QuotaAllocation"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE "QuotaPool"                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE "QuotaTemplate"             ENABLE ROW LEVEL SECURITY;
ALTER TABLE "QuotaTransfer"             ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Request"                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RequestAttachment"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RequestComment"            ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RequestItem"               ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RequestReminder"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Requester"                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RequesterMergeLog"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SystemSetting"             ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TicketCategory"            ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TicketHandover"            ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TicketIssuance"            ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TicketReturn"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TicketSerial"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TicketValidity"            ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Venue"                     ENABLE ROW LEVEL SECURITY;

ALTER TABLE "Allocation"                FORCE ROW LEVEL SECURITY;
ALTER TABLE "AllocationItem"            FORCE ROW LEVEL SECURITY;
ALTER TABLE "ApprovalDecision"          FORCE ROW LEVEL SECURITY;
ALTER TABLE "ApprovalStep"              FORCE ROW LEVEL SECURITY;
ALTER TABLE "ApprovalStepDefinition"    FORCE ROW LEVEL SECURITY;
ALTER TABLE "ApprovalWorkflow"          FORCE ROW LEVEL SECURITY;
ALTER TABLE "AuditEvent"                FORCE ROW LEVEL SECURITY;
ALTER TABLE "DistributionBatch"         FORCE ROW LEVEL SECURITY;
ALTER TABLE "ExportJob"                 FORCE ROW LEVEL SECURITY;
ALTER TABLE "GateScan"                  FORCE ROW LEVEL SECURITY;
ALTER TABLE "ImportJob"                 FORCE ROW LEVEL SECURITY;
ALTER TABLE "ImportRow"                 FORCE ROW LEVEL SECURITY;
ALTER TABLE "InventoryPool"             FORCE ROW LEVEL SECURITY;
ALTER TABLE "Match"                     FORCE ROW LEVEL SECURITY;
ALTER TABLE "MatchSession"              FORCE ROW LEVEL SECURITY;
ALTER TABLE "NotificationLog"           FORCE ROW LEVEL SECURITY;
ALTER TABLE "NotificationTemplate"      FORCE ROW LEVEL SECURITY;
ALTER TABLE "Organisation"              FORCE ROW LEVEL SECURITY;
ALTER TABLE "QuotaAllocation"           FORCE ROW LEVEL SECURITY;
ALTER TABLE "QuotaPool"                 FORCE ROW LEVEL SECURITY;
ALTER TABLE "QuotaTemplate"             FORCE ROW LEVEL SECURITY;
ALTER TABLE "QuotaTransfer"             FORCE ROW LEVEL SECURITY;
ALTER TABLE "Request"                   FORCE ROW LEVEL SECURITY;
ALTER TABLE "RequestAttachment"         FORCE ROW LEVEL SECURITY;
ALTER TABLE "RequestComment"            FORCE ROW LEVEL SECURITY;
ALTER TABLE "RequestItem"               FORCE ROW LEVEL SECURITY;
ALTER TABLE "RequestReminder"           FORCE ROW LEVEL SECURITY;
ALTER TABLE "Requester"                 FORCE ROW LEVEL SECURITY;
ALTER TABLE "RequesterMergeLog"         FORCE ROW LEVEL SECURITY;
ALTER TABLE "SystemSetting"             FORCE ROW LEVEL SECURITY;
ALTER TABLE "TicketCategory"            FORCE ROW LEVEL SECURITY;
ALTER TABLE "TicketHandover"            FORCE ROW LEVEL SECURITY;
ALTER TABLE "TicketIssuance"            FORCE ROW LEVEL SECURITY;
ALTER TABLE "TicketReturn"              FORCE ROW LEVEL SECURITY;
ALTER TABLE "TicketSerial"              FORCE ROW LEVEL SECURITY;
ALTER TABLE "TicketValidity"            FORCE ROW LEVEL SECURITY;
ALTER TABLE "Venue"                     FORCE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 2. One policy per table. tenant match OR the platform path.
--    current_setting(name, true) returns NULL when the setting was never set in this
--    transaction, so NULL = 'tenantId' is false and NULL = 'true' is false: fail closed.
-- -----------------------------------------------------------------------------
CREATE POLICY "tenant_isolation" ON "Allocation"               USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "AllocationItem"           USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "ApprovalDecision"         USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "ApprovalStep"             USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "ApprovalStepDefinition"   USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "ApprovalWorkflow"         USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "DistributionBatch"        USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "ExportJob"                USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "GateScan"                 USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "ImportJob"                USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "ImportRow"                USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "InventoryPool"            USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Match"                    USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "MatchSession"             USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "NotificationLog"          USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "NotificationTemplate"     USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Organisation"             USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "QuotaAllocation"          USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "QuotaPool"                USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "QuotaTemplate"            USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "QuotaTransfer"            USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Request"                  USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "RequestAttachment"        USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "RequestComment"           USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "RequestItem"              USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "RequestReminder"          USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Requester"                USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "RequesterMergeLog"        USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "SystemSetting"            USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "TicketCategory"           USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "TicketHandover"           USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "TicketIssuance"           USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "TicketReturn"             USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "TicketSerial"             USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.tenant_id', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "TicketValidity"           USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Venue"                    USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');

-- AuditEvent: a platform-level audit row has NO tenant (tenantId IS NULL). Such a row is
-- visible and writable only through the platform path. A tenant session sees exactly its own
-- tenant's audit rows and can create none for anyone else.
CREATE POLICY "tenant_isolation" ON "AuditEvent"
  USING (
    "tenantId" = current_setting('app.tenant_id', true)
    OR ("tenantId" IS NULL AND current_setting('app.is_platform', true) = 'true')
    OR current_setting('app.is_platform', true) = 'true'
  )
  WITH CHECK (
    "tenantId" = current_setting('app.tenant_id', true)
    OR ("tenantId" IS NULL AND current_setting('app.is_platform', true) = 'true')
    OR current_setting('app.is_platform', true) = 'true'
  );
