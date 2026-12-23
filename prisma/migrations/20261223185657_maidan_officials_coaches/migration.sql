-- CreateTable
CREATE TABLE "Official" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "grade" TEXT,
    "certificationValidUntil" TIMESTAMP(3),
    "fitnessStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "district" TEXT,
    "availability" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Official_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfficialAppointment" (
    "id" TEXT NOT NULL,
    "officialId" TEXT NOT NULL,
    "fixtureId" TEXT,
    "orgUnitId" TEXT,
    "role" TEXT,
    "startsOn" TIMESTAMP(3) NOT NULL,
    "endsOn" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "OfficialAppointment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Official_tenantId_kind_idx" ON "Official"("tenantId", "kind");

-- CreateIndex
CREATE INDEX "Official_tenantId_personId_idx" ON "Official"("tenantId", "personId");

-- CreateIndex
CREATE UNIQUE INDEX "Official_tenantId_id_key" ON "Official"("tenantId", "id");

-- CreateIndex
CREATE INDEX "OfficialAppointment_tenantId_officialId_startsOn_idx" ON "OfficialAppointment"("tenantId", "officialId", "startsOn");

-- CreateIndex
CREATE INDEX "OfficialAppointment_tenantId_fixtureId_idx" ON "OfficialAppointment"("tenantId", "fixtureId");

-- CreateIndex
CREATE UNIQUE INDEX "OfficialAppointment_tenantId_id_key" ON "OfficialAppointment"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "Official" ADD CONSTRAINT "Official_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Official" ADD CONSTRAINT "Official_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfficialAppointment" ADD CONSTRAINT "OfficialAppointment_tenantId_officialId_fkey" FOREIGN KEY ("tenantId", "officialId") REFERENCES "Official"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfficialAppointment" ADD CONSTRAINT "OfficialAppointment_tenantId_fixtureId_fkey" FOREIGN KEY ("tenantId", "fixtureId") REFERENCES "Fixture"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfficialAppointment" ADD CONSTRAINT "OfficialAppointment_tenantId_orgUnitId_fkey" FOREIGN KEY ("tenantId", "orgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfficialAppointment" ADD CONSTRAINT "OfficialAppointment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- MAIDAN OS officials + coaches: isolation for the tables added above.
-- Same contract as 20261223010002_tenant_rls. No user columns here, so only RLS.
-- -----------------------------------------------------------------------------

ALTER TABLE "Official" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OfficialAppointment" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "Official" FORCE ROW LEVEL SECURITY;
ALTER TABLE "OfficialAppointment" FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_isolation" ON "Official" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "OfficialAppointment" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
