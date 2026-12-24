-- AlterTable: invitation delivery status.
ALTER TABLE "AdminInvitation" ADD COLUMN "deliveryStatus" TEXT NOT NULL DEFAULT 'PENDING';

-- CreateTable
CREATE TABLE "PasswordResetToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProvisioningJob" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'DRAFT',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextRunAt" TIMESTAMP(3) NOT NULL,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProvisioningJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");

-- CreateIndex
CREATE INDEX "PasswordResetToken_userId_idx" ON "PasswordResetToken"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ProvisioningJob_tenantId_id_key" ON "ProvisioningJob"("tenantId", "id");

-- CreateIndex
CREATE INDEX "ProvisioningJob_state_nextRunAt_idx" ON "ProvisioningJob"("state", "nextRunAt");

-- AddForeignKey
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- MAIDAN OS password reset + provisioning: isolation for the tables added above.
-- Same contract as 20261223010002_tenant_rls.
--
--   ProvisioningJob carries a tenantId but no user column: row-level security only.
--   PasswordResetToken is an account-auth table (a user's own reset token, like SessionToken):
--   it carries no tenantId and is deliberately NOT given a tenant policy — it is reached only
--   through the account the token belongs to (lib/tenant-prisma 'user' scope) and the platform
--   scope, never a tenant session.
-- -----------------------------------------------------------------------------

ALTER TABLE "ProvisioningJob" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProvisioningJob" FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_isolation" ON "ProvisioningJob" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
