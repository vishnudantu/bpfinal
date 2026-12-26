-- CreateTable
CREATE TABLE "Meeting" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "reference" TEXT,
    "heldOn" TIMESTAMP(3),
    "venue" TEXT,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "chairNote" TEXT,
    "minutes" TEXT,
    "adoptedOn" TIMESTAMP(3),
    "uncertainty" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orgUnitId" TEXT,

    CONSTRAINT "Meeting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgendaItem" (
    "id" TEXT NOT NULL,
    "meetingId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'FOR_DISCUSSION',
    "matter" TEXT,
    "carriedFromId" TEXT,
    "outcome" TEXT NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "AgendaItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MeetingDecision" (
    "id" TEXT NOT NULL,
    "meetingId" TEXT NOT NULL,
    "agendaItemId" TEXT,
    "resolution" TEXT NOT NULL,
    "disposition" TEXT NOT NULL,
    "conditions" TEXT,
    "resolutionReference" TEXT,
    "takenOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "MeetingDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MeetingAction" (
    "id" TEXT NOT NULL,
    "meetingId" TEXT NOT NULL,
    "decisionId" TEXT,
    "title" TEXT NOT NULL,
    "ownerId" TEXT,
    "dueOn" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "closureNote" TEXT,
    "closedOn" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "MeetingAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MeetingAttendance" (
    "id" TEXT NOT NULL,
    "meetingId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "capacity" TEXT NOT NULL DEFAULT 'MEMBER',
    "attendance" TEXT NOT NULL DEFAULT 'PRESENT',
    "conflictDeclared" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "MeetingAttendance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Meeting_tenantId_kind_idx" ON "Meeting"("tenantId", "kind");

-- CreateIndex
CREATE INDEX "Meeting_tenantId_status_idx" ON "Meeting"("tenantId", "status");

-- CreateIndex
CREATE INDEX "Meeting_tenantId_heldOn_idx" ON "Meeting"("tenantId", "heldOn");

-- CreateIndex
CREATE UNIQUE INDEX "Meeting_tenantId_reference_key" ON "Meeting"("tenantId", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "Meeting_tenantId_id_key" ON "Meeting"("tenantId", "id");

-- CreateIndex
CREATE INDEX "AgendaItem_tenantId_meetingId_idx" ON "AgendaItem"("tenantId", "meetingId");

-- CreateIndex
CREATE UNIQUE INDEX "AgendaItem_tenantId_meetingId_position_key" ON "AgendaItem"("tenantId", "meetingId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "AgendaItem_tenantId_id_key" ON "AgendaItem"("tenantId", "id");

-- CreateIndex
CREATE INDEX "MeetingDecision_tenantId_meetingId_idx" ON "MeetingDecision"("tenantId", "meetingId");

-- CreateIndex
CREATE INDEX "MeetingDecision_tenantId_disposition_idx" ON "MeetingDecision"("tenantId", "disposition");

-- CreateIndex
CREATE UNIQUE INDEX "MeetingDecision_tenantId_id_key" ON "MeetingDecision"("tenantId", "id");

-- CreateIndex
CREATE INDEX "MeetingAction_tenantId_status_idx" ON "MeetingAction"("tenantId", "status");

-- CreateIndex
CREATE INDEX "MeetingAction_tenantId_dueOn_idx" ON "MeetingAction"("tenantId", "dueOn");

-- CreateIndex
CREATE INDEX "MeetingAction_tenantId_ownerId_idx" ON "MeetingAction"("tenantId", "ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "MeetingAction_tenantId_id_key" ON "MeetingAction"("tenantId", "id");

-- CreateIndex
CREATE INDEX "MeetingAttendance_tenantId_meetingId_idx" ON "MeetingAttendance"("tenantId", "meetingId");

-- CreateIndex
CREATE UNIQUE INDEX "MeetingAttendance_tenantId_meetingId_personId_key" ON "MeetingAttendance"("tenantId", "meetingId", "personId");

-- CreateIndex
CREATE UNIQUE INDEX "MeetingAttendance_tenantId_id_key" ON "MeetingAttendance"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_tenantId_orgUnitId_fkey" FOREIGN KEY ("tenantId", "orgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgendaItem" ADD CONSTRAINT "AgendaItem_tenantId_meetingId_fkey" FOREIGN KEY ("tenantId", "meetingId") REFERENCES "Meeting"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgendaItem" ADD CONSTRAINT "AgendaItem_tenantId_carriedFromId_fkey" FOREIGN KEY ("tenantId", "carriedFromId") REFERENCES "AgendaItem"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgendaItem" ADD CONSTRAINT "AgendaItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingDecision" ADD CONSTRAINT "MeetingDecision_tenantId_meetingId_fkey" FOREIGN KEY ("tenantId", "meetingId") REFERENCES "Meeting"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingDecision" ADD CONSTRAINT "MeetingDecision_tenantId_agendaItemId_fkey" FOREIGN KEY ("tenantId", "agendaItemId") REFERENCES "AgendaItem"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingDecision" ADD CONSTRAINT "MeetingDecision_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAction" ADD CONSTRAINT "MeetingAction_tenantId_meetingId_fkey" FOREIGN KEY ("tenantId", "meetingId") REFERENCES "Meeting"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAction" ADD CONSTRAINT "MeetingAction_tenantId_decisionId_fkey" FOREIGN KEY ("tenantId", "decisionId") REFERENCES "MeetingDecision"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAction" ADD CONSTRAINT "MeetingAction_tenantId_ownerId_fkey" FOREIGN KEY ("tenantId", "ownerId") REFERENCES "Person"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAction" ADD CONSTRAINT "MeetingAction_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAttendance" ADD CONSTRAINT "MeetingAttendance_tenantId_meetingId_fkey" FOREIGN KEY ("tenantId", "meetingId") REFERENCES "Meeting"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAttendance" ADD CONSTRAINT "MeetingAttendance_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAttendance" ADD CONSTRAINT "MeetingAttendance_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey


-- Row-level security. ENABLE without FORCE leaves the table owner exempt, so both are
-- applied. Each policy tolerates a duplicate so a partially-applied migration can re-run.
ALTER TABLE "Meeting" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Meeting" FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY tenant_isolation ON "Meeting"
    USING ("tenantId" = current_setting('app.tenant_id', true)::text OR current_setting('app.is_platform', true)::boolean = true)
    WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::text);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE "AgendaItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgendaItem" FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY tenant_isolation ON "AgendaItem"
    USING ("tenantId" = current_setting('app.tenant_id', true)::text OR current_setting('app.is_platform', true)::boolean = true)
    WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::text);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE "MeetingDecision" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MeetingDecision" FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY tenant_isolation ON "MeetingDecision"
    USING ("tenantId" = current_setting('app.tenant_id', true)::text OR current_setting('app.is_platform', true)::boolean = true)
    WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::text);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE "MeetingAction" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MeetingAction" FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY tenant_isolation ON "MeetingAction"
    USING ("tenantId" = current_setting('app.tenant_id', true)::text OR current_setting('app.is_platform', true)::boolean = true)
    WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::text);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE "MeetingAttendance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MeetingAttendance" FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY tenant_isolation ON "MeetingAttendance"
    USING ("tenantId" = current_setting('app.tenant_id', true)::text OR current_setting('app.is_platform', true)::boolean = true)
    WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::text);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
