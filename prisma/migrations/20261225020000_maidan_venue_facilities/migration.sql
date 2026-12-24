-- CreateTable
CREATE TABLE "VenueZone" (
    "id" TEXT NOT NULL,
    "venueId" TEXT NOT NULL,
    "zoneType" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "capacity" INTEGER,
    "accessControlled" BOOLEAN NOT NULL DEFAULT false,
    "qrReference" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "VenueZone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VenueAsset" (
    "id" TEXT NOT NULL,
    "zoneId" TEXT NOT NULL,
    "assetType" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "manufacturer" TEXT,
    "model" TEXT,
    "qrReference" TEXT,
    "installedOn" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "VenueAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VenueInspection" (
    "id" TEXT NOT NULL,
    "assetId" TEXT,
    "zoneId" TEXT,
    "inspectionType" TEXT NOT NULL,
    "inspectorId" TEXT NOT NULL,
    "inspectedOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "condition" TEXT NOT NULL,
    "defects" JSONB,
    "fitForUse" BOOLEAN NOT NULL DEFAULT true,
    "nextInspectionOn" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "VenueInspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VenueWarranty" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "warrantyType" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "reference" TEXT,
    "coverageStart" TIMESTAMP(3) NOT NULL,
    "coverageEnd" TIMESTAMP(3) NOT NULL,
    "coverage" TEXT,
    "cost" DECIMAL(10,2),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "VenueWarranty_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VenueZone_tenantId_venueId_idx" ON "VenueZone"("tenantId", "venueId");

-- CreateIndex
CREATE UNIQUE INDEX "VenueZone_tenantId_venueId_code_key" ON "VenueZone"("tenantId", "venueId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "VenueZone_tenantId_id_key" ON "VenueZone"("tenantId", "id");

-- CreateIndex
CREATE INDEX "VenueAsset_tenantId_zoneId_idx" ON "VenueAsset"("tenantId", "zoneId");

-- CreateIndex
CREATE INDEX "VenueAsset_tenantId_assetType_idx" ON "VenueAsset"("tenantId", "assetType");

-- CreateIndex
CREATE UNIQUE INDEX "VenueAsset_tenantId_zoneId_code_key" ON "VenueAsset"("tenantId", "zoneId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "VenueAsset_tenantId_id_key" ON "VenueAsset"("tenantId", "id");

-- CreateIndex
CREATE INDEX "VenueInspection_tenantId_inspectedOn_idx" ON "VenueInspection"("tenantId", "inspectedOn");

-- CreateIndex
CREATE INDEX "VenueInspection_tenantId_assetId_idx" ON "VenueInspection"("tenantId", "assetId");

-- CreateIndex
CREATE INDEX "VenueInspection_tenantId_zoneId_idx" ON "VenueInspection"("tenantId", "zoneId");

-- CreateIndex
CREATE UNIQUE INDEX "VenueInspection_tenantId_id_key" ON "VenueInspection"("tenantId", "id");

-- CreateIndex
CREATE INDEX "VenueWarranty_tenantId_assetId_idx" ON "VenueWarranty"("tenantId", "assetId");

-- CreateIndex
CREATE INDEX "VenueWarranty_tenantId_coverageEnd_idx" ON "VenueWarranty"("tenantId", "coverageEnd");

-- CreateIndex
CREATE UNIQUE INDEX "VenueWarranty_tenantId_id_key" ON "VenueWarranty"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "VenueZone" ADD CONSTRAINT "VenueZone_tenantId_venueId_fkey" FOREIGN KEY ("tenantId", "venueId") REFERENCES "Venue"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VenueZone" ADD CONSTRAINT "VenueZone_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VenueAsset" ADD CONSTRAINT "VenueAsset_tenantId_zoneId_fkey" FOREIGN KEY ("tenantId", "zoneId") REFERENCES "VenueZone"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VenueAsset" ADD CONSTRAINT "VenueAsset_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VenueInspection" ADD CONSTRAINT "VenueInspection_tenantId_assetId_fkey" FOREIGN KEY ("tenantId", "assetId") REFERENCES "VenueAsset"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VenueInspection" ADD CONSTRAINT "VenueInspection_inspectorId_fkey" FOREIGN KEY ("inspectorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VenueInspection" ADD CONSTRAINT "VenueInspection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VenueWarranty" ADD CONSTRAINT "VenueWarranty_tenantId_assetId_fkey" FOREIGN KEY ("tenantId", "assetId") REFERENCES "VenueAsset"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VenueWarranty" ADD CONSTRAINT "VenueWarranty_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- -----------------------------------------------------------------------------
-- MAIDAN OS venue facilities (Release 5, J1): row-level security for tenant isolation.
-- All four tables carry tenantId and are tenant-owned.
-- -----------------------------------------------------------------------------

ALTER TABLE "VenueZone" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VenueZone" FORCE ROW LEVEL SECURITY;

ALTER TABLE "VenueAsset" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VenueAsset" FORCE ROW LEVEL SECURITY;

ALTER TABLE "VenueInspection" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VenueInspection" FORCE ROW LEVEL SECURITY;

ALTER TABLE "VenueWarranty" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VenueWarranty" FORCE ROW LEVEL SECURITY;

-- VenueZone: tenant isolation policy
CREATE POLICY tenant_isolation ON "VenueZone"
  USING ("tenantId" = current_setting('app.tenant_id', true)::text OR current_setting('app.is_platform', true)::boolean = true)
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::text);

-- VenueAsset: tenant isolation policy
CREATE POLICY tenant_isolation ON "VenueAsset"
  USING ("tenantId" = current_setting('app.tenant_id', true)::text OR current_setting('app.is_platform', true)::boolean = true)
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::text);

-- VenueInspection: tenant isolation policy
CREATE POLICY tenant_isolation ON "VenueInspection"
  USING ("tenantId" = current_setting('app.tenant_id', true)::text OR current_setting('app.is_platform', true)::boolean = true)
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::text);

-- VenueWarranty: tenant isolation policy
CREATE POLICY tenant_isolation ON "VenueWarranty"
  USING ("tenantId" = current_setting('app.tenant_id', true)::text OR current_setting('app.is_platform', true)::boolean = true)
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::text);
