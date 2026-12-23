-- CreateTable
CREATE TABLE "PlayerRegistration" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "orgUnitId" TEXT,
    "district" TEXT,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "priorRegistrationIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "registrationNumber" TEXT,
    "category" TEXT,
    "corrections" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "PlayerRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Affiliation" (
    "id" TEXT NOT NULL,
    "parentOrgUnitId" TEXT NOT NULL,
    "childOrgUnitId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "startsOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsOn" TIMESTAMP(3),
    "applicationReference" TEXT,
    "evidence" JSONB,
    "fees" JSONB,
    "renewedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Affiliation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlayerRegistration_tenantId_personId_seasonId_idx" ON "PlayerRegistration"("tenantId", "personId", "seasonId");

-- CreateIndex
CREATE INDEX "PlayerRegistration_tenantId_status_idx" ON "PlayerRegistration"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PlayerRegistration_tenantId_registrationNumber_key" ON "PlayerRegistration"("tenantId", "registrationNumber");

-- CreateIndex
CREATE UNIQUE INDEX "PlayerRegistration_tenantId_id_key" ON "PlayerRegistration"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Affiliation_tenantId_parentOrgUnitId_idx" ON "Affiliation"("tenantId", "parentOrgUnitId");

-- CreateIndex
CREATE INDEX "Affiliation_tenantId_childOrgUnitId_idx" ON "Affiliation"("tenantId", "childOrgUnitId");

-- CreateIndex
CREATE UNIQUE INDEX "Affiliation_tenantId_parentOrgUnitId_childOrgUnitId_startsO_key" ON "Affiliation"("tenantId", "parentOrgUnitId", "childOrgUnitId", "startsOn");

-- CreateIndex
CREATE UNIQUE INDEX "Affiliation_tenantId_id_key" ON "Affiliation"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "PlayerRegistration" ADD CONSTRAINT "PlayerRegistration_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerRegistration" ADD CONSTRAINT "PlayerRegistration_tenantId_seasonId_fkey" FOREIGN KEY ("tenantId", "seasonId") REFERENCES "Season"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerRegistration" ADD CONSTRAINT "PlayerRegistration_tenantId_orgUnitId_fkey" FOREIGN KEY ("tenantId", "orgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerRegistration" ADD CONSTRAINT "PlayerRegistration_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Affiliation" ADD CONSTRAINT "Affiliation_tenantId_parentOrgUnitId_fkey" FOREIGN KEY ("tenantId", "parentOrgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Affiliation" ADD CONSTRAINT "Affiliation_tenantId_childOrgUnitId_fkey" FOREIGN KEY ("tenantId", "childOrgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Affiliation" ADD CONSTRAINT "Affiliation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- MAIDAN OS registration + affiliation: isolation for the tables added above.
-- Same contract as 20261223010002_tenant_rls. No user columns here, so only RLS.
-- -----------------------------------------------------------------------------

ALTER TABLE "PlayerRegistration" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Affiliation" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "PlayerRegistration" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Affiliation" FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_isolation" ON "PlayerRegistration" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Affiliation" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
