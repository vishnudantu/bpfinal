-- CreateTable
CREATE TABLE "EFile" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "custodianId" TEXT,
    "currentDesk" TEXT,
    "receivedOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueOn" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "decision" TEXT,
    "decidedOn" TIMESTAMP(3),
    "classification" TEXT NOT NULL DEFAULT 'INTERNAL',
    "subjectType" TEXT,
    "subjectId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "EFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EFileNote" (
    "id" TEXT NOT NULL,
    "efileId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "noteType" TEXT NOT NULL DEFAULT 'NOTE',
    "content" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "correctsNoteId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "EFileNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EFileMovement" (
    "id" TEXT NOT NULL,
    "efileId" TEXT NOT NULL,
    "fromDesk" TEXT,
    "fromCustodianId" TEXT,
    "toDesk" TEXT,
    "toCustodianId" TEXT,
    "movedById" TEXT NOT NULL,
    "reason" TEXT,
    "statusChange" TEXT,
    "movedOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "EFileMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EFile_tenantId_status_idx" ON "EFile"("tenantId", "status");

-- CreateIndex
CREATE INDEX "EFile_tenantId_custodianId_idx" ON "EFile"("tenantId", "custodianId");

-- CreateIndex
CREATE INDEX "EFile_tenantId_category_idx" ON "EFile"("tenantId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "EFile_tenantId_number_key" ON "EFile"("tenantId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "EFile_tenantId_id_key" ON "EFile"("tenantId", "id");

-- CreateIndex
CREATE INDEX "EFileNote_tenantId_efileId_idx" ON "EFileNote"("tenantId", "efileId");

-- CreateIndex
CREATE UNIQUE INDEX "EFileNote_tenantId_efileId_number_key" ON "EFileNote"("tenantId", "efileId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "EFileNote_tenantId_id_key" ON "EFileNote"("tenantId", "id");

-- CreateIndex
CREATE INDEX "EFileMovement_tenantId_efileId_movedOn_idx" ON "EFileMovement"("tenantId", "efileId", "movedOn");

-- CreateIndex
CREATE UNIQUE INDEX "EFileMovement_tenantId_id_key" ON "EFileMovement"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "EFile" ADD CONSTRAINT "EFile_custodianId_fkey" FOREIGN KEY ("custodianId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EFile" ADD CONSTRAINT "EFile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EFileNote" ADD CONSTRAINT "EFileNote_tenantId_efileId_fkey" FOREIGN KEY ("tenantId", "efileId") REFERENCES "EFile"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EFileNote" ADD CONSTRAINT "EFileNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EFileNote" ADD CONSTRAINT "EFileNote_tenantId_correctsNoteId_fkey" FOREIGN KEY ("tenantId", "correctsNoteId") REFERENCES "EFileNote"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EFileNote" ADD CONSTRAINT "EFileNote_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EFileMovement" ADD CONSTRAINT "EFileMovement_tenantId_efileId_fkey" FOREIGN KEY ("tenantId", "efileId") REFERENCES "EFile"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EFileMovement" ADD CONSTRAINT "EFileMovement_movedById_fkey" FOREIGN KEY ("movedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EFileMovement" ADD CONSTRAINT "EFileMovement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- -----------------------------------------------------------------------------
-- MAIDAN OS eFile module (Release 4, D10-D12): row-level security for tenant isolation.
-- All three tables carry tenantId and are tenant-owned.
-- -----------------------------------------------------------------------------

ALTER TABLE "EFile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EFile" FORCE ROW LEVEL SECURITY;

ALTER TABLE "EFileNote" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EFileNote" FORCE ROW LEVEL SECURITY;

ALTER TABLE "EFileMovement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EFileMovement" FORCE ROW LEVEL SECURITY;

-- EFile: tenant isolation policy
CREATE POLICY tenant_isolation ON "EFile"
  USING ("tenantId" = current_setting('app.tenant_id', true)::text OR current_setting('app.is_platform', true)::boolean = true)
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::text);

-- EFileNote: tenant isolation policy
CREATE POLICY tenant_isolation ON "EFileNote"
  USING ("tenantId" = current_setting('app.tenant_id', true)::text OR current_setting('app.is_platform', true)::boolean = true)
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::text);

-- EFileMovement: tenant isolation policy
CREATE POLICY tenant_isolation ON "EFileMovement"
  USING ("tenantId" = current_setting('app.tenant_id', true)::text OR current_setting('app.is_platform', true)::boolean = true)
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::text);
