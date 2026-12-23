-- CreateTable
CREATE TABLE "Scorecard" (
    "id" TEXT NOT NULL,
    "fixtureId" TEXT,
    "teamId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'SCORER',
    "externalId" TEXT,
    "format" TEXT NOT NULL,
    "opposition" TEXT,
    "venue" TEXT,
    "playedOn" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "signedOffById" TEXT,
    "signedOffAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "Scorecard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BattingLine" (
    "id" TEXT NOT NULL,
    "scorecardId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "inningsNumber" INTEGER NOT NULL DEFAULT 1,
    "battingStatus" TEXT NOT NULL DEFAULT 'OUT',
    "runs" INTEGER NOT NULL DEFAULT 0,
    "ballsFaced" INTEGER NOT NULL DEFAULT 0,
    "fours" INTEGER NOT NULL DEFAULT 0,
    "sixes" INTEGER NOT NULL DEFAULT 0,
    "position" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "BattingLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BowlingLine" (
    "id" TEXT NOT NULL,
    "scorecardId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "inningsNumber" INTEGER NOT NULL DEFAULT 1,
    "legalBalls" INTEGER NOT NULL DEFAULT 0,
    "runsConceded" INTEGER NOT NULL DEFAULT 0,
    "wickets" INTEGER NOT NULL DEFAULT 0,
    "maidens" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "BowlingLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FieldingLine" (
    "id" TEXT NOT NULL,
    "scorecardId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "inningsNumber" INTEGER NOT NULL DEFAULT 1,
    "catches" INTEGER NOT NULL DEFAULT 0,
    "stumpings" INTEGER NOT NULL DEFAULT 0,
    "runOuts" INTEGER NOT NULL DEFAULT 0,
    "byes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "FieldingLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Scorecard_tenantId_fixtureId_idx" ON "Scorecard"("tenantId", "fixtureId");

-- CreateIndex
CREATE INDEX "Scorecard_tenantId_teamId_idx" ON "Scorecard"("tenantId", "teamId");

-- CreateIndex
CREATE INDEX "Scorecard_tenantId_format_playedOn_idx" ON "Scorecard"("tenantId", "format", "playedOn");

-- CreateIndex
CREATE UNIQUE INDEX "Scorecard_tenantId_source_externalId_key" ON "Scorecard"("tenantId", "source", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "Scorecard_tenantId_id_key" ON "Scorecard"("tenantId", "id");

-- CreateIndex
CREATE INDEX "BattingLine_tenantId_personId_scorecardId_idx" ON "BattingLine"("tenantId", "personId", "scorecardId");

-- CreateIndex
CREATE UNIQUE INDEX "BattingLine_tenantId_scorecardId_personId_inningsNumber_key" ON "BattingLine"("tenantId", "scorecardId", "personId", "inningsNumber");

-- CreateIndex
CREATE UNIQUE INDEX "BattingLine_tenantId_id_key" ON "BattingLine"("tenantId", "id");

-- CreateIndex
CREATE INDEX "BowlingLine_tenantId_personId_scorecardId_idx" ON "BowlingLine"("tenantId", "personId", "scorecardId");

-- CreateIndex
CREATE UNIQUE INDEX "BowlingLine_tenantId_scorecardId_personId_inningsNumber_key" ON "BowlingLine"("tenantId", "scorecardId", "personId", "inningsNumber");

-- CreateIndex
CREATE UNIQUE INDEX "BowlingLine_tenantId_id_key" ON "BowlingLine"("tenantId", "id");

-- CreateIndex
CREATE INDEX "FieldingLine_tenantId_personId_scorecardId_idx" ON "FieldingLine"("tenantId", "personId", "scorecardId");

-- CreateIndex
CREATE UNIQUE INDEX "FieldingLine_tenantId_scorecardId_personId_inningsNumber_key" ON "FieldingLine"("tenantId", "scorecardId", "personId", "inningsNumber");

-- CreateIndex
CREATE UNIQUE INDEX "FieldingLine_tenantId_id_key" ON "FieldingLine"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "Scorecard" ADD CONSTRAINT "Scorecard_tenantId_fixtureId_fkey" FOREIGN KEY ("tenantId", "fixtureId") REFERENCES "Fixture"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scorecard" ADD CONSTRAINT "Scorecard_tenantId_teamId_fkey" FOREIGN KEY ("tenantId", "teamId") REFERENCES "Team"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scorecard" ADD CONSTRAINT "Scorecard_signedOffById_fkey" FOREIGN KEY ("signedOffById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scorecard" ADD CONSTRAINT "Scorecard_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BattingLine" ADD CONSTRAINT "BattingLine_tenantId_scorecardId_fkey" FOREIGN KEY ("tenantId", "scorecardId") REFERENCES "Scorecard"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BattingLine" ADD CONSTRAINT "BattingLine_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BattingLine" ADD CONSTRAINT "BattingLine_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BowlingLine" ADD CONSTRAINT "BowlingLine_tenantId_scorecardId_fkey" FOREIGN KEY ("tenantId", "scorecardId") REFERENCES "Scorecard"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BowlingLine" ADD CONSTRAINT "BowlingLine_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BowlingLine" ADD CONSTRAINT "BowlingLine_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldingLine" ADD CONSTRAINT "FieldingLine_tenantId_scorecardId_fkey" FOREIGN KEY ("tenantId", "scorecardId") REFERENCES "Scorecard"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldingLine" ADD CONSTRAINT "FieldingLine_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldingLine" ADD CONSTRAINT "FieldingLine_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- MAIDAN OS cricket performance evidence: isolation for the tables added above.
-- Same contract as 20261223010002_tenant_rls. Only Scorecard carries a user
-- column (signedOffById), so it alone gets the user-naming trigger.
-- -----------------------------------------------------------------------------

ALTER TABLE "Scorecard" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BattingLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BowlingLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FieldingLine" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "Scorecard" FORCE ROW LEVEL SECURITY;
ALTER TABLE "BattingLine" FORCE ROW LEVEL SECURITY;
ALTER TABLE "BowlingLine" FORCE ROW LEVEL SECURITY;
ALTER TABLE "FieldingLine" FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_isolation" ON "Scorecard" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "BattingLine" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "BowlingLine" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "FieldingLine" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');

-- User-naming guard: the scorecard signer must belong to the same tenant as the scorecard.
CREATE TRIGGER "Scorecard_signer_tenant"
  BEFORE INSERT OR UPDATE OF "signedOffById" ON "Scorecard"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('signedOffById');
