-- Tenant model and tenant ownership columns (expand step).
--
-- Creates the Tenant table and adds the tenant ownership columns declared in schema.prisma.
-- Every new column is NULLABLE and has no foreign key: this step is safe to run on a fresh
-- database and on an existing one, and it changes no existing row.
--
-- Existing rows are deliberately NOT assigned to any tenant here. Ownership of existing
-- data is a decision, not a default. The constrain step refuses to apply while any row is
-- still unowned, so an upgrade cannot silently proceed without that decision.
--
-- Statements are taken verbatim from `prisma migrate diff` (committed history -> schema).

-- AlterTable
ALTER TABLE "Allocation" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "AllocationItem" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "ApprovalDecision" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "ApprovalStep" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "ApprovalStepDefinition" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "ApprovalWorkflow" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "AuditEvent" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "DistributionBatch" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "ExportJob" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "GateScan" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "ImportJob" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "ImportRow" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "InventoryPool" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Match" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "MatchSession" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "NotificationLog" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "NotificationTemplate" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "QuotaAllocation" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "QuotaPool" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "QuotaTemplate" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "QuotaTransfer" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Request" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "RequestAttachment" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "RequestComment" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "RequestItem" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "RequestReminder" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Requester" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "RequesterMergeLog" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "SystemSetting" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "TicketCategory" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "TicketHandover" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "TicketIssuance" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "TicketReturn" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "TicketSerial" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "TicketValidity" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "tenantId" TEXT,
ADD COLUMN     "tenantRole" TEXT;

-- AlterTable
ALTER TABLE "Venue" ADD COLUMN     "tenantId" TEXT;

-- CreateTable
CREATE TABLE "Tenant" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "branding" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "deactivatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_name_key" ON "Tenant"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_slug_key" ON "Tenant"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_domain_key" ON "Tenant"("domain");

-- CreateIndex
CREATE INDEX "Allocation_tenantId_idx" ON "Allocation"("tenantId");

-- CreateIndex
CREATE INDEX "AllocationItem_tenantId_idx" ON "AllocationItem"("tenantId");

-- CreateIndex
CREATE INDEX "ApprovalDecision_tenantId_idx" ON "ApprovalDecision"("tenantId");

-- CreateIndex
CREATE INDEX "ApprovalStep_tenantId_idx" ON "ApprovalStep"("tenantId");

-- CreateIndex
CREATE INDEX "ApprovalStepDefinition_tenantId_idx" ON "ApprovalStepDefinition"("tenantId");

-- CreateIndex
CREATE INDEX "ApprovalWorkflow_tenantId_idx" ON "ApprovalWorkflow"("tenantId");

-- CreateIndex
CREATE INDEX "AuditEvent_tenantId_idx" ON "AuditEvent"("tenantId");

-- CreateIndex
CREATE INDEX "DistributionBatch_tenantId_idx" ON "DistributionBatch"("tenantId");

-- CreateIndex
CREATE INDEX "ExportJob_tenantId_idx" ON "ExportJob"("tenantId");

-- CreateIndex
CREATE INDEX "GateScan_tenantId_idx" ON "GateScan"("tenantId");

-- CreateIndex
CREATE INDEX "ImportJob_tenantId_idx" ON "ImportJob"("tenantId");

-- CreateIndex
CREATE INDEX "ImportRow_tenantId_idx" ON "ImportRow"("tenantId");

-- CreateIndex
CREATE INDEX "InventoryPool_tenantId_idx" ON "InventoryPool"("tenantId");

-- CreateIndex
CREATE INDEX "Match_tenantId_idx" ON "Match"("tenantId");

-- CreateIndex
CREATE INDEX "MatchSession_tenantId_idx" ON "MatchSession"("tenantId");

-- CreateIndex
CREATE INDEX "NotificationLog_tenantId_idx" ON "NotificationLog"("tenantId");

-- CreateIndex
CREATE INDEX "NotificationTemplate_tenantId_idx" ON "NotificationTemplate"("tenantId");

-- CreateIndex
CREATE INDEX "Organisation_tenantId_idx" ON "Organisation"("tenantId");

-- CreateIndex
CREATE INDEX "QuotaAllocation_tenantId_idx" ON "QuotaAllocation"("tenantId");

-- CreateIndex
CREATE INDEX "QuotaPool_tenantId_idx" ON "QuotaPool"("tenantId");

-- CreateIndex
CREATE INDEX "QuotaTemplate_tenantId_idx" ON "QuotaTemplate"("tenantId");

-- CreateIndex
CREATE INDEX "QuotaTransfer_tenantId_idx" ON "QuotaTransfer"("tenantId");

-- CreateIndex
CREATE INDEX "Request_tenantId_idx" ON "Request"("tenantId");

-- CreateIndex
CREATE INDEX "RequestAttachment_tenantId_idx" ON "RequestAttachment"("tenantId");

-- CreateIndex
CREATE INDEX "RequestComment_tenantId_idx" ON "RequestComment"("tenantId");

-- CreateIndex
CREATE INDEX "RequestItem_tenantId_idx" ON "RequestItem"("tenantId");

-- CreateIndex
CREATE INDEX "RequestReminder_tenantId_idx" ON "RequestReminder"("tenantId");

-- CreateIndex
CREATE INDEX "Requester_tenantId_idx" ON "Requester"("tenantId");

-- CreateIndex
CREATE INDEX "RequesterMergeLog_tenantId_idx" ON "RequesterMergeLog"("tenantId");

-- CreateIndex
CREATE INDEX "SystemSetting_tenantId_idx" ON "SystemSetting"("tenantId");

-- CreateIndex
CREATE INDEX "TicketCategory_tenantId_idx" ON "TicketCategory"("tenantId");

-- CreateIndex
CREATE INDEX "TicketHandover_tenantId_idx" ON "TicketHandover"("tenantId");

-- CreateIndex
CREATE INDEX "TicketIssuance_tenantId_idx" ON "TicketIssuance"("tenantId");

-- CreateIndex
CREATE INDEX "TicketReturn_tenantId_idx" ON "TicketReturn"("tenantId");

-- CreateIndex
CREATE INDEX "TicketSerial_tenantId_idx" ON "TicketSerial"("tenantId");

-- CreateIndex
CREATE INDEX "TicketValidity_tenantId_idx" ON "TicketValidity"("tenantId");

-- CreateIndex
CREATE INDEX "User_tenantId_idx" ON "User"("tenantId");

-- CreateIndex
CREATE INDEX "Venue_tenantId_idx" ON "Venue"("tenantId");

-- -----------------------------------------------------------------------------
-- Keys that were unique across the whole database become unique PER TENANT in the constrain
-- step. The database-wide indexes are dropped HERE, before any tenant is assigned, because
-- they would otherwise make the upgrade impossible: a second tenant cannot be given its own
-- "app.name" setting or "General Public" quota template while the key may exist only once
-- in the whole database.
--
-- This is safe between the two steps: the constrain guard refuses to finish while one tenant
-- holds a key twice, and that step then creates the stricter (tenantId, key) unique indexes.
-- -----------------------------------------------------------------------------

DROP INDEX "NotificationTemplate_key_key";

DROP INDEX "Organisation_name_key";

DROP INDEX "QuotaTemplate_name_key";

DROP INDEX "SystemSetting_key_key";

DROP INDEX "Venue_name_key";
