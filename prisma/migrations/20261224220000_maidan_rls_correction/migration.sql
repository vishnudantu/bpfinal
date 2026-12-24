-- -----------------------------------------------------------------------------
-- MAIDAN OS RLS correction: enforce tenant isolation on AdminInvitation and
-- ProvisioningJob. These tables were created in migrations 20261224193834 and
-- 20261224205708 without the tenant_isolation row-level security policy. This
-- migration adds it.
--
-- Idempotent: safe to run on a database where the policies were applied manually.
--
-- PasswordResetToken is an account-auth table (no tenantId) and is deliberately
-- NOT given a tenant policy — it is reached only through the account the token
-- belongs to and the platform scope, never a tenant session.
-- -----------------------------------------------------------------------------

ALTER TABLE "AdminInvitation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AdminInvitation" FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "tenant_isolation" ON "AdminInvitation"
    USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true')
    WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "ProvisioningJob" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProvisioningJob" FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "tenant_isolation" ON "ProvisioningJob"
    USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true')
    WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform', true) = 'true');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
