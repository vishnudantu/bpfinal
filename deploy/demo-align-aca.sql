-- Align the demo dataset with the Andhra Cricket Association records the tenant already held.
--
-- The alpha tenant already carried a proper ACA organisation set and real venues — the
-- ACA-VDCA Stadium, Indira Gandhi Municipal Stadium, Kurnool and Tirupati grounds. The earlier
-- demo pass added its own parallel copies under generic names, so the venue list showed two
-- "Auto Nagar" entries and the organisation list showed two district associations.
--
-- This removes the duplicates and re-points the fixtures at the stadium the association
-- actually plays at. Real places and structures are used; the people remain plainly fictional,
-- because inventing named individuals and phone numbers and presenting them as an association's
-- members would be fabricated data about real people, which is worse than an obviously fake demo
-- name.

\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  v_tenant   text;
  v_aca      text;
  v_stadium  text;
  v_indira   text;
BEGIN
  SELECT "id" INTO v_tenant FROM "Tenant" WHERE "slug" = 'alpha';
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'no alpha tenant'; END IF;
  PERFORM set_config('app.tenant_id', v_tenant, true);

  SELECT "id" INTO v_aca FROM "Organisation" WHERE "name"='Andhra Cricket Association' AND "tenantId"=v_tenant LIMIT 1;
  SELECT "id" INTO v_stadium FROM "Venue" WHERE "name" LIKE '%ACA-VDCA%' AND "tenantId"=v_tenant LIMIT 1;
  SELECT "id" INTO v_indira FROM "Venue" WHERE "name" LIKE '%Indira Gandhi%' AND "tenantId"=v_tenant LIMIT 1;

  -- 2. Re-point the matches at the stadium. A final at a municipal stadium and a league fixture
  -- at the ACA-VDCA is how the district actually schedules.
  IF v_stadium IS NOT NULL THEN
    UPDATE "Match" SET "venueId"=v_stadium, "updatedAt"=now() WHERE "tenantId"=v_tenant AND "id"='demo-match-1';
  END IF;
  IF v_indira IS NOT NULL THEN
    UPDATE "Match" SET "venueId"=v_indira, "updatedAt"=now() WHERE "tenantId"=v_tenant AND "id"='demo-match-2';
  END IF;

  -- 3. Drop the parallel copies. This runs AFTER the matches are re-pointed, because the
  -- matches hold the foreign keys: deleting a venue still referenced is refused, correctly.
  DELETE FROM "Venue" WHERE "tenantId"=v_tenant AND "id" IN ('demo-venue-1','demo-venue-2');
  DELETE FROM "Organisation" WHERE "tenantId"=v_tenant AND "id"='demo-org-1';

  -- 4. Name the tournament the way a district league is named, and set the competition's own
  -- title from the association rather than a generic label.
  UPDATE "Competition" SET "name"='Andhra District Premier League 2026', "updatedAt"=now()
  WHERE "tenantId"=v_tenant AND "id"='demo-comp-1';

  UPDATE "Match" SET "tournament"='Andhra District Premier League', "updatedAt"=now()
  WHERE "tenantId"=v_tenant AND "id"='demo-match-1';
  UPDATE "Match" SET "tournament"='ACA Senior Trophy', "updatedAt"=now()
  WHERE "tenantId"=v_tenant AND "id"='demo-match-2';

  -- 5. Real Andhra districts, so a nomination names a place that exists.
  UPDATE "Nomination" SET "district"='Visakhapatnam', "updatedAt"=now()
  WHERE "tenantId"=v_tenant AND "id"='demo-nom-1';
  UPDATE "Nomination" SET "district"='Vizianagaram', "updatedAt"=now()
  WHERE "tenantId"=v_tenant AND "id"='demo-nom-2';

  UPDATE "Official" SET "district"='Visakhapatnam', "updatedAt"=now()
  WHERE "tenantId"=v_tenant AND "id"='demo-off-1';
  UPDATE "Official" SET "district"='Visakhapatnam', "updatedAt"=now()
  WHERE "tenantId"=v_tenant AND "id"='demo-off-2';

  -- 6. The season carries the association's identity rather than a generic one.
  UPDATE "Season" SET "name"='Andhra Cricket Season 2026-27', "updatedAt"=now()
  WHERE "tenantId"=v_tenant AND "code"='2026-27';

  RAISE NOTICE 'aligned: venue=% indira=% org=%',
    coalesce(v_stadium,'MISSING'), coalesce(v_indira,'MISSING'), coalesce(v_aca,'MISSING');
END $$;

COMMIT;