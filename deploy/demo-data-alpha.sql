-- Demonstration data for the `alpha` staging tenant.
--
-- Written inside one transaction: if any statement fails, none of it lands, so a partial demo
-- dataset can never be left behind. The session tenant is set explicitly, so every row goes
-- through the same RLS policy the application sees rather than relying on owner privilege.
--
-- The point of the dataset is that the screens are not empty. Every picker has something to offer,
-- every list has rows, and the governance module shows a sitting a new office holder could read.

\set ON_ERROR_STOP on

BEGIN;

DO $$
DECLARE
  v_tenant  text;
  v_apex    text;
  v_south   text;
  v_coastal text;
  p         text[];
BEGIN
  SELECT "id" INTO v_tenant FROM "Tenant" WHERE "slug" = 'alpha';
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'no alpha tenant on this database';
  END IF;
  PERFORM set_config('app.tenant_id', v_tenant, true);

  ---------------------------------------------------------------- units
  INSERT INTO "OrgUnit" ("id","code","name","kind","tenantId","createdAt","updatedAt")
  VALUES ('demo-unit-apex','APEX','Apex Council','APEX', v_tenant, now(), now()),
         ('demo-unit-south','SD','South District','DISTRICT', v_tenant, now(), now()),
         ('demo-unit-coastal','CD','Coastal District','DISTRICT', v_tenant, now(), now())
  ON CONFLICT DO NOTHING;

  SELECT "id" INTO v_apex    FROM "OrgUnit" WHERE "code" = 'APEX'  AND "tenantId" = v_tenant;
  SELECT "id" INTO v_south   FROM "OrgUnit" WHERE "code" = 'SD'    AND "tenantId" = v_tenant;
  SELECT "id" INTO v_coastal FROM "OrgUnit" WHERE "code" = 'CD'    AND "tenantId" = v_tenant;

  ---------------------------------------------------------------- people
  -- Enough names that a picker has to be searched, and two people with the same surname so the
  -- list demonstrates why a date of birth is shown beside the name.
  CREATE TEMP TABLE demo_people (full_name text, dob date) ON COMMIT DROP;
  INSERT INTO demo_people VALUES
    ('R. Venkataraman',  DATE '1978-04-12'),
    ('S. Anand',         DATE '1985-11-03'),
    ('M. Iyer',          DATE '1990-02-27'),
    ('K. Prakash',       DATE '1972-07-19'),
    ('D. Sundaram',      DATE '1988-09-30'),
    ('V. Raghavan',      DATE '1995-01-14'),
    ('A. Krishnan',      DATE '1983-06-08'),
    ('P. Balaji',        DATE '1991-12-01'),
    ('N. Srinivasan',    DATE '1976-03-22'),
    ('T. Mahadevan',     DATE '1987-08-17'),
    ('S. Anand',         DATE '1993-05-05');

  INSERT INTO "Person" ("id","fullName","dateOfBirth","verificationStatus","tenantId","createdAt","updatedAt")
  SELECT 'demo-person-' || lpad(rows.seq::text, 2, '0'), rows.full_name, rows.dob, 'VERIFIED', v_tenant, now(), now()
  FROM (
    SELECT d.full_name, d.dob, row_number() OVER (ORDER BY d.full_name) - 1 AS seq
    FROM demo_people d
  ) rows;

  -- Collected after the insert rather than through RETURNING: a multi-row INSERT ... SELECT
  -- cannot return into a variable, and the ordering must match the row_number above.
  SELECT array_agg(id ORDER BY "fullName") INTO p
  FROM "Person" WHERE "tenantId" = v_tenant AND "id" LIKE 'demo-person-%';

  ---------------------------------------------------------------- memberships
  INSERT INTO "PersonMembership"
    ("id","personId","orgUnitId","role","status","position","startsOn","tenantId","createdAt","updatedAt")
  VALUES
    ('demo-mem-01', p[1], v_apex,  'APEX_MEMBER',    'ACTIVE', 'Chairperson',   DATE '2025-05-22', v_tenant, now(), now()),
    ('demo-mem-02', p[2], v_apex,  'APEX_MEMBER',    'ACTIVE', 'Treasurer',     DATE '2025-05-22', v_tenant, now(), now()),
    ('demo-mem-03', p[3], v_apex,  'APEX_MEMBER',    'ACTIVE', 'Secretary',     DATE '2025-06-10', v_tenant, now(), now()),
    ('demo-mem-04', p[4], v_south, 'DISTRICT_MEMBER','ACTIVE', 'District Officer', DATE '2025-04-01', v_tenant, now(), now()),
    ('demo-mem-05', p[5], v_south, 'DISTRICT_MEMBER','ACTIVE', 'Umpire',        DATE '2025-04-01', v_tenant, now(), now()),
    ('demo-mem-06', p[6], v_coastal,'DISTRICT_MEMBER','ACTIVE','District Officer', DATE '2025-07-15', v_tenant, now(), now()),
    ('demo-mem-07', p[7], v_coastal,'DISTRICT_MEMBER','ENDED','Groundsman',    DATE '2023-01-09', v_tenant, now(), now())
  ON CONFLICT DO NOTHING;
  UPDATE "PersonMembership" SET "endsOn" = DATE '2025-12-31' WHERE "id" = 'demo-mem-07';

  ---------------------------------------------------------------- a second sitting
  -- The first sample meeting already exists; this one is drafted but NOT adopted, so the
  -- difference between a draft and authority is visible in the data rather than implied.
  INSERT INTO "Meeting" ("id","kind","title","reference","heldOn","venue","status","tenantId","createdAt","updatedAt")
  VALUES ('demo-meeting-2','EXECUTIVE','Executive Committee — December 2026','EC/2026/12',
          '2026-12-14','Association office','MINUTES_DRAFTED', v_tenant, now(), now())
  ON CONFLICT DO NOTHING;

  INSERT INTO "AgendaItem" ("id","meetingId","position","title","purpose","outcome","tenantId","createdAt","updatedAt")
  VALUES ('demo-agenda-2a','demo-meeting-2',1,'Confirmation of the November minutes','FOR_DECISION','TAKEN', v_tenant, now(), now()),
         ('demo-agenda-2b','demo-meeting-2',2,'Practice nets for the south district','FOR_DISCUSSION','DEFERRED', v_tenant, now(), now()),
         ('demo-agenda-2c','demo-meeting-2',3,'Ground availability before delivery','FROM_PREVIOUS','PENDING', v_tenant, now(), now())
  ON CONFLICT DO NOTHING;

  INSERT INTO "MeetingAction"
    ("id","meetingId","title","ownerId","dueOn","status","closureNote","closedOn","tenantId","createdAt","updatedAt")
  VALUES
    ('demo-action-3','demo-meeting-2','Circulate the December minutes to all district officers', p[3], DATE '2026-12-20','DONE',
     'Circulated to nine officers; two replies received.','2026-12-18', v_tenant, now(), now()),
    ('demo-action-4','demo-meeting-2','Chase the south district on ground availability', p[4], DATE '2026-12-10','OPEN',
     NULL, NULL, v_tenant, now(), now()),
    ('demo-action-5','demo-meeting-2','Obtain a quotation for floodlight maintenance', NULL, DATE '2027-01-15','OPEN',
     NULL, NULL, v_tenant, now(), now())
  ON CONFLICT DO NOTHING;

  INSERT INTO "MeetingAttendance" ("id","meetingId","personId","capacity","attendance","conflictDeclared","tenantId","createdAt")
  VALUES ('demo-att-2a','demo-meeting-2', p[1], 'MEMBER','PRESENT', NULL, v_tenant, now()),
         ('demo-att-2b','demo-meeting-2', p[2], 'MEMBER','PRESENT', 'Trustee of the south district cricket club', v_tenant, now()),
         ('demo-att-2c','demo-meeting-2', p[3], 'SECRETARY','PRESENT', NULL, v_tenant, now()),
         ('demo-att-2d','demo-meeting-2', p[4], 'MEMBER','APOLOGY', NULL, v_tenant, now())
  ON CONFLICT DO NOTHING;

  RAISE NOTICE 'demo dataset written: % people, % memberships, 2 sittings',
    (SELECT count(*) FROM "Person" WHERE "tenantId" = v_tenant AND "id" LIKE 'demo-person-%'),
    (SELECT count(*) FROM "PersonMembership" WHERE "tenantId" = v_tenant AND "id" LIKE 'demo-mem-%');
END $$;

COMMIT;