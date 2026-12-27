-- Split the cricket identity off the human.
--
-- "Person" held battingHand, bowlingStyle, playingRoles and homeDistrict directly, so every human
-- in the system — including an administrator who had never held a bat — carried a player's
-- attributes. Those now live on PlayerProfile, which exists only for people who play.
--
-- Order matters and is not negotiable:
--   1. create the table
--   2. copy the existing cricket data across, while the columns still exist to copy from
--   3. drop the columns
--   4. enable RLS
--
-- RLS comes last deliberately. The copy sets no session tenant, so a forced policy would refuse
-- every row before it was written; enabling it afterwards gives the same guarantee going forward
-- without silently discarding the history it is meant to protect.

-- 1. Create ------------------------------------------------------------------
CREATE TABLE "PlayerProfile" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "battingHand" TEXT,
    "bowlingStyle" TEXT,
    "playingRoles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "homeDistrict" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "PlayerProfile_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PlayerProfile_tenantId_homeDistrict_idx" ON "PlayerProfile"("tenantId", "homeDistrict");
CREATE UNIQUE INDEX "PlayerProfile_tenantId_personId_key" ON "PlayerProfile"("tenantId", "personId");
CREATE UNIQUE INDEX "PlayerProfile_tenantId_id_key" ON "PlayerProfile"("tenantId", "id");

ALTER TABLE "PlayerProfile" ADD CONSTRAINT "PlayerProfile_tenantId_personId_fkey" FOREIGN KEY ("tenantId", "personId") REFERENCES "Person"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlayerProfile" ADD CONSTRAINT "PlayerProfile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2. Carry the existing data across -----------------------------------------
-- Only people who actually have something to carry. A person with no batting hand, no bowling
-- style, no district and no playing roles gets no profile: that is precisely the administrator
-- this change exists to stop treating as a player.
INSERT INTO "PlayerProfile"
    ("id", "personId", "battingHand", "bowlingStyle", "playingRoles", "homeDistrict", "tenantId", "createdAt", "updatedAt")
SELECT
    'pp-' || p."id",
    p."id",
    p."battingHand",
    p."bowlingStyle",
    p."playingRoles",
    p."homeDistrict",
    p."tenantId",
    now(),
    now()
FROM "Person" p
WHERE p."battingHand" IS NOT NULL
   OR p."bowlingStyle" IS NOT NULL
   OR p."homeDistrict" IS NOT NULL
   OR coalesce(array_length(p."playingRoles", 1), 0) > 0;

-- 3. Drop the columns now that the data has moved ----------------------------
ALTER TABLE "Person" DROP COLUMN "battingHand",
DROP COLUMN "bowlingStyle",
DROP COLUMN "homeDistrict",
DROP COLUMN "playingRoles";

-- 4. RLS ---------------------------------------------------------------------
ALTER TABLE "PlayerProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlayerProfile" FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY tenant_isolation ON "PlayerProfile"
    USING ("tenantId" = current_setting('app.tenant_id', true)::text OR current_setting('app.is_platform', true)::boolean = true)
    WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::text);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- The application connects as btp_app_role, not as the owner of these tables, so it needs the
-- privileges explicitly. Default privileges cover tables created after the grants migration; this
-- states it directly so the table is reachable even if that migration has not run on this database.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app_role') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "PlayerProfile" TO btp_app_role;
  END IF;
END $$;