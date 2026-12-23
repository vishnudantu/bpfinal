-- CreateTable
CREATE TABLE "PlayerTransfer" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "fromOrgUnitId" TEXT,
    "toOrgUnitId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "nocReference" TEXT,
    "reason" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "effectiveOn" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "PlayerTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistrationEligibility" (
    "id" TEXT NOT NULL,
    "registrationId" TEXT NOT NULL,
    "checkedById" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "reason" TEXT,
    "ruleSnapshot" JSONB,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "RegistrationEligibility_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlayerTransfer_tenantId_personId_idx" ON "PlayerTransfer"("tenantId", "personId");

-- CreateIndex
CREATE INDEX "PlayerTransfer_tenantId_status_idx" ON "PlayerTransfer"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PlayerTransfer_tenantId_id_key" ON "PlayerTransfer"("tenantId", "id");

-- CreateIndex
CREATE INDEX "RegistrationEligibility_tenantId_registrationId_checkedAt_idx" ON "RegistrationEligibility"("tenantId", "registrationId", "checkedAt");

-- CreateIndex
CREATE UNIQUE INDEX "RegistrationEligibility_tenantId_id_key" ON "RegistrationEligibility"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "PlayerTransfer" ADD CONSTRAINT "PlayerTransfer_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerTransfer" ADD CONSTRAINT "PlayerTransfer_tenantId_fromOrgUnitId_fkey" FOREIGN KEY ("tenantId", "fromOrgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerTransfer" ADD CONSTRAINT "PlayerTransfer_tenantId_toOrgUnitId_fkey" FOREIGN KEY ("tenantId", "toOrgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerTransfer" ADD CONSTRAINT "PlayerTransfer_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerTransfer" ADD CONSTRAINT "PlayerTransfer_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationEligibility" ADD CONSTRAINT "RegistrationEligibility_tenantId_registrationId_fkey" FOREIGN KEY ("tenantId", "registrationId") REFERENCES "PlayerRegistration"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationEligibility" ADD CONSTRAINT "RegistrationEligibility_checkedById_fkey" FOREIGN KEY ("checkedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationEligibility" ADD CONSTRAINT "RegistrationEligibility_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- MAIDAN OS transfers + registration eligibility: isolation for the tables added
-- above. Same contract as 20261223010002_tenant_rls. Both carry user columns
-- (decidedById, checkedById), so both get the user-naming trigger.
-- -----------------------------------------------------------------------------

ALTER TABLE "PlayerTransfer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RegistrationEligibility" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "PlayerTransfer" FORCE ROW LEVEL SECURITY;
ALTER TABLE "RegistrationEligibility" FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_isolation" ON "PlayerTransfer" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "RegistrationEligibility" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');

CREATE TRIGGER "PlayerTransfer_decider_tenant"
  BEFORE INSERT OR UPDATE OF "decidedById" ON "PlayerTransfer"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('decidedById');
CREATE TRIGGER "RegistrationEligibility_checker_tenant"
  BEFORE INSERT OR UPDATE OF "checkedById" ON "RegistrationEligibility"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('checkedById');
