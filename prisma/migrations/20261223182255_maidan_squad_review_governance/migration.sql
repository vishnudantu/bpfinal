-- CreateTable
CREATE TABLE "ReviewQuestion" (
    "id" TEXT NOT NULL,
    "squadId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "alternativePersonId" TEXT,
    "issue" TEXT NOT NULL,
    "evidence" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "dueDate" TIMESTAMP(3),
    "raisedById" TEXT NOT NULL,
    "raisedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "ReviewQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewResponse" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "answer" TEXT,
    "disposition" TEXT NOT NULL,
    "evidence" JSONB,
    "respondedById" TEXT NOT NULL,
    "respondedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "ReviewResponse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReviewQuestion_tenantId_squadId_idx" ON "ReviewQuestion"("tenantId", "squadId");

-- CreateIndex
CREATE INDEX "ReviewQuestion_tenantId_status_idx" ON "ReviewQuestion"("tenantId", "status");

-- CreateIndex
CREATE INDEX "ReviewQuestion_tenantId_personId_idx" ON "ReviewQuestion"("tenantId", "personId");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewQuestion_tenantId_id_key" ON "ReviewQuestion"("tenantId", "id");

-- CreateIndex
CREATE INDEX "ReviewResponse_tenantId_questionId_respondedAt_idx" ON "ReviewResponse"("tenantId", "questionId", "respondedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewResponse_tenantId_id_key" ON "ReviewResponse"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "ReviewQuestion" ADD CONSTRAINT "ReviewQuestion_tenantId_squadId_fkey" FOREIGN KEY ("tenantId", "squadId") REFERENCES "Squad"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewQuestion" ADD CONSTRAINT "ReviewQuestion_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewQuestion" ADD CONSTRAINT "ReviewQuestion_tenantId_alternativePersonId_fkey" FOREIGN KEY ("tenantId", "alternativePersonId") REFERENCES "Person"("tenantId", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewQuestion" ADD CONSTRAINT "ReviewQuestion_raisedById_fkey" FOREIGN KEY ("raisedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewQuestion" ADD CONSTRAINT "ReviewQuestion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewResponse" ADD CONSTRAINT "ReviewResponse_tenantId_questionId_fkey" FOREIGN KEY ("tenantId", "questionId") REFERENCES "ReviewQuestion"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewResponse" ADD CONSTRAINT "ReviewResponse_respondedById_fkey" FOREIGN KEY ("respondedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewResponse" ADD CONSTRAINT "ReviewResponse_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- MAIDAN OS squad review governance: isolation for the tables added above.
-- Same contract as 20261223010002_tenant_rls. Both tables carry user columns
-- (raisedById, respondedById), so both get the user-naming trigger.
-- -----------------------------------------------------------------------------

ALTER TABLE "ReviewQuestion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ReviewResponse" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "ReviewQuestion" FORCE ROW LEVEL SECURITY;
ALTER TABLE "ReviewResponse" FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_isolation" ON "ReviewQuestion" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
CREATE POLICY "tenant_isolation" ON "ReviewResponse" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');

CREATE TRIGGER "ReviewQuestion_raiser_tenant"
  BEFORE INSERT OR UPDATE OF "raisedById" ON "ReviewQuestion"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('raisedById');
CREATE TRIGGER "ReviewResponse_responder_tenant"
  BEFORE INSERT OR UPDATE OF "respondedById" ON "ReviewResponse"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('respondedById');
