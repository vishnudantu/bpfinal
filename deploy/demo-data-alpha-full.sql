-- Demonstration data for the `alpha` staging tenant, near to reality.
--
-- One transaction: if any statement fails, none of it lands. The session tenant is set
-- explicitly so every row passes the same RLS policy the application sees.
--
-- Ordering follows the foreign keys — a season before a nomination that names it, a match
-- before the requests and ticket categories that hang off it.
--
-- The names, districts and numbers are plausible Visakhapatnam-district cricket rather than
-- "Test Row 1": a demo that looks like filler gets dismissed, and one that looks like a real
-- association is the only kind that tells you whether the interface works.

\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  v_tenant  text;
  v_user    text;
  v_season  text;
  v_comp    text;
  v_edition text;
  v_venue   text;
  v_match1  text;
  v_match2  text;
  v_person  text;
  v_person2 text;
  v_team1   text;
  v_team2   text;
  v_pos     text;
  v_req1    text;
  v_req2    text;
  v_cat1    text;
  n         int := 0;
BEGIN
  SELECT "id" INTO v_tenant FROM "Tenant" WHERE "slug" = 'alpha';
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'no alpha tenant on this database'; END IF;
  PERFORM set_config('app.tenant_id', v_tenant, true);

  -- The acting officer: an account in this tenant, needed by anything stamped with a user id.
  SELECT "id" INTO v_user FROM "User" WHERE "tenantId" = v_tenant ORDER BY "createdAt" LIMIT 1;
  IF v_user IS NULL THEN RAISE EXCEPTION 'no user in the alpha tenant'; END IF;

  SELECT "id" INTO v_person FROM "Person" WHERE "tenantId" = v_tenant AND "id" = 'demo-person-00';
  SELECT "id" INTO v_person2 FROM "Person" WHERE "tenantId" = v_tenant AND "id" = 'demo-person-01';

  ---------------------------------------------------------------- season
  INSERT INTO "Season" ("id","code","name","category","seasonYear","startsOn","endsOn","isActive","tenantId","createdAt","updatedAt")
  VALUES ('demo-season-26','2026-27','Season 2026-27','Senior',2026,
          DATE '2026-09-01', DATE '2027-03-31', true, v_tenant, now(), now())
  ON CONFLICT DO NOTHING;
  SELECT "id" INTO v_season FROM "Season" WHERE "code"='2026-27' AND "tenantId"=v_tenant;

  ---------------------------------------------------------------- organisation and positions
  INSERT INTO "Organisation" ("id","category","name","tenantId","createdAt","updatedAt")
  VALUES ('demo-org-1','ASSOCIATION','Visakhapatnam District Cricket Association', v_tenant, now(), now())
  ON CONFLICT DO NOTHING;

  INSERT INTO "Position" ("id","code","name","tenantId","createdAt","updatedAt")
  VALUES ('demo-pos-sec','SEC','Honorary Secretary', v_tenant, now(), now()),
         ('demo-pos-tre','TRE','Treasurer', v_tenant, now(), now()),
         ('demo-pos-sel','SEL','Chief Selector', v_tenant, now(), now())
  ON CONFLICT DO NOTHING;
  SELECT "id" INTO v_pos FROM "Position" WHERE "code"='SEC' AND "tenantId"=v_tenant;

  -- A position appointment is held by an ACCOUNT, not by a person record: the position is
  -- something someone logs in and acts on. Keying it to the person would make it unassignable.
  INSERT INTO "PositionAppointment" ("id","positionId","userId","startsOn","tenantId","createdAt")
  VALUES ('demo-ppa-1', v_pos, v_user, DATE '2025-05-22', v_tenant, now())
  ON CONFLICT DO NOTHING;

  ---------------------------------------------------------------- venue
  INSERT INTO "Venue" ("id","name","shortName","city","state","tenantId","createdAt","updatedAt")
  VALUES ('demo-venue-1','ACA-CD Ground, Auto Nagar','ACA-CD','Visakhapatnam','Andhra Pradesh', v_tenant, now(), now()),
         ('demo-venue-2','Eluru Cricket Association Ground','ELURU','Eluru','Andhra Pradesh', v_tenant, now(), now())
  ON CONFLICT DO NOTHING;
  SELECT "id" INTO v_venue FROM "Venue" WHERE "shortName"='ACA-CD' AND "tenantId"=v_tenant;

  ---------------------------------------------------------------- competition, edition, teams
  INSERT INTO "Competition" ("id","code","name","tenantId","createdAt","updatedAt")
  VALUES ('demo-comp-1','VPDL-26','Visakhapatnam District League 2026', v_tenant, now(), now())
  ON CONFLICT DO NOTHING;
  SELECT "id" INTO v_comp FROM "Competition" WHERE "code"='VPDL-26' AND "tenantId"=v_tenant;

  INSERT INTO "Edition" ("id","competitionId","label","seasonId","tenantId","createdAt","updatedAt")
  VALUES ('demo-ed-1', v_comp, '2026', v_season, v_tenant, now(), now())
  ON CONFLICT DO NOTHING;
  SELECT "id" INTO v_edition FROM "Edition" WHERE "competitionId"=v_comp AND "tenantId"=v_tenant;

  INSERT INTO "Team" ("id","code","name","tenantId","createdAt","updatedAt")
  VALUES ('demo-team-1','VIZ-CC','Vizianagaram Cricket Club', v_tenant, now(), now()),
         ('demo-team-2','SRI-CC','Srikakulam Cricket Club', v_tenant, now(), now())
  ON CONFLICT DO NOTHING;
  SELECT "id" INTO v_team1 FROM "Team" WHERE "code"='VIZ-CC' AND "tenantId"=v_tenant;
  SELECT "id" INTO v_team2 FROM "Team" WHERE "code"='SRI-CC' AND "tenantId"=v_tenant;

  ---------------------------------------------------------------- fixtures and matches
  INSERT INTO "Fixture" ("id","editionId","tenantId","createdAt","updatedAt")
  VALUES ('demo-fx-1', v_edition, v_tenant, now(), now()),
         ('demo-fx-2', v_edition, v_tenant, now(), now())
  ON CONFLICT DO NOTHING;

  INSERT INTO "Match" ("id","title","tournament","format","matchDate","startTime","venueId","status",
                     "requestOpensAt","requestClosesAt","allocationDeadline","totalInventory","tenantId","createdAt","updatedAt")
  VALUES ('demo-match-1','Vizianagaram CC vs Srikakulam CC — League Round 4','Visakhapatnam District League','T20',
          DATE '2026-12-29', TIME '14:00', v_venue, 'SCHEDULED',
          DATE '2026-12-01', DATE '2026-12-20', DATE '2026-12-24', 1650, v_tenant, now(), now()),
         ('demo-match-2','Senior Trophy Final — Visakhapatnam vs Eluru','Senior Trophy','ONE_DAY',
          DATE '2027-01-10', TIME '09:30', v_venue, 'SCHEDULED',
          DATE '2026-12-15', DATE '2027-01-02', DATE '2027-01-05', 150, v_tenant, now(), now())
  ON CONFLICT DO NOTHING;
  SELECT "id" INTO v_match1 FROM "Match" WHERE "id"='demo-match-1';
  SELECT "id" INTO v_match2 FROM "Match" WHERE "id"='demo-match-2';

  ---------------------------------------------------------------- requesters and requests
  INSERT INTO "Requester" ("id","fullName","mobileNumber","requesterCategory","tenantId","createdAt","updatedAt")
  VALUES ('demo-req-1','Srinivasa Rao Appana','9848012345','CLUB_OFFICIAL', v_tenant, now(), now()),
         ('demo-req-2','Praveen Kumar Meda','9701234567','GENERAL', v_tenant, now(), now())
  ON CONFLICT DO NOTHING;
  SELECT "id" INTO v_req1 FROM "Requester" WHERE "id"='demo-req-1';
  SELECT "id" INTO v_req2 FROM "Requester" WHERE "id"='demo-req-2';

  INSERT INTO "Request" ("id","requestNumber","requesterId","matchId","createdById","source","status","tenantId","createdAt","updatedAt")
  VALUES ('demo-rq-1','TR/2026/0001', v_req1, v_match1, v_user, 'PORTAL', 'APPROVED', v_tenant, now(), now()),
         ('demo-rq-2','TR/2026/0002', v_req2, v_match1, v_user, 'PORTAL', 'PENDING', v_tenant, now(), now()),
         ('demo-rq-3','TR/2026/0003', v_req1, v_match2, v_user, 'EMAIL',  'UNDER_REVIEW', v_tenant, now(), now())
  ON CONFLICT DO NOTHING;
  SELECT "id" INTO v_req1 FROM "Request" WHERE "id"='demo-rq-1';

  ---------------------------------------------------------------- ticket categories and stock
  INSERT INTO "TicketCategory" ("id","name","displayName","matchId","tenantId","createdAt","updatedAt")
  VALUES ('demo-cat-1','GENERAL','General Stand', v_match1, v_tenant, now(), now()),
         ('demo-cat-2','ENCLOSURE','Enclosure', v_match1, v_tenant, now(), now()),
         ('demo-cat-3','VIP','VIP Hospitality', v_match1, v_tenant, now(), now())
  ON CONFLICT DO NOTHING;
  SELECT "id" INTO v_cat1 FROM "TicketCategory" WHERE "id"='demo-cat-1';

  -- Quantities that add up: allocated + available + issued leaves reserved, which is what the
  -- inventory screen reconciles. A pool whose numbers do not sum is worse than an empty one.
  INSERT INTO "InventoryPool" ("id","matchId","standName","ticketCategoryId","faceValue","totalQuantity",
                               "availableQuantity","allocatedQuantity","issuedQuantity","reservedQuantity",
                               "pricingCategory","ticketFormat","tenantId","createdAt","updatedAt")
  VALUES ('demo-inv-1', v_match1, 'North Stand', v_cat1, 250, 1200, 780, 300, 90, 30,
          'STANDARD','QR', v_tenant, now(), now()),
         ('demo-inv-2', v_match1, 'Enclosure', (SELECT "id" FROM "TicketCategory" WHERE "id"='demo-cat-2'), 800, 300, 145, 120, 30, 5,
          'PREMIUM','QR', v_tenant, now(), now()),
         ('demo-inv-3', v_match2, 'Members Pavilion', (SELECT "id" FROM "TicketCategory" WHERE "id"='demo-cat-3'), 1500, 150, 60, 80, 10, 0,
          'HOSPITALITY','QR', v_tenant, now(), now())
  ON CONFLICT DO NOTHING;

  ---------------------------------------------------------------- nominations, squad, officials
  INSERT INTO "Nomination" ("id","personId","seasonId","district","nominatedById","status","tenantId","createdAt","updatedAt")
  VALUES ('demo-nom-1', v_person, v_season, 'Visakhapatnam', v_user, 'ELIGIBLE', v_tenant, now(), now()),
         ('demo-nom-2', v_person2, v_season, 'Vizianagaram', v_user, 'UNDER_REVIEW', v_tenant, now(), now())
  ON CONFLICT DO NOTHING;

  INSERT INTO "Squad" ("id","seasonId","revision","status","publishedById","publishedAt","tenantId")
  VALUES ('demo-squad-1', v_season, 1, 'PUBLISHED', v_user, now(), v_tenant)
  ON CONFLICT DO NOTHING;

  INSERT INTO "SquadMember" ("id","squadId","personId","role","tenantId")
  VALUES ('demo-sm-1','demo-squad-1', v_person, 'BATTER', v_tenant),
         ('demo-sm-2','demo-squad-1', v_person2, 'ALL_ROUNDER', v_tenant)
  ON CONFLICT DO NOTHING;

  INSERT INTO "Official" ("id","kind","personId","grade","district","isActive","tenantId","createdAt","updatedAt")
  VALUES ('demo-off-1','UMPIRE', v_person2, 'GRADE_3', 'Visakhapatnam', true, v_tenant, now(), now()),
         ('demo-off-2','SCORER', v_person, 'GRADE_2', 'Visakhapatnam', true, v_tenant, now(), now())
  ON CONFLICT DO NOTHING;

  INSERT INTO "PlayerRegistration" ("id","personId","seasonId","status","tenantId","createdAt","updatedAt")
  VALUES ('demo-reg-1', v_person, v_season, 'APPROVED', v_tenant, now(), now()),
         ('demo-reg-2', v_person2, v_season, 'PENDING', v_tenant, now(), now())
  ON CONFLICT DO NOTHING;

  SELECT count(*) INTO n FROM "Match" WHERE "tenantId" = v_tenant;
  RAISE NOTICE 'demo data written — matches now: %', n;
END $$;

COMMIT;