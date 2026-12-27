-- The application connects as btp_app_role, a non-superuser. Migration-created tables are owned
-- by btp_owner, and ownership confers nothing on a different role — so every table a migration
-- adds is invisible to the application until it is granted explicitly.
--
-- Only "Person" had ever been granted. Activity, PersonMembership and the five governance tables
-- were all created with no ACL at all, which made every query against them fail with
-- `42501 permission denied for table`. The schema was correct; the grants were not.
--
-- The default-privileges statements matter more than the one-off grants: without them the next
-- migration repeats this mistake and the same failure returns for whatever table it adds.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app_role') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO btp_app_role;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO btp_app_role;

    ALTER DEFAULT PRIVILEGES FOR ROLE btp_owner IN SCHEMA public
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO btp_app_role;
    ALTER DEFAULT PRIVILEGES FOR ROLE btp_owner IN SCHEMA public
      GRANT USAGE, SELECT ON SEQUENCES TO btp_app_role;
  END IF;
END
$$;

-- RLS still decides what btp_app_role may see. These grants open the door to the table; the
-- tenant_isolation policy on each one decides which rows come through. Granting broadly here is
-- safe precisely because RLS is enabled and forced on every tenant-owned table.