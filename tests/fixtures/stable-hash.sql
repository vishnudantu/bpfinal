-- Per-table content hash of every non-timestamp column, computed entirely inside Postgres.
-- No SQL is assembled by a shell: a DO block builds and runs each query itself.
--
-- Timestamps are excluded because the legacy fixture uses now(), so two separately built
-- databases legitimately differ there and nowhere else. The tenant columns added by the
-- expand migration are excluded too: the question is whether the OLD values were preserved.
--
-- Usage: psql -U postgres -d <db> -At -f stable-hash.sql
CREATE FUNCTION pg_temp.stable_hash(tbl text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  cols text;
  h text;
  n bigint;
BEGIN
  -- Join the per-column expressions with the SQL concatenation operator. Parentheses matter:
  -- without them `||` would bind the separator to the ORDER BY clause instead.
  SELECT string_agg(
           format('coalesce(%I::text, %L)', column_name, '<NULL>'),
           ' || ' ORDER BY ordinal_position)
    INTO cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = tbl
    AND column_name NOT IN ('tenantId', 'tenantRole')
    AND data_type NOT IN ('timestamp without time zone', 'timestamp with time zone');

  EXECUTE format(
    'SELECT count(*) || '' '' || coalesce(md5(string_agg(x.h, ''|'' order by x.h)), ''empty'') '
    || 'FROM (SELECT %s AS h FROM %I) x', cols, tbl)
  INTO h;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN tbl || ' ' || h;
EXCEPTION
  WHEN OTHERS THEN RETURN tbl || ' ERROR ' || SQLERRM;
END $$;

SELECT pg_temp.stable_hash(t) FROM unnest(ARRAY[
  'Organisation','User','Role','RoleAssignment','Venue','Match','TicketCategory','InventoryPool',
  'Requester','Request','RequestItem','SystemSetting','QuotaTemplate','NotificationTemplate','AuditEvent'
]) AS t;
