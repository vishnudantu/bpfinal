-- CreateTable
CREATE TABLE "RegistrationAction" (
    "id" TEXT NOT NULL,
    "registrationId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "disposition" TEXT NOT NULL DEFAULT 'GRANTED',
    "reason" TEXT,
    "actedById" TEXT NOT NULL,
    "actedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reference" TEXT,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "RegistrationAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RegistrationAction_tenantId_registrationId_actedAt_idx" ON "RegistrationAction"("tenantId", "registrationId", "actedAt");

-- CreateIndex
CREATE INDEX "RegistrationAction_tenantId_action_idx" ON "RegistrationAction"("tenantId", "action");

-- CreateIndex
CREATE UNIQUE INDEX "RegistrationAction_tenantId_id_key" ON "RegistrationAction"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "RegistrationAction" ADD CONSTRAINT "RegistrationAction_tenantId_registrationId_fkey" FOREIGN KEY ("tenantId", "registrationId") REFERENCES "PlayerRegistration"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationAction" ADD CONSTRAINT "RegistrationAction_actedById_fkey" FOREIGN KEY ("actedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationAction" ADD CONSTRAINT "RegistrationAction_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- MAIDAN OS registration actions: isolation for the table added above.
-- Same contract as 20261223010002_tenant_rls. Carries a user column (actedById),
-- so it gets the user-naming trigger.
-- -----------------------------------------------------------------------------

ALTER TABLE "RegistrationAction" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RegistrationAction" FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_isolation" ON "RegistrationAction" USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');

CREATE TRIGGER "RegistrationAction_actor_tenant"
  BEFORE INSERT OR UPDATE OF "actedById" ON "RegistrationAction"
  FOR EACH ROW EXECUTE FUNCTION "maidan_user_in_tenant"('actedById');
