-- CreateTable
CREATE TABLE "TenantProfile" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "timeZone" TEXT,
    "financialYearStartMonth" INTEGER,
    "languages" TEXT[],
    "enabledModules" TEXT[],
    "numberSeries" JSONB,
    "seasonCategories" TEXT[],
    "authorityMatrix" JSONB,
    "venueTemplates" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TenantProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgUnit" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "parentId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "OrgUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Position" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "orgUnitId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Position_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PositionAppointment" (
    "id" TEXT NOT NULL,
    "positionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "startsOn" TIMESTAMP(3) NOT NULL,
    "endsOn" TIMESTAMP(3),
    "isActing" BOOLEAN NOT NULL DEFAULT false,
    "justification" TEXT,
    "authorisedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "PositionAppointment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoleGrant" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "orgUnitId" TEXT,
    "startsOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsOn" TIMESTAMP(3),
    "grantedBy" TEXT,
    "reason" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "revokedAt" TIMESTAMP(3),
    "revokedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "RoleGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Membership" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "orgUnitId" TEXT NOT NULL,
    "startsOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsOn" TIMESTAMP(3),
    "grantedBy" TEXT,
    "reason" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "revokedAt" TIMESTAMP(3),
    "revokedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "classification" TEXT NOT NULL DEFAULT 'INTERNAL',
    "category" TEXT,
    "subjectType" TEXT,
    "subjectId" TEXT,
    "ownerId" TEXT NOT NULL,
    "currentVersionId" TEXT,
    "lifecycle" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentVersion" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "filename" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "checksum" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "reason" TEXT,
    "tenantId" TEXT NOT NULL,
    "reviewStatus" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
    "scanStatus" TEXT NOT NULL DEFAULT 'SKIPPED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TenantProfile_tenantId_key" ON "TenantProfile"("tenantId");

-- CreateIndex
CREATE INDEX "OrgUnit_tenantId_kind_idx" ON "OrgUnit"("tenantId", "kind");

-- CreateIndex
CREATE INDEX "OrgUnit_tenantId_parentId_idx" ON "OrgUnit"("tenantId", "parentId");

-- CreateIndex
CREATE UNIQUE INDEX "OrgUnit_tenantId_code_key" ON "OrgUnit"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "OrgUnit_tenantId_id_key" ON "OrgUnit"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Position_tenantId_orgUnitId_idx" ON "Position"("tenantId", "orgUnitId");

-- CreateIndex
CREATE UNIQUE INDEX "Position_tenantId_code_key" ON "Position"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Position_tenantId_name_key" ON "Position"("tenantId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Position_tenantId_id_key" ON "Position"("tenantId", "id");

-- CreateIndex
CREATE INDEX "PositionAppointment_tenantId_positionId_startsOn_idx" ON "PositionAppointment"("tenantId", "positionId", "startsOn");

-- CreateIndex
CREATE INDEX "PositionAppointment_tenantId_userId_idx" ON "PositionAppointment"("tenantId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "PositionAppointment_tenantId_id_key" ON "PositionAppointment"("tenantId", "id");

-- CreateIndex
CREATE INDEX "RoleGrant_tenantId_userId_isActive_idx" ON "RoleGrant"("tenantId", "userId", "isActive");

-- CreateIndex
CREATE INDEX "RoleGrant_tenantId_orgUnitId_idx" ON "RoleGrant"("tenantId", "orgUnitId");

-- CreateIndex
CREATE UNIQUE INDEX "RoleGrant_tenantId_id_key" ON "RoleGrant"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Membership_tenantId_userId_isActive_idx" ON "Membership"("tenantId", "userId", "isActive");

-- CreateIndex
CREATE INDEX "Membership_tenantId_orgUnitId_idx" ON "Membership"("tenantId", "orgUnitId");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_tenantId_id_key" ON "Membership"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Document_tenantId_subjectType_subjectId_idx" ON "Document"("tenantId", "subjectType", "subjectId");

-- CreateIndex
CREATE INDEX "Document_tenantId_classification_idx" ON "Document"("tenantId", "classification");

-- CreateIndex
CREATE UNIQUE INDEX "Document_tenantId_number_key" ON "Document"("tenantId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Document_tenantId_currentVersionId_key" ON "Document"("tenantId", "currentVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "Document_tenantId_id_key" ON "Document"("tenantId", "id");

-- CreateIndex
CREATE INDEX "DocumentVersion_tenantId_documentId_idx" ON "DocumentVersion"("tenantId", "documentId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersion_tenantId_documentId_versionNumber_key" ON "DocumentVersion"("tenantId", "documentId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersion_tenantId_id_key" ON "DocumentVersion"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "TenantProfile" ADD CONSTRAINT "TenantProfile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgUnit" ADD CONSTRAINT "OrgUnit_tenantId_parentId_fkey" FOREIGN KEY ("tenantId", "parentId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgUnit" ADD CONSTRAINT "OrgUnit_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Position" ADD CONSTRAINT "Position_tenantId_orgUnitId_fkey" FOREIGN KEY ("tenantId", "orgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Position" ADD CONSTRAINT "Position_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionAppointment" ADD CONSTRAINT "PositionAppointment_tenantId_positionId_fkey" FOREIGN KEY ("tenantId", "positionId") REFERENCES "Position"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionAppointment" ADD CONSTRAINT "PositionAppointment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionAppointment" ADD CONSTRAINT "PositionAppointment_authorisedBy_fkey" FOREIGN KEY ("authorisedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionAppointment" ADD CONSTRAINT "PositionAppointment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoleGrant" ADD CONSTRAINT "RoleGrant_tenantId_orgUnitId_fkey" FOREIGN KEY ("tenantId", "orgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoleGrant" ADD CONSTRAINT "RoleGrant_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_tenantId_orgUnitId_fkey" FOREIGN KEY ("tenantId", "orgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_tenantId_currentVersionId_fkey" FOREIGN KEY ("tenantId", "currentVersionId") REFERENCES "DocumentVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_tenantId_documentId_fkey" FOREIGN KEY ("tenantId", "documentId") REFERENCES "Document"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- MAIDAN OS foundation: isolation for the eight tables added above.
-- Same contract as 20261223010002_tenant_rls: a row is visible and writable only when its
-- tenantId is the transaction's tenant, or on the platform path. Default is closed.
-- -----------------------------------------------------------------------------

ALTER TABLE "TenantProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgUnit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Position" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PositionAppointment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RoleGrant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Membership" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Document" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DocumentVersion" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "TenantProfile" FORCE ROW LEVEL SECURITY;
ALTER TABLE "OrgUnit" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Position" FORCE ROW LEVEL SECURITY;
ALTER TABLE "PositionAppointment" FORCE ROW LEVEL SECURITY;
ALTER TABLE "RoleGrant" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Membership" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Document" FORCE ROW LEVEL SECURITY;
ALTER TABLE "DocumentVersion" FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_isolation" ON "TenantProfile" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "OrgUnit" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Position" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "PositionAppointment" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "RoleGrant" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Membership" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Document" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "DocumentVersion" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');

-- -----------------------------------------------------------------------------
-- A row that names a user must name a user of its OWN tenant.
--
-- These foreign keys reference "User"(id) alone, so the composite key that protects the other
-- references cannot apply here. This trigger closes that gap in the database itself: it refuses
-- a grant, membership, appointment, document or version whose named user belongs to another
-- tenant, or to no tenant. TG_ARGV[0] names the column that holds the user id.
-- The row's tenant is read from the NEW row, never from a setting, so it is the tenant the
-- row-level policy has already admitted.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION "maidan_user_in_tenant"() RETURNS trigger AS $f$
DECLARE
  user_id text;
BEGIN
  user_id := (to_jsonb(NEW) -> TG_ARGV[0]) #>> '{}';
  IF NOT EXISTS (
    SELECT 1 FROM "User" u
    WHERE u."id" = user_id AND u."tenantId" = NEW."tenantId"
  ) THEN
    RAISE EXCEPTION 'the user named in %.% does not belong to this tenant',
      TG_TABLE_NAME, TG_ARGV[0]
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END;
$f$ LANGUAGE plpgsql;

CREATE TRIGGER "PositionAppointment_user_tenant"
  BEFORE INSERT OR UPDATE OF "userId" ON "PositionAppointment"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('userId');
CREATE TRIGGER "RoleGrant_user_tenant"
  BEFORE INSERT OR UPDATE OF "userId" ON "RoleGrant"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('userId');
CREATE TRIGGER "Membership_user_tenant"
  BEFORE INSERT OR UPDATE OF "userId" ON "Membership"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('userId');
CREATE TRIGGER "Document_owner_tenant"
  BEFORE INSERT OR UPDATE OF "ownerId" ON "Document"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('ownerId');
CREATE TRIGGER "DocumentVersion_uploader_tenant"
  BEFORE INSERT OR UPDATE OF "uploadedById" ON "DocumentVersion"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('uploadedById');

-- A period never ends before it starts.
ALTER TABLE "PositionAppointment" ADD CONSTRAINT "PositionAppointment_date_range"
  CHECK ("endsOn" IS NULL OR "endsOn" > "startsOn");
ALTER TABLE "RoleGrant" ADD CONSTRAINT "RoleGrant_date_range"
  CHECK ("endsOn" IS NULL OR "endsOn" > "startsOn");
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_date_range"
  CHECK ("endsOn" IS NULL OR "endsOn" > "startsOn");
