-- CreateTable
CREATE TABLE "Person" (
    "id" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "nameVariants" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "dateOfBirth" TIMESTAMP(3),
    "playingRoles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "battingHand" TEXT,
    "bowlingStyle" TEXT,
    "homeDistrict" TEXT,
    "contactPermissions" JSONB,
    "verificationStatus" TEXT NOT NULL DEFAULT 'UNVERIFIED',
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Person_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonGuardian" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "relationship" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "PersonGuardian_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Season" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "seasonYear" INTEGER NOT NULL,
    "startsOn" TIMESTAMP(3),
    "endsOn" TIMESTAMP(3),
    "eligibilityRule" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Season_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Nomination" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "nominatedById" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "notes" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Nomination_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EligibilityCheck" (
    "id" TEXT NOT NULL,
    "nominationId" TEXT NOT NULL,
    "checkedById" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "reason" TEXT,
    "ruleSnapshot" JSONB,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "EligibilityCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Assessment" (
    "id" TEXT NOT NULL,
    "nominationId" TEXT NOT NULL,
    "assessorId" TEXT NOT NULL,
    "session" TEXT,
    "conditions" TEXT,
    "rubricVersion" TEXT,
    "scale" TEXT,
    "observations" JSONB,
    "opinion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Assessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Recusal" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "selectorId" TEXT NOT NULL,
    "reason" TEXT,
    "declaredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Recusal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Selection" (
    "id" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "decidedById" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SIGNED',
    "rationale" TEXT,
    "evidenceSnapshot" JSONB,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Selection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SquadMember" (
    "id" TEXT NOT NULL,
    "squadId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'SELECTED',
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "SquadMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Squad" (
    "id" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "selectionId" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'PUBLISHED',
    "publishedById" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Squad_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SquadHandover" (
    "id" TEXT NOT NULL,
    "squadId" TEXT NOT NULL,
    "managerId" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "SquadHandover_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Person_userId_key" ON "Person"("userId");

-- CreateIndex
CREATE INDEX "Person_tenantId_fullName_idx" ON "Person"("tenantId", "fullName");

-- CreateIndex
CREATE INDEX "Person_tenantId_verificationStatus_idx" ON "Person"("tenantId", "verificationStatus");

-- CreateIndex
CREATE UNIQUE INDEX "Person_tenantId_id_key" ON "Person"("tenantId", "id");

-- CreateIndex
CREATE INDEX "PersonGuardian_tenantId_userId_idx" ON "PersonGuardian"("tenantId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "PersonGuardian_tenantId_personId_userId_key" ON "PersonGuardian"("tenantId", "personId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "PersonGuardian_tenantId_id_key" ON "PersonGuardian"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Season_tenantId_category_idx" ON "Season"("tenantId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "Season_tenantId_code_key" ON "Season"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Season_tenantId_id_key" ON "Season"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Nomination_tenantId_seasonId_status_idx" ON "Nomination"("tenantId", "seasonId", "status");

-- CreateIndex
CREATE INDEX "Nomination_tenantId_personId_idx" ON "Nomination"("tenantId", "personId");

-- CreateIndex
CREATE UNIQUE INDEX "Nomination_tenantId_seasonId_personId_district_key" ON "Nomination"("tenantId", "seasonId", "personId", "district");

-- CreateIndex
CREATE UNIQUE INDEX "Nomination_tenantId_id_key" ON "Nomination"("tenantId", "id");

-- CreateIndex
CREATE INDEX "EligibilityCheck_tenantId_nominationId_checkedAt_idx" ON "EligibilityCheck"("tenantId", "nominationId", "checkedAt");

-- CreateIndex
CREATE UNIQUE INDEX "EligibilityCheck_tenantId_id_key" ON "EligibilityCheck"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Assessment_tenantId_nominationId_assessorId_idx" ON "Assessment"("tenantId", "nominationId", "assessorId");

-- CreateIndex
CREATE UNIQUE INDEX "Assessment_tenantId_id_key" ON "Assessment"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Recusal_tenantId_personId_selectorId_key" ON "Recusal"("tenantId", "personId", "selectorId");

-- CreateIndex
CREATE UNIQUE INDEX "Recusal_tenantId_id_key" ON "Recusal"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Selection_tenantId_seasonId_decidedAt_idx" ON "Selection"("tenantId", "seasonId", "decidedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Selection_tenantId_id_key" ON "Selection"("tenantId", "id");

-- CreateIndex
CREATE INDEX "SquadMember_tenantId_personId_idx" ON "SquadMember"("tenantId", "personId");

-- CreateIndex
CREATE UNIQUE INDEX "SquadMember_tenantId_squadId_personId_key" ON "SquadMember"("tenantId", "squadId", "personId");

-- CreateIndex
CREATE UNIQUE INDEX "SquadMember_tenantId_id_key" ON "SquadMember"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Squad_tenantId_seasonId_idx" ON "Squad"("tenantId", "seasonId");

-- CreateIndex
CREATE UNIQUE INDEX "Squad_tenantId_seasonId_revision_key" ON "Squad"("tenantId", "seasonId", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "Squad_tenantId_id_key" ON "Squad"("tenantId", "id");

-- CreateIndex
CREATE INDEX "SquadHandover_tenantId_squadId_idx" ON "SquadHandover"("tenantId", "squadId");

-- CreateIndex
CREATE INDEX "SquadHandover_tenantId_managerId_idx" ON "SquadHandover"("tenantId", "managerId");

-- CreateIndex
CREATE UNIQUE INDEX "SquadHandover_tenantId_id_key" ON "SquadHandover"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "Person" ADD CONSTRAINT "Person_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Person" ADD CONSTRAINT "Person_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonGuardian" ADD CONSTRAINT "PersonGuardian_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonGuardian" ADD CONSTRAINT "PersonGuardian_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonGuardian" ADD CONSTRAINT "PersonGuardian_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Season" ADD CONSTRAINT "Season_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Nomination" ADD CONSTRAINT "Nomination_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Nomination" ADD CONSTRAINT "Nomination_tenantId_seasonId_fkey" FOREIGN KEY ("tenantId", "seasonId") REFERENCES "Season"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Nomination" ADD CONSTRAINT "Nomination_nominatedById_fkey" FOREIGN KEY ("nominatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Nomination" ADD CONSTRAINT "Nomination_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EligibilityCheck" ADD CONSTRAINT "EligibilityCheck_tenantId_nominationId_fkey" FOREIGN KEY ("tenantId", "nominationId") REFERENCES "Nomination"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EligibilityCheck" ADD CONSTRAINT "EligibilityCheck_checkedById_fkey" FOREIGN KEY ("checkedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EligibilityCheck" ADD CONSTRAINT "EligibilityCheck_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_tenantId_nominationId_fkey" FOREIGN KEY ("tenantId", "nominationId") REFERENCES "Nomination"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_assessorId_fkey" FOREIGN KEY ("assessorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recusal" ADD CONSTRAINT "Recusal_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recusal" ADD CONSTRAINT "Recusal_selectorId_fkey" FOREIGN KEY ("selectorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recusal" ADD CONSTRAINT "Recusal_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Selection" ADD CONSTRAINT "Selection_tenantId_seasonId_fkey" FOREIGN KEY ("tenantId", "seasonId") REFERENCES "Season"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Selection" ADD CONSTRAINT "Selection_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Selection" ADD CONSTRAINT "Selection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadMember" ADD CONSTRAINT "SquadMember_tenantId_squadId_fkey" FOREIGN KEY ("tenantId", "squadId") REFERENCES "Squad"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadMember" ADD CONSTRAINT "SquadMember_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadMember" ADD CONSTRAINT "SquadMember_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Squad" ADD CONSTRAINT "Squad_tenantId_seasonId_fkey" FOREIGN KEY ("tenantId", "seasonId") REFERENCES "Season"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Squad" ADD CONSTRAINT "Squad_tenantId_selectionId_fkey" FOREIGN KEY ("tenantId", "selectionId") REFERENCES "Selection"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Squad" ADD CONSTRAINT "Squad_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Squad" ADD CONSTRAINT "Squad_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadHandover" ADD CONSTRAINT "SquadHandover_tenantId_squadId_fkey" FOREIGN KEY ("tenantId", "squadId") REFERENCES "Squad"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadHandover" ADD CONSTRAINT "SquadHandover_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadHandover" ADD CONSTRAINT "SquadHandover_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- MAIDAN OS U19 pilot: isolation for the tables added above. Same contract as
-- 20261223010002_tenant_rls and 20261223143925_maidan_foundation_org_grants_documents.
-- -----------------------------------------------------------------------------

ALTER TABLE "Person" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PersonGuardian" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Season" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Nomination" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EligibilityCheck" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Assessment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Recusal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Selection" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SquadMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Squad" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SquadHandover" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "Person" FORCE ROW LEVEL SECURITY;
ALTER TABLE "PersonGuardian" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Season" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Nomination" FORCE ROW LEVEL SECURITY;
ALTER TABLE "EligibilityCheck" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Assessment" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Recusal" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Selection" FORCE ROW LEVEL SECURITY;
ALTER TABLE "SquadMember" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Squad" FORCE ROW LEVEL SECURITY;
ALTER TABLE "SquadHandover" FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_isolation" ON "Person" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "PersonGuardian" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Season" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Nomination" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "EligibilityCheck" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Assessment" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Recusal" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Selection" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "SquadMember" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Squad" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "SquadHandover" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');

-- User-naming guard: the same function as the foundation slice, attached to each table that
-- carries a user column. Refuses a row whose named user belongs to another tenant.
CREATE TRIGGER "Nomination_nominator_tenant"
  BEFORE INSERT OR UPDATE OF "nominatedById" ON "Nomination"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('nominatedById');
CREATE TRIGGER "EligibilityCheck_registrar_tenant"
  BEFORE INSERT OR UPDATE OF "checkedById" ON "EligibilityCheck"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('checkedById');
CREATE TRIGGER "Assessment_assessor_tenant"
  BEFORE INSERT OR UPDATE OF "assessorId" ON "Assessment"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('assessorId');
CREATE TRIGGER "Recusal_selector_tenant"
  BEFORE INSERT OR UPDATE OF "selectorId" ON "Recusal"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('selectorId');
CREATE TRIGGER "Selection_decider_tenant"
  BEFORE INSERT OR UPDATE OF "decidedById" ON "Selection"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('decidedById');
CREATE TRIGGER "Squad_publisher_tenant"
  BEFORE INSERT OR UPDATE OF "publishedById" ON "Squad"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('publishedById');
CREATE TRIGGER "SquadHandover_manager_tenant"
  BEFORE INSERT OR UPDATE OF "managerId" ON "SquadHandover"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('managerId');
CREATE TRIGGER "PersonGuardian_user_tenant"
  BEFORE INSERT OR UPDATE OF "userId" ON "PersonGuardian"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('userId');
