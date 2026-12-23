-- Synthetic legacy data for migration testing on a DISPOSABLE database only.
--
-- Represents an installation made before tenancy existed: every row has no tenant, exactly as
-- a real pre-tenancy database would. Values are obviously synthetic (example.test, "Legacy").
--
-- Usage (inside the disposable Postgres container):
--   psql -U postgres -d <db> -v ON_ERROR_STOP=1 -f /tmp/legacy.sql
--
-- The data is shaped so that two distinct real-world owners are visible in it, which lets the
-- assignment step be tested: venues named "Alpha*" belong together and "Beta*" belong together.

BEGIN;

-- Organisations ---------------------------------------------------------------
INSERT INTO "Organisation" (id, name, "shortName", category, "isActive", "createdAt", "updatedAt") VALUES
  ('org-alpha', 'Alpha Association', 'Alpha', 'ASSOCIATION', true, now(), now()),
  ('org-beta',  'Beta Association',  'Beta',  'ASSOCIATION', true, now(), now());

-- Users: an administrator, one operator per group --------------------------------
INSERT INTO "User" (id, email, "passwordHash", "fullName", "isActive", "mfaEnabled", "mfaRecoveryCodes", "createdAt", "updatedAt") VALUES
  ('user-admin',  'admin@legacy.example.test',   '$2a$12$legacyadminhashlegacyadminhashlegacyadminhash', 'Legacy Administrator', true, false, '{}', now(), now()),
  ('user-alpha',  'alpha@legacy.example.test',   '$2a$12$legacyalphahashlegacyalphahashlegacyalphah', 'Alpha Operator',       true, false, '{}', now(), now()),
  ('user-beta',   'beta@legacy.example.test',    '$2a$12$legacybetahashlegacybetahashlegacybetahash',  'Beta Operator',        true, false, '{}', now(), now());

INSERT INTO "Role" (id, name, "displayName", "isSystem", "isActive", "createdAt", "updatedAt") VALUES
  ('role-superadmin', 'SUPER_ADMIN', 'Super Administrator', true, true, now(), now()),
  ('role-operator',   'OPERATOR',    'Operator',             false, true, now(), now());

INSERT INTO "RoleAssignment" (id, "userId", "roleId", "assignedAt", scope, "isActive") VALUES
  ('ra-admin',  'user-admin', 'role-superadmin', now(), 'GLOBAL', true),
  ('ra-alpha',  'user-alpha', 'role-operator',   now(), 'GLOBAL', true),
  ('ra-beta',   'user-beta',  'role-operator',   now(), 'GLOBAL', true);

-- Venues: the ownership roots -------------------------------------------------
INSERT INTO "Venue" (id, name, "shortName", city, state, country, "isActive", "createdAt", "updatedAt") VALUES
  ('venue-alpha-1', 'Alpha Ground', 'AG', 'Alpha City', 'Alpha State', 'India', true, now(), now()),
  ('venue-alpha-2', 'Alpha Arena',  'AA', 'Alpha City', 'Alpha State', 'India', true, now(), now()),
  ('venue-beta-1',  'Beta Stadium', 'BS', 'Beta City',  'Beta State',  'India', true, now(), now());

-- Matches: three under Alpha venues, two under Beta ------------------------------
INSERT INTO "Match" (id, title, format, "matchDate", "startTime", "venueId", status, "createdAt", "updatedAt") VALUES
  ('match-a1', 'Alpha Match 1', 'T20', '2027-01-10', '19:00', 'venue-alpha-1', 'UPCOMING', now(), now()),
  ('match-a2', 'Alpha Match 2', 'ODI', '2027-01-20', '14:00', 'venue-alpha-2', 'UPCOMING', now(), now()),
  ('match-a3', 'Alpha Match 3', 'T20', '2027-02-01', '19:00', 'venue-alpha-1', 'UPCOMING', now(), now()),
  ('match-b1', 'Beta Match 1',  'T20',  '2027-01-15', '19:00', 'venue-beta-1', 'UPCOMING', now(), now()),
  ('match-b2', 'Beta Match 2',  'Test', '2027-02-05', '09:30', 'venue-beta-1', 'UPCOMING', now(), now());

-- Ticket categories, one per match ---------------------------------------------
INSERT INTO "TicketCategory" (id, "matchId", name, "displayName", "pricingTier", "sortOrder", "isActive", "createdAt", "updatedAt") VALUES
  ('cat-a1', 'match-a1', 'VIP',    'VIP',       1, 1, true, now(), now()),
  ('cat-a2', 'match-a2', 'VIP',    'VIP',       1, 1, true, now(), now()),
  ('cat-a3', 'match-a3', 'GALLERY', 'Gallery',  0, 2, true, now(), now()),
  ('cat-b1', 'match-b1', 'VIP',    'VIP',       1, 1, true, now(), now()),
  ('cat-b2', 'match-b2', 'GALLERY', 'Gallery',  0, 2, true, now(), now());

-- Inventory pools: stock per category ------------------------------------------
INSERT INTO "InventoryPool" (id, "matchId", "ticketCategoryId", "standName", "blockName", "ticketPurpose", "totalQuantity", "availableQuantity", "allocatedQuantity", "isQuotaPool", "createdAt", "updatedAt") VALUES
  ('pool-a1', 'match-a1', 'cat-a1', 'North', 'A', 'COMPLIMENTARY', 500, 500, 0, false, now(), now()),
  ('pool-a2', 'match-a2', 'cat-a2', 'South', 'B', 'COMPLIMENTARY', 400, 400, 0, false, now(), now()),
  ('pool-a3', 'match-a3', 'cat-a3', 'East',  null, 'PURCHASE',     800, 800, 0, false, now(), now()),
  ('pool-b1', 'match-b1', 'cat-b1', 'North', 'A', 'COMPLIMENTARY', 600, 600, 0, false, now(), now()),
  ('pool-b2', 'match-b2', 'cat-b2', 'West',  null, 'PURCHASE',     900, 900, 0, false, now(), now());

-- Requesters: one per organisation ---------------------------------------------
INSERT INTO "Requester" (id, "fullName", "mobileNumber", email, "requesterCategory", "protocolLevel", "contactPreference", "organisationId", "isActive", "createdAt", "updatedAt") VALUES
  ('req-alpha', 'Alpha Requester', '+910000000001', 'alpha.req@example.test', 'VIP', 2, 'EMAIL', 'org-alpha', true, now(), now()),
  ('req-beta',  'Beta Requester',  '+910000000002', 'beta.req@example.test',  'VIP', 2, 'EMAIL', 'org-beta',  true, now(), now());

-- Requests: three for Alpha, two for Beta ----------------------------------------
INSERT INTO "Request" (id, "requestNumber", "matchId", "requesterId", "createdById", source, priority, "protocolClassification", status, "fulfilmentStatus", "requiredDeliveryMethod", "preferredType", purpose, "totalRequested", "totalApproved", "totalAllocated", "totalIssued", version, "createdAt", "updatedAt") VALUES
  ('request-a1', 'REQ-A-0001', 'match-a1', 'req-alpha', 'user-alpha', 'EMAIL', 'NORMAL', 'GENERAL', 'SUBMITTED', 'PENDING', 'PHYSICAL', 'COMPLIMENTARY', 'Alpha request one',   50, 0, 0, 0, 1, now(), now()),
  ('request-a2', 'REQ-A-0002', 'match-a2', 'req-alpha', 'user-alpha', 'EMAIL', 'HIGH',   'GENERAL', 'APPROVED',  'PENDING', 'PHYSICAL', 'COMPLIMENTARY', 'Alpha request two',   80, 80, 0, 0, 1, now(), now()),
  ('request-a3', 'REQ-A-0003', 'match-a3', 'req-alpha', 'user-admin', 'PHONE', 'NORMAL', 'GENERAL', 'DRAFT',     'PENDING', 'DIGITAL',  'PURCHASE',      'Alpha request three', 120, 0, 0, 0, 1, now(), now()),
  ('request-b1', 'REQ-B-0001', 'match-b1', 'req-beta',  'user-beta',  'EMAIL', 'NORMAL', 'GENERAL', 'SUBMITTED', 'PENDING', 'PHYSICAL', 'COMPLIMENTARY', 'Beta request one',    60, 0, 0, 0, 1, now(), now()),
  ('request-b2', 'REQ-B-0002', 'match-b2', 'req-beta',  'user-beta',  'EMAIL', 'PROTOCOL', 'GENERAL', 'UNDER_REVIEW', 'PENDING', 'DIGITAL', 'PURCHASE',  'Beta request two',   150, 0, 0, 0, 1, now(), now());

INSERT INTO "RequestItem" (id, "requestId", "requesterId", "ticketCategoryId", "requestedQuantity", "approvedQuantity", "allocatedQuantity", "issuedQuantity", "createdAt", "updatedAt") VALUES
  ('item-a1', 'request-a1', 'req-alpha', 'cat-a1', 50,  0,  0, 0, now(), now()),
  ('item-a2', 'request-a2', 'req-alpha', 'cat-a2', 80,  80, 0, 0, now(), now()),
  ('item-a3', 'request-a3', 'req-alpha', 'cat-a3', 120, 0,  0, 0, now(), now()),
  ('item-b1', 'request-b1', 'req-beta',  'cat-b1', 60,  0,  0, 0, now(), now()),
  ('item-b2', 'request-b2', 'req-beta',  'cat-b2', 150, 0,  0, 0, now(), now());

-- Root tables with no tenant-owned parent: must be mapped explicitly ---------------
INSERT INTO "SystemSetting" (id, key, value, category, "isPublic", "dataType", "createdAt", "updatedAt") VALUES
  ('setting-1', 'app.name', 'Legacy Ticketing', 'general', true, 'STRING', now(), now()),
  ('setting-2', 'pricing.complimentary_setoff_per_ticket', '499', 'pricing', false, 'NUMBER', now(), now());

INSERT INTO "QuotaTemplate" (id, name, "displayName", "isActive", "createdAt", "updatedAt") VALUES
  ('qtemplate-1', 'General Public', 'General Public', true, now(), now());

INSERT INTO "NotificationTemplate" (id, key, name, channel, subject, body, variables, "isActive", "createdAt", "updatedAt") VALUES
  ('ntemplate-1', 'request.submitted', 'Request submitted', 'EMAIL', 'Your request', 'Request {{requestNumber}} was submitted', '{requestNumber}', true, now(), now());

-- Audit events ------------------------------------------------------------------
INSERT INTO "AuditEvent" (id, "eventId", "userId", "entityType", "entityId", action, severity, "createdAt") VALUES
  ('audit-1', 'evt-0001', 'user-alpha', 'REQUEST', 'request-a1', 'CREATE', 'INFO', now()),
  ('audit-2', 'evt-0002', 'user-beta',  'REQUEST', 'request-b1', 'CREATE', 'INFO', now());

COMMIT;
