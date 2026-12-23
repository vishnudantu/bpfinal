-- CreateTable
CREATE TABLE "Competition" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "gender" TEXT,
    "category" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Competition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Edition" (
    "id" TEXT NOT NULL,
    "competitionId" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "playingConditionsVersion" TEXT,
    "entryDeadline" TIMESTAMP(3),
    "startsOn" TIMESTAMP(3),
    "endsOn" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Edition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Team" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT,
    "homeGround" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Team_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamEntry" (
    "id" TEXT NOT NULL,
    "editionId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REGISTERED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "TeamEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Fixture" (
    "id" TEXT NOT NULL,
    "editionId" TEXT NOT NULL,
    "homeTeamId" TEXT,
    "awayTeamId" TEXT,
    "matchId" TEXT,
    "round" TEXT,
    "scheduledOn" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Fixture_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Competition_tenantId_category_idx" ON "Competition"("tenantId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "Competition_tenantId_code_key" ON "Competition"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Competition_tenantId_id_key" ON "Competition"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Edition_tenantId_seasonId_idx" ON "Edition"("tenantId", "seasonId");

-- CreateIndex
CREATE UNIQUE INDEX "Edition_tenantId_competitionId_label_key" ON "Edition"("tenantId", "competitionId", "label");

-- CreateIndex
CREATE UNIQUE INDEX "Edition_tenantId_id_key" ON "Edition"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Team_tenantId_kind_idx" ON "Team"("tenantId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "Team_tenantId_code_key" ON "Team"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Team_tenantId_id_key" ON "Team"("tenantId", "id");

-- CreateIndex
CREATE INDEX "TeamEntry_tenantId_editionId_idx" ON "TeamEntry"("tenantId", "editionId");

-- CreateIndex
CREATE UNIQUE INDEX "TeamEntry_tenantId_editionId_teamId_key" ON "TeamEntry"("tenantId", "editionId", "teamId");

-- CreateIndex
CREATE UNIQUE INDEX "TeamEntry_tenantId_id_key" ON "TeamEntry"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Fixture_tenantId_editionId_idx" ON "Fixture"("tenantId", "editionId");

-- CreateIndex
CREATE INDEX "Fixture_tenantId_matchId_idx" ON "Fixture"("tenantId", "matchId");

-- CreateIndex
CREATE UNIQUE INDEX "Fixture_tenantId_id_key" ON "Fixture"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "Competition" ADD CONSTRAINT "Competition_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Edition" ADD CONSTRAINT "Edition_tenantId_competitionId_fkey" FOREIGN KEY ("tenantId", "competitionId") REFERENCES "Competition"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Edition" ADD CONSTRAINT "Edition_tenantId_seasonId_fkey" FOREIGN KEY ("tenantId", "seasonId") REFERENCES "Season"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Edition" ADD CONSTRAINT "Edition_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Team" ADD CONSTRAINT "Team_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamEntry" ADD CONSTRAINT "TeamEntry_tenantId_editionId_fkey" FOREIGN KEY ("tenantId", "editionId") REFERENCES "Edition"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamEntry" ADD CONSTRAINT "TeamEntry_tenantId_teamId_fkey" FOREIGN KEY ("tenantId", "teamId") REFERENCES "Team"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamEntry" ADD CONSTRAINT "TeamEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fixture" ADD CONSTRAINT "Fixture_tenantId_editionId_fkey" FOREIGN KEY ("tenantId", "editionId") REFERENCES "Edition"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fixture" ADD CONSTRAINT "Fixture_tenantId_homeTeamId_fkey" FOREIGN KEY ("tenantId", "homeTeamId") REFERENCES "Team"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fixture" ADD CONSTRAINT "Fixture_tenantId_awayTeamId_fkey" FOREIGN KEY ("tenantId", "awayTeamId") REFERENCES "Team"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fixture" ADD CONSTRAINT "Fixture_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- MAIDAN OS competitions: isolation for the tables added above. Same contract as
-- 20261223010002_tenant_rls. No user columns here, so only RLS is needed.
-- -----------------------------------------------------------------------------

ALTER TABLE "Competition" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Edition" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Team" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TeamEntry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Fixture" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "Competition" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Edition" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Team" FORCE ROW LEVEL SECURITY;
ALTER TABLE "TeamEntry" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Fixture" FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_isolation" ON "Competition" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Edition" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Team" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "TeamEntry" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "Fixture" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
