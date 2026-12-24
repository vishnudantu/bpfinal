-- AlterTable: add automated-provisioning fields to Tenant.
ALTER TABLE "Tenant" ADD COLUMN "shortName" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "associationType" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "sport" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "state" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "provisioningStatus" TEXT NOT NULL DEFAULT 'DRAFT';

-- CreateTable
CREATE TABLE "AdminInvitation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "mobileNumber" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "sendAttempts" INTEGER NOT NULL DEFAULT 0,
    "lastSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AdminInvitation_tokenHash_key" ON "AdminInvitation"("tokenHash");

-- CreateIndex
CREATE INDEX "AdminInvitation_tenantId_status_idx" ON "AdminInvitation"("tenantId", "status");

-- CreateIndex
CREATE INDEX "AdminInvitation_email_idx" ON "AdminInvitation"("email");

-- AddForeignKey
ALTER TABLE "AdminInvitation" ADD CONSTRAINT "AdminInvitation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- MAIDAN OS admin invitations: isolation for the table added above.
-- Same contract as 20261223010002_tenant_rls. It carries a tenantId but no user column, so
-- only row-level security applies (no user-naming trigger).
-- -----------------------------------------------------------------------------

ALTER TABLE "AdminInvitation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AdminInvitation" FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_isolation" ON "AdminInvitation" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
