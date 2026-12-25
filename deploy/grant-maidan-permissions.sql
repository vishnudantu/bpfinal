-- Add the MAIDAN OS permissions that prisma/seed.ts defines but production never received.
--
-- Why this exists rather than running the seed: the seed is idempotent for permissions, but it
-- also upserts demonstration matches, venues, organisations, requesters and a super-admin
-- account. Running it against production would plant demonstration data. This applies only the
-- permission rows and their grants.
--
-- The symptom it fixes: the sidebar hides every MAIDAN entry, because each is gated on a
-- permission that does not exist in the Permission table, so no role can hold it.
--
-- Additive and idempotent — inserts nothing that is already there, deletes nothing, and touches
-- no existing row beyond the ON CONFLICT refresh of the permission's own labels.
--
--   docker exec -i <postgres-container> psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" < grant-maidan-permissions.sql

BEGIN;

INSERT INTO "Permission" (id, key, "displayName", description, category, "createdAt")
VALUES
  (gen_random_uuid()::text, 'person:read',        'Read People',        'View person records (players, officials)',        'Selection',    now()),
  (gen_random_uuid()::text, 'person:write',       'Write People',       'Create and modify person records',               'Selection',    now()),
  (gen_random_uuid()::text, 'selection:read',     'Read Selection',     'View seasons, nominations, assessments and squads', 'Selection',  now()),
  (gen_random_uuid()::text, 'selection:write',    'Write Selection',    'Record nominations, eligibility and assessments',  'Selection',    now()),
  (gen_random_uuid()::text, 'selection:decide',   'Decide Selection',   'Sign selections and publish squad revisions',      'Selection',    now()),
  (gen_random_uuid()::text, 'org:read',           'Read Organisation',  'View organisation units, positions, grants and affiliations', 'Organisation', now()),
  (gen_random_uuid()::text, 'org:write',          'Write Organisation', 'Create and modify organisation units, positions, grants and affiliations', 'Organisation', now())
ON CONFLICT ("key") DO UPDATE SET
  "displayName" = EXCLUDED."displayName",
  "description" = EXCLUDED."description",
  "category"    = EXCLUDED."category";

-- Granted to the two roles that administer a tenant end to end. The seed grants these to
-- MATCH_ADMIN; SUPER_ADMIN is added because a platform administrator who cannot see the modules
-- cannot support a tenant that uses them.
INSERT INTO "RolePermission" ("roleId", "permissionId", "createdAt")
SELECT r.id, p.id, now()
FROM "Role" r
CROSS JOIN "Permission" p
WHERE r.name IN ('MATCH_ADMIN', 'SUPER_ADMIN')
  AND p.key IN ('person:read', 'person:write', 'selection:read', 'selection:write',
                'selection:decide', 'org:read', 'org:write')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

COMMIT;

-- What changed, so the operator can see it without a second query.
SELECT r.name AS role, count(*) AS maidan_permissions
FROM "RolePermission" rp
JOIN "Role" r ON r.id = rp."roleId"
JOIN "Permission" p ON p.id = rp."permissionId"
WHERE p.key IN ('person:read', 'person:write', 'selection:read', 'selection:write',
                'selection:decide', 'org:read', 'org:write')
GROUP BY r.name
ORDER BY r.name;