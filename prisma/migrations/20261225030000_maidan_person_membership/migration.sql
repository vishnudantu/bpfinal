-- CreateTable
CREATE TABLE "PersonMembership" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "orgUnitId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "startsOn" TIMESTAMP(3) NOT NULL,
    "endsOn" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "position" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "PersonMembership_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PersonMembership_tenantId_role_idx" ON "PersonMembership"("tenantId", "role");

-- CreateIndex
CREATE INDEX "PersonMembership_tenantId_orgUnitId_idx" ON "PersonMembership"("tenantId", "orgUnitId");

-- CreateIndex
CREATE INDEX "PersonMembership_tenantId_personId_idx" ON "PersonMembership"("tenantId", "personId");

-- CreateIndex
CREATE INDEX "PersonMembership_tenantId_status_idx" ON "PersonMembership"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PersonMembership_tenantId_id_key" ON "PersonMembership"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "PersonMembership" ADD CONSTRAINT "PersonMembership_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonMembership" ADD CONSTRAINT "PersonMembership_tenantId_orgUnitId_fkey" FOREIGN KEY ("tenantId", "orgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonMembership" ADD CONSTRAINT "PersonMembership_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Row-level security: a session may only see or write its own tenant's rows. ENABLE without
-- FORCE leaves the table owner exempt, so both are required. The policy is created inside a
-- handler that tolerates a duplicate, so re-running a partially-applied migration is safe.
ALTER TABLE "PersonMembership" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PersonMembership" FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY tenant_isolation ON "PersonMembership"
    USING ("tenantId" = current_setting('app.tenant_id', true)::text OR current_setting('app.is_platform', true)::boolean = true)
    WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::text);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
