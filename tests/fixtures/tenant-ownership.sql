-- Tenant ownership report. Pure read-only SQL: reports which tenant-owned rows are unowned,
-- point at a tenant that does not exist, or disagree with their parent.
--
-- Used by the constrain migration's guard, and runnable on its own to see what remains:
--   psql -U postgres -d <db> -At -f tenant-ownership.sql
--
-- It changes nothing and assigns nothing.

-- One row per (table, rule). A rule is the SQL expression giving the tenant a row MUST have,
-- written against the alias `t`. NULL means the row's tenant cannot be derived: it is a root
-- and must have been assigned explicitly.
DROP TABLE IF EXISTS pg_temp.tenant_rule;
CREATE TEMPORARY TABLE tenant_rule (table_name text primary key, required_tenant_expr text);

INSERT INTO tenant_rule (table_name, required_tenant_expr) VALUES
  -- Roots: ownership is a decision, not derivable.
  ('User',                 NULL),
  ('Venue',                NULL),
  ('Organisation',         NULL),
  ('QuotaTemplate',        NULL),
  ('NotificationTemplate', NULL),
  ('SystemSetting',        NULL),
  ('RequesterMergeLog',    NULL),
  -- Everything else must carry the tenant of the record it belongs to.
  ('Match',                '(SELECT p."tenantId" FROM "Venue" p WHERE p.id = t."venueId")'),
  ('MatchSession',         '(SELECT p."tenantId" FROM "Match" p WHERE p.id = t."matchId")'),
  ('TicketCategory',       '(SELECT p."tenantId" FROM "Match" p WHERE p.id = t."matchId")'),
  ('ApprovalWorkflow',     '(SELECT p."tenantId" FROM "Match" p WHERE p.id = t."matchId")'),
  ('QuotaPool',            '(SELECT p."tenantId" FROM "Match" p WHERE p.id = t."matchId")'),
  ('Requester',            '(SELECT p."tenantId" FROM "Organisation" p WHERE p.id = t."organisationId")'),
  ('Request',              '(SELECT p."tenantId" FROM "Match" p WHERE p.id = t."matchId")'),
  ('RequestItem',          '(SELECT p."tenantId" FROM "Request" p WHERE p.id = t."requestId")'),
  ('RequestAttachment',    '(SELECT p."tenantId" FROM "Request" p WHERE p.id = t."requestId")'),
  ('RequestComment',       '(SELECT p."tenantId" FROM "Request" p WHERE p.id = t."requestId")'),
  ('RequestReminder',      '(SELECT p."tenantId" FROM "Request" p WHERE p.id = t."requestId")'),
  ('InventoryPool',        '(SELECT p."tenantId" FROM "Match" p WHERE p.id = t."matchId")'),
  ('TicketValidity',       '(SELECT p."tenantId" FROM "TicketCategory" p WHERE p.id = t."ticketCategoryId")'),
  ('TicketSerial',         '(SELECT p."tenantId" FROM "InventoryPool" p WHERE p.id = t."inventoryPoolId")'),
  ('QuotaAllocation',      '(SELECT p."tenantId" FROM "QuotaPool" p WHERE p.id = t."quotaPoolId")'),
  ('QuotaTransfer',        '(SELECT p."tenantId" FROM "QuotaPool" p WHERE p.id = t."fromQuotaId")'),
  ('ApprovalStepDefinition', '(SELECT p."tenantId" FROM "ApprovalWorkflow" p WHERE p.id = t."workflowId")'),
  ('ApprovalStep',         '(SELECT p."tenantId" FROM "Request" p WHERE p.id = t."requestId")'),
  ('ApprovalDecision',     '(SELECT p."tenantId" FROM "ApprovalStep" p WHERE p.id = t."stepId")'),
  ('Allocation',           '(SELECT p."tenantId" FROM "Request" p WHERE p.id = t."requestId")'),
  ('AllocationItem',       '(SELECT p."tenantId" FROM "Allocation" p WHERE p.id = t."allocationId")'),
  ('DistributionBatch',    '(SELECT p."tenantId" FROM "Match" p WHERE p.id = t."matchId")'),
  ('TicketIssuance',       '(SELECT p."tenantId" FROM "AllocationItem" p WHERE p.id = t."allocationItemId")'),
  ('TicketHandover',       '(SELECT p."tenantId" FROM "Match" p WHERE p.id = t."matchId")'),
  ('TicketReturn',         '(SELECT p."tenantId" FROM "TicketIssuance" p WHERE p.id = t."issuanceId")'),
  ('GateScan',             '(SELECT p."tenantId" FROM "Match" p WHERE p.id = t."matchId")'),
  ('NotificationLog',      '(SELECT p."tenantId" FROM "NotificationTemplate" p WHERE p.id = t."templateId")'),
  ('ImportJob',            '(SELECT p."tenantId" FROM "Match" p WHERE p.id = t."matchId")'),
  ('ImportRow',            '(SELECT p."tenantId" FROM "ImportJob" p WHERE p.id = t."importJobId")'),
  ('ExportJob',            '(SELECT p."tenantId" FROM "Match" p WHERE p.id = t."matchId")'),
  ('AuditEvent',           '(SELECT p."tenantId" FROM "Match" p WHERE p.id = t."matchId")');

-- The report: one line per problem found, and a final count.
CREATE OR REPLACE FUNCTION pg_temp.tenant_ownership_report() RETURNS table(problem text)
LANGUAGE plpgsql AS $$
DECLARE
  r record;
  n bigint;
  parent_col text;
BEGIN
  FOR r IN SELECT table_name, required_tenant_expr FROM tenant_rule ORDER BY table_name LOOP
    -- Skip tables that do not exist in this database (e.g. before the expand step).
    IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = r.table_name) THEN
      CONTINUE;
    END IF;

    -- (a) rows with no tenant
    EXECUTE format('SELECT count(*) FROM %I t WHERE t."tenantId" IS NULL', r.table_name) INTO n;
    IF n > 0 THEN
      problem := format('%I: %s row(s) have no tenant', r.table_name, n); RETURN NEXT;
    END IF;

    -- (b) rows whose tenant is not an existing tenant
    EXECUTE format('SELECT count(*) FROM %I t WHERE t."tenantId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Tenant" x WHERE x.id = t."tenantId")', r.table_name) INTO n;
    IF n > 0 THEN
      problem := format('%I: %s row(s) reference a tenant that does not exist', r.table_name, n); RETURN NEXT;
    END IF;

    -- (c) rows whose tenant differs from the tenant of the record they belong to
    IF r.required_tenant_expr IS NOT NULL THEN
      EXECUTE format(
        'SELECT count(*) FROM %I t WHERE (%s) IS NOT NULL AND t."tenantId" IS DISTINCT FROM (%s)',
        r.table_name, r.required_tenant_expr, r.required_tenant_expr) INTO n;
      IF n > 0 THEN
        problem := format('%I: %s row(s) belong to a different tenant than the record they are part of', r.table_name, n); RETURN NEXT;
      END IF;
    END IF;
  END LOOP;
END $$;

SELECT problem FROM pg_temp.tenant_ownership_report();
SELECT CASE WHEN count(*) = 0 THEN 'OK: every row is owned, and ownership is consistent'
            ELSE format('NOT READY: %s ownership problem(s) found', count(*)) END
FROM pg_temp.tenant_ownership_report();
