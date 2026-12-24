-- CreateTable
CREATE TABLE "AcademyCohort" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "orgUnitId" TEXT,
    "seasonId" TEXT NOT NULL,
    "headCoachId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "AcademyCohort_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CohortMember" (
    "id" TEXT NOT NULL,
    "cohortId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "joinedOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releaseReason" TEXT,
    "endedOn" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "CohortMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NetSession" (
    "id" TEXT NOT NULL,
    "cohortId" TEXT NOT NULL,
    "coachId" TEXT NOT NULL,
    "title" TEXT,
    "scheduledOn" TIMESTAMP(3) NOT NULL,
    "venue" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "NetSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SessionAttendance" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PRESENT',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "SessionAttendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SkillBaseline" (
    "id" TEXT NOT NULL,
    "cohortId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "baseline" JSONB,
    "recordedById" TEXT NOT NULL,
    "recordedOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "SkillBaseline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DevelopmentPlan" (
    "id" TEXT NOT NULL,
    "cohortId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "goals" JSONB,
    "reviewDate" TIMESTAMP(3),
    "scholarship" JSONB,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "DevelopmentPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DevelopmentReview" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "reviewedById" TEXT NOT NULL,
    "disposition" TEXT NOT NULL,
    "progress" JSONB,
    "reason" TEXT,
    "reviewedOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "DevelopmentReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AcademyCohort_tenantId_seasonId_idx" ON "AcademyCohort"("tenantId", "seasonId");

-- CreateIndex
CREATE INDEX "AcademyCohort_tenantId_orgUnitId_idx" ON "AcademyCohort"("tenantId", "orgUnitId");

-- CreateIndex
CREATE UNIQUE INDEX "AcademyCohort_tenantId_code_key" ON "AcademyCohort"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "AcademyCohort_tenantId_id_key" ON "AcademyCohort"("tenantId", "id");

-- CreateIndex
CREATE INDEX "CohortMember_tenantId_personId_idx" ON "CohortMember"("tenantId", "personId");

-- CreateIndex
CREATE UNIQUE INDEX "CohortMember_tenantId_cohortId_personId_key" ON "CohortMember"("tenantId", "cohortId", "personId");

-- CreateIndex
CREATE UNIQUE INDEX "CohortMember_tenantId_id_key" ON "CohortMember"("tenantId", "id");

-- CreateIndex
CREATE INDEX "NetSession_tenantId_cohortId_scheduledOn_idx" ON "NetSession"("tenantId", "cohortId", "scheduledOn");

-- CreateIndex
CREATE INDEX "NetSession_tenantId_coachId_idx" ON "NetSession"("tenantId", "coachId");

-- CreateIndex
CREATE UNIQUE INDEX "NetSession_tenantId_id_key" ON "NetSession"("tenantId", "id");

-- CreateIndex
CREATE INDEX "SessionAttendance_tenantId_personId_idx" ON "SessionAttendance"("tenantId", "personId");

-- CreateIndex
CREATE UNIQUE INDEX "SessionAttendance_tenantId_sessionId_personId_key" ON "SessionAttendance"("tenantId", "sessionId", "personId");

-- CreateIndex
CREATE UNIQUE INDEX "SessionAttendance_tenantId_id_key" ON "SessionAttendance"("tenantId", "id");

-- CreateIndex
CREATE INDEX "SkillBaseline_tenantId_cohortId_personId_recordedOn_idx" ON "SkillBaseline"("tenantId", "cohortId", "personId", "recordedOn");

-- CreateIndex
CREATE UNIQUE INDEX "SkillBaseline_tenantId_id_key" ON "SkillBaseline"("tenantId", "id");

-- CreateIndex
CREATE INDEX "DevelopmentPlan_tenantId_cohortId_personId_idx" ON "DevelopmentPlan"("tenantId", "cohortId", "personId");

-- CreateIndex
CREATE UNIQUE INDEX "DevelopmentPlan_tenantId_id_key" ON "DevelopmentPlan"("tenantId", "id");

-- CreateIndex
CREATE INDEX "DevelopmentReview_tenantId_planId_reviewedOn_idx" ON "DevelopmentReview"("tenantId", "planId", "reviewedOn");

-- CreateIndex
CREATE UNIQUE INDEX "DevelopmentReview_tenantId_id_key" ON "DevelopmentReview"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "AcademyCohort" ADD CONSTRAINT "AcademyCohort_tenantId_orgUnitId_fkey" FOREIGN KEY ("tenantId", "orgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademyCohort" ADD CONSTRAINT "AcademyCohort_tenantId_seasonId_fkey" FOREIGN KEY ("tenantId", "seasonId") REFERENCES "Season"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademyCohort" ADD CONSTRAINT "AcademyCohort_tenantId_headCoachId_fkey" FOREIGN KEY ("tenantId", "headCoachId") REFERENCES "Official"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademyCohort" ADD CONSTRAINT "AcademyCohort_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CohortMember" ADD CONSTRAINT "CohortMember_tenantId_cohortId_fkey" FOREIGN KEY ("tenantId", "cohortId") REFERENCES "AcademyCohort"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CohortMember" ADD CONSTRAINT "CohortMember_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CohortMember" ADD CONSTRAINT "CohortMember_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NetSession" ADD CONSTRAINT "NetSession_tenantId_cohortId_fkey" FOREIGN KEY ("tenantId", "cohortId") REFERENCES "AcademyCohort"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NetSession" ADD CONSTRAINT "NetSession_tenantId_coachId_fkey" FOREIGN KEY ("tenantId", "coachId") REFERENCES "Official"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NetSession" ADD CONSTRAINT "NetSession_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionAttendance" ADD CONSTRAINT "SessionAttendance_tenantId_sessionId_fkey" FOREIGN KEY ("tenantId", "sessionId") REFERENCES "NetSession"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionAttendance" ADD CONSTRAINT "SessionAttendance_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionAttendance" ADD CONSTRAINT "SessionAttendance_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkillBaseline" ADD CONSTRAINT "SkillBaseline_tenantId_cohortId_fkey" FOREIGN KEY ("tenantId", "cohortId") REFERENCES "AcademyCohort"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkillBaseline" ADD CONSTRAINT "SkillBaseline_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkillBaseline" ADD CONSTRAINT "SkillBaseline_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkillBaseline" ADD CONSTRAINT "SkillBaseline_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentPlan" ADD CONSTRAINT "DevelopmentPlan_tenantId_cohortId_fkey" FOREIGN KEY ("tenantId", "cohortId") REFERENCES "AcademyCohort"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentPlan" ADD CONSTRAINT "DevelopmentPlan_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentPlan" ADD CONSTRAINT "DevelopmentPlan_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentPlan" ADD CONSTRAINT "DevelopmentPlan_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentReview" ADD CONSTRAINT "DevelopmentReview_tenantId_planId_fkey" FOREIGN KEY ("tenantId", "planId") REFERENCES "DevelopmentPlan"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentReview" ADD CONSTRAINT "DevelopmentReview_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentReview" ADD CONSTRAINT "DevelopmentReview_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- -----------------------------------------------------------------------------
-- MAIDAN OS academies and development: isolation for the seven tables added above.
-- Same contract as 20261223010002_tenant_rls. Three tables name a user
-- (SkillBaseline.recordedById, DevelopmentPlan.createdById, DevelopmentReview.reviewedById),
-- so those three also carry the user-naming trigger; the other four carry tenantId but no
-- user column, so row-level security alone applies.
-- -----------------------------------------------------------------------------

ALTER TABLE "AcademyCohort" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CohortMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NetSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SessionAttendance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SkillBaseline" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DevelopmentPlan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DevelopmentReview" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "AcademyCohort" FORCE ROW LEVEL SECURITY;
ALTER TABLE "CohortMember" FORCE ROW LEVEL SECURITY;
ALTER TABLE "NetSession" FORCE ROW LEVEL SECURITY;
ALTER TABLE "SessionAttendance" FORCE ROW LEVEL SECURITY;
ALTER TABLE "SkillBaseline" FORCE ROW LEVEL SECURITY;
ALTER TABLE "DevelopmentPlan" FORCE ROW LEVEL SECURITY;
ALTER TABLE "DevelopmentReview" FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_isolation" ON "AcademyCohort" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "CohortMember" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "NetSession" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "SessionAttendance" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "SkillBaseline" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "DevelopmentPlan" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "DevelopmentReview" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');

-- User-naming guards: a named user must belong to the same tenant as the row.
CREATE TRIGGER "SkillBaseline_recorder_tenant"
  BEFORE INSERT OR UPDATE OF "recordedById" ON "SkillBaseline"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('recordedById');
CREATE TRIGGER "DevelopmentPlan_creator_tenant"
  BEFORE INSERT OR UPDATE OF "createdById" ON "DevelopmentPlan"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('createdById');
CREATE TRIGGER "DevelopmentReview_reviewer_tenant"
  BEFORE INSERT OR UPDATE OF "reviewedById" ON "DevelopmentReview"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('reviewedById');
