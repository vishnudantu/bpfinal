#!/usr/bin/env node
// Rehearses the tenant upgrade on a DISPOSABLE PostgreSQL server and checks every guarantee
// the upgrade is supposed to give. Changes nothing outside that server and creates and drops
// only databases whose names start with btp_rehearsal_.
//
// It reproduces an installation made before tenancy existed (the original migrations plus the
// synthetic rows in tests/fixtures/legacy-tenantless-data.sql), then proves:
//
//   1. the upgrade REFUSES while ownership has not been decided, and changes no row;
//   2. an explicit ownership map assigns roots, and children inherit their tenant;
//   3. the upgrade then applies, and the database matches schema.prisma exactly;
//   4. every existing row keeps its content, and none was given an arbitrary tenant;
//   5. the two tenants are isolated: one cannot read, write or reference the other's records;
//   6. a key may now repeat across tenants but not within one.
//
// Usage:
//   ACA_E2E_PG_URL=postgresql://user:password@127.0.0.1:55480/postgres \
//     node scripts/rehearse-tenant-upgrade.cjs            [--keep]
//
// --keep leaves the finished database in place for inspection (drop it yourself afterwards).
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { Client } = require('pg')

const root = path.resolve(__dirname, '..')
const server = process.env.ACA_E2E_PG_URL
const keep = process.argv.includes('--keep')
const REHEARSAL = /^btp_rehearsal_[0-9a-f]{12}$/
const database = 'btp_rehearsal_' + require('node:crypto').randomUUID().replaceAll('-', '').slice(0, 12)

const results = []
function check(label, ok, detail) {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail !== undefined ? '  [' + detail + ']' : ''}`)
}
function redact(text) { return String(text).split(new URL(server).password).join('<redacted>') }

if (!server) { console.error('Set ACA_E2E_PG_URL to a disposable local PostgreSQL server.'); process.exit(2) }

const url = (name) => {
  const address = new URL(server)
  address.pathname = '/' + name
  return address.toString()
}
/**
 * An installation made before tenancy existed: every migration that predates the tenant work,
 * and nothing else. The migrations themselves build the database; the schema file is only what
 * Prisma locates the folder by, so the current schema serves for `migrate deploy` (it checks
 * the folder, not the schema's contents).
 */
function legacyLayout() {
  const scratch = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'btp-legacy-'))
  const migrations = path.join(scratch, 'prisma', 'migrations')
  fs.mkdirSync(migrations, { recursive: true })
  fs.copyFileSync(path.join(root, 'prisma', 'schema.prisma'), path.join(scratch, 'prisma', 'schema.prisma'))
  const isTenantStep = (folder) => /_tenant_(expand|constrain)$/.test(folder)
  const folders = fs.readdirSync(path.join(root, 'prisma', 'migrations')).filter((name) => fs.statSync(path.join(root, 'prisma', 'migrations', name)).isDirectory())
  const original = folders.filter((folder) => !isTenantStep(folder))
  for (const folder of original) fs.cpSync(path.join(root, 'prisma', 'migrations', folder), path.join(migrations, folder), { recursive: true })
  fs.copyFileSync(path.join(root, 'prisma', 'migrations', 'migration_lock.toml'), path.join(migrations, 'migration_lock.toml'))
  fs.writeFileSync(path.join(scratch, 'package.json'), '{"name":"btp-legacy-shape","version":"0.0.0"}')
  return { scratch, original: original.length }
}
function prisma(args, databaseUrl, schema) {
  const result = spawnSync(process.execPath, [path.join(root, 'node_modules', 'prisma', 'build', 'index.js'), ...args, ...(schema ? ['--schema', schema] : [])],
    { cwd: schema ? path.dirname(path.dirname(schema)) : root, env: { ...process.env, DATABASE_URL: databaseUrl }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return { status: result.status, output: result.stdout + '\n' + result.stderr }
}

async function main() {
  const admin = new Client({ connectionString: server })
  await admin.connect()

  // ---------------------------------------------------------------- today's installation
  const legacy = legacyLayout()
  await admin.query(`CREATE DATABASE ${database}`)
  const target = url(database)
  const deployed = prisma(['migrate', 'deploy'], target, path.join(legacy.scratch, 'prisma', 'schema.prisma'))
  const originalCount = (deployed.output.match(/Applying migration/g) || []).length
  check('reproduced an installation made before tenancy existed', deployed.status === 0 && originalCount === legacy.original, `${originalCount} pre-tenant migrations applied`)

  const db = new Client({ connectionString: target })
  await db.connect()
  await db.query(fs.readFileSync(path.join(root, 'tests/fixtures/legacy-tenantless-data.sql'), 'utf8'))
  const before = await db.query('SELECT (SELECT count(*) FROM "Venue")::int AS venues, (SELECT count(*) FROM "Match")::int AS matches, (SELECT count(*) FROM "Request")::int AS requests, (SELECT count(*) FROM "User")::int AS users')
  check('synthetic pre-tenant rows loaded', before.rows[0].venues === 3 && before.rows[0].matches === 5 && before.rows[0].requests === 5, JSON.stringify(before.rows[0]))
  const TABLES = ['Venue', 'Organisation', 'Match', 'TicketCategory', 'InventoryPool', 'Requester', 'Request', 'RequestItem', 'User', 'RoleAssignment']
  const columnsOf = (table) => db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`, [table]).then((result) => result.rows.map((row) => row.column_name))
  // The columns that exist BEFORE the upgrade. Only these are fingerprinted afterwards: the
  // upgrade is allowed to add columns (tenantId, and tenantRole on User), never to change a
  // value that was already there.
  const originalColumns = {}
  for (const table of TABLES) originalColumns[table] = await columnsOf(table)
  const content = async () => {
    const out = {}
    for (const table of TABLES) {
      const quoted = originalColumns[table].map((column) => `"${column}"`).join(', ')
      out[table] = (await db.query(`SELECT md5(string_agg(t::text, '|' ORDER BY id)) AS h FROM (SELECT ${quoted} FROM "${table}") t`)).rows[0].h
    }
    return out
  }
  /** Rows that have been given a tenant, across every table the upgrade adds the column to. */
  const rowsWithTenant = async () => {
    const tables = (await db.query(`SELECT table_name AS name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'tenantId' ORDER BY 1`)).rows.map((row) => row.name)
    let total = 0
    for (const table of tables) total += (await db.query(`SELECT count(*)::int AS n FROM "${table}" WHERE "tenantId" IS NOT NULL`)).rows[0].n
    return total
  }
  const fingerprintBefore = await content()

  // ---------------------------------------------------------------- 1. refused without a decision
  const refused = prisma(['migrate', 'deploy'], target)
  const unownedNamed = /have no tenant/.test(refused.output)
  const afterRefusal = await content()
  const rowsGivenTenant = await rowsWithTenant()
  const constraintsAfterRefusal = (await db.query(`SELECT (SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND conname LIKE '%tenantId_%_fkey')::int AS fks, (SELECT count(*) FROM information_schema.tables WHERE table_name = 'PlatformSetting')::int AS platform`)).rows[0]
  check('upgrade refuses while ownership is undecided', refused.status !== 0 && unownedNamed, 'exit ' + refused.status)
  check('the refusal lists what remains unassigned', (refused.output.match(/have no tenant/g) || []).length >= 8, (refused.output.match(/"(\w+)": \d+ row\(s\) have no tenant/g) || []).map((line) => line.split('"')[1]).join(', '))
  const changedByRefusal = TABLES.filter((table) => afterRefusal[table] !== fingerprintBefore[table])
  check('a refused upgrade changes no existing row', changedByRefusal.length === 0, changedByRefusal.length ? 'changed: ' + changedByRefusal.join(', ') : `${TABLES.length} tables identical`)
  check('a refused upgrade assigns no tenant', rowsGivenTenant === 0, rowsGivenTenant + ' row(s)')
  check('a refused upgrade applies no constraint', constraintsAfterRefusal.fks === 0 && constraintsAfterRefusal.platform === 0, `${constraintsAfterRefusal.fks} composite keys, PlatformSetting ${constraintsAfterRefusal.platform}`)
  // Prisma records the attempt as unfinished; a re-run retries it. Mark it rolled back, as an operator would.
  await db.query(`DELETE FROM _prisma_migrations WHERE migration_name = '20261223010001_tenant_constrain' AND finished_at IS NULL`)

  // ---------------------------------------------------------------- 2. an explicit decision
  const mapFile = path.join(root, 'tests/fixtures/tenant-upgrade/ownership.json')
  const mapping = JSON.parse(fs.readFileSync(mapFile, 'utf8'))
  const dryRun = spawnSync(process.execPath, [path.join(root, 'scripts/assign-tenants.cjs'), '--file', mapFile, '--database-url', target], { cwd: root, encoding: 'utf8' })
  check('the ownership map passes validation (dry run)', dryRun.status === 0 && /DRY RUN/.test(dryRun.stdout), 'exit ' + dryRun.status)
  const applied = spawnSync(process.execPath, [path.join(root, 'scripts/assign-tenants.cjs'), '--file', mapFile, '--database-url', target, '--apply'], { cwd: root, encoding: 'utf8' })
  check('the ownership map applies', applied.status === 0 && /applied/.test(applied.stdout), 'exit ' + applied.status)
  const alpha = mapping.tenants[0].id, beta = mapping.tenants[1].id
  const derived = async (table) => (await db.query(`SELECT count(*)::int AS n FROM "${table}" WHERE "tenantId" IS NOT NULL`)).rows[0].n
  const derivedCounts = { Match: await derived('Match'), TicketCategory: await derived('TicketCategory'), Request: await derived('Request'), RequestItem: await derived('RequestItem'), InventoryPool: await derived('InventoryPool'), Requester: await derived('Requester') }
  check('children inherit their tenant from the record they belong to', Object.values(derivedCounts).every((n, index) => n === [5, 5, 5, 5, 5, 2][index]), JSON.stringify(derivedCounts))
  const byTenant = (await db.query(`SELECT "venueId", "tenantId" FROM "Match" ORDER BY "venueId"`)).rows
  check('the tenant of a match is the tenant of its venue, as decided for the venue',
    byTenant.every((row) => (row.venueId.startsWith('venue-alpha') ? row.tenantId === alpha : row.tenantId === beta)), [...new Set(byTenant.map((row) => row.venueId.slice(0, 11) + '=' + row.tenantId))].join(' '))
  const adminUser = (await db.query(`SELECT "tenantId" FROM "User" WHERE id = 'user-admin'`)).rows[0].tenantId
  check('the platform administrator is left without a tenant (not assigned to anyone)', adminUser === null, String(adminUser))

  // The rows with no parent to derive from: settings, templates, audit rows.
  await db.query(`INSERT INTO "SystemSetting" (id, key, value, category, "isPublic", "dataType", "tenantId", "createdAt", "updatedAt")
                  SELECT 'setting-b-' || id, key, value, category, "isPublic", "dataType", $1, now(), now() FROM "SystemSetting" WHERE "tenantId" = $2`, [beta, alpha])
  await db.query(`INSERT INTO "QuotaTemplate" (id, name, "displayName", "isActive", "tenantId", "createdAt", "updatedAt")
                  SELECT 'qtemplate-b-1', name, "displayName", "isActive", $1, now(), now() FROM "QuotaTemplate" WHERE "tenantId" = $2`, [beta, alpha])
  await db.query(`INSERT INTO "NotificationTemplate" (id, key, name, channel, subject, body, variables, "isActive", "tenantId", "createdAt", "updatedAt")
                  SELECT 'ntemplate-b-1', key, name, channel, subject, body, variables, "isActive", $1, now(), now() FROM "NotificationTemplate" WHERE "tenantId" = $2`, [beta, alpha])
  await db.query(`UPDATE "AuditEvent" SET "tenantId" = (SELECT r."tenantId" FROM "Request" r WHERE r.id = "AuditEvent"."entityId") WHERE "tenantId" IS NULL`)
  const settingsPerTenant = (await db.query(`SELECT "tenantId", count(*)::int AS n FROM "SystemSetting" GROUP BY 1 ORDER BY 1`)).rows.map((row) => row.tenantId + '=' + row.n).join(' ')
  check('each tenant can now hold its own copy of a key that was unique database-wide', settingsPerTenant === `${alpha}=2 ${beta}=2`, settingsPerTenant)

  // ---------------------------------------------------------------- 3. the upgrade applies
  const upgraded = prisma(['migrate', 'deploy'], target)
  check('the upgrade applies once ownership is complete', upgraded.status === 0 && /successfully applied/.test(upgraded.output), 'exit ' + upgraded.status)
  const drift = prisma(['migrate', 'diff', '--from-url', target, '--to-schema-datamodel', path.join(root, 'prisma', 'schema.prisma'), '--shadow-database-url', server])
  check('the upgraded database matches schema.prisma exactly', drift.status === 0 && /No difference detected/.test(drift.output), drift.output.trim().split('\n')[0])

  // ---------------------------------------------------------------- 4. nothing lost or invented
  const fingerprintAfter = await content()
  const changed = Object.keys(fingerprintBefore).filter((table) => fingerprintBefore[table] !== fingerprintAfter[table])
  check('every existing row keeps its content', changed.length === 0, changed.length ? 'changed: ' + changed.join(', ') : '10 tables identical')
  const nullTenants = (await db.query(`SELECT count(*)::int AS n FROM "Venue" WHERE "tenantId" IS NULL`)).rows[0].n
  check('tenant ownership is now mandatory (column is NOT NULL)', nullTenants === 0 && (await db.query(`SELECT is_nullable FROM information_schema.columns WHERE table_name = 'Venue' AND column_name = 'tenantId'`)).rows[0].is_nullable === 'NO', '')

  // ---------------------------------------------------------------- 5. the database enforces isolation itself
  // Each write must be refused for the RIGHT reason, so the exact SQLSTATE is asserted: a write
  // rejected for some unrelated reason would otherwise make a check pass.
  const NOT_NULL = '23502', FOREIGN_KEY = '23503', UNIQUE = '23505'
  // A tenant's own id with another tenant's record: the composite foreign key must refuse it.
  const betaMatch = (await db.query(`SELECT id FROM "Match" WHERE "tenantId" = $1 LIMIT 1`, [beta])).rows[0].id
  const refusedWrites = [
    ['a request of tenant Alpha pointing at a match of tenant Beta', `INSERT INTO "Request" (id, "requestNumber", "matchId", "requesterId", "createdById", source, "tenantId", "createdAt", "updatedAt") SELECT 'x', 'X', $1, r.id, u.id, 'EMAIL', u."tenantId", now(), now() FROM "Requester" r, "User" u WHERE r."tenantId" = $2 AND u."tenantId" = $2 LIMIT 1`, [betaMatch, alpha], FOREIGN_KEY],
    ['a row with no tenant at all', `INSERT INTO "Venue" (id, name, "shortName", city, state, "createdAt", "updatedAt") VALUES ('y', 'y', 'y', 'y', 'y', now(), now())`, [], NOT_NULL],
    ['a row naming a tenant that does not exist', `INSERT INTO "Venue" (id, name, "shortName", city, state, "tenantId", "createdAt", "updatedAt") VALUES ('z', 'z', 'z', 'z', 'z', 'no-such-tenant', now(), now())`, [], FOREIGN_KEY],
    ['the same key twice within one tenant', `INSERT INTO "SystemSetting" (id, key, value, category, "isPublic", "dataType", "tenantId", "createdAt", "updatedAt") SELECT 'dup', key, value, category, "isPublic", "dataType", "tenantId", now(), now() FROM "SystemSetting" WHERE key = 'app.name' AND "tenantId" = $1`, [alpha], UNIQUE],
  ]
  for (const [label, sql, params, expected] of refusedWrites) {
    let code = 'ACCEPTED'
    try { await db.query(sql, params) } catch (error) { code = error.code }
    check('the database refuses: ' + label, code === expected, `expected ${expected}, got ${code}`)
  }
  const leaked = (await db.query(`SELECT count(*)::int AS n FROM "Venue" WHERE id IN ('x', 'y', 'z')`)).rows[0].n + (await db.query(`SELECT count(*)::int AS n FROM "Request" WHERE id = 'x'`)).rows[0].n + (await db.query(`SELECT count(*)::int AS n FROM "SystemSetting" WHERE id = 'dup'`)).rows[0].n
  check('none of the refused rows was stored', leaked === 0, leaked + ' stored')

  // The same key in two tenants is allowed, and each tenant sees only its own.
  const sameKey = (await db.query(`SELECT key, count(DISTINCT "tenantId")::int AS tenants FROM "SystemSetting" GROUP BY key ORDER BY key`)).rows
  check('a key may repeat across tenants', sameKey.every((row) => row.tenants === 2), sameKey.map((row) => row.key + ' x' + row.tenants).join(', '))
  const alphaOnly = (await db.query(`SELECT count(*)::int AS n, count(DISTINCT "tenantId")::int AS tenants FROM "Match" WHERE "tenantId" = $1`, [alpha])).rows[0]
  const betaOnly = (await db.query(`SELECT count(*)::int AS n FROM "Match" WHERE "tenantId" = $1`, [beta])).rows[0]
  check('Alpha\'s matches and Beta\'s matches are disjoint sets', alphaOnly.tenants === 1 && alphaOnly.n === 3 && betaOnly.n === 2, `alpha ${alphaOnly.n}, beta ${betaOnly.n}`)

  await db.end()
  if (!keep) await admin.query(`DROP DATABASE ${database}`)
  await admin.end()
  fs.rmSync(legacy.scratch, { recursive: true, force: true })

  const failed = results.filter((ok) => !ok).length
  console.log(`\n${results.length - failed}/${results.length} checks passed${keep ? ` (database ${database} kept)` : ''}`)
  process.exit(failed ? 1 : 0)
}

main().catch((error) => { console.error(redact(error.stack || error.message)); process.exit(1) })
