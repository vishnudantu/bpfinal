#!/usr/bin/env node
// Assigns existing records to tenants, from an explicit owner-provided mapping.
//
// This is the ONLY way existing rows get a tenant. Nothing is inferred: the operator names
// each tenant and the ROOT records (venues, organisations, users, templates, settings) that
// belong to it. Every other row then inherits its tenant from the record it is part of
// (a match from its venue, a request from its match, and so on), which cannot contradict
// the operator's decision.
//
// There is no default tenant. A root record the mapping does not name keeps no tenant, and
// the constrain migration then refuses to apply until it is mapped.
//
// Usage:
//   node scripts/assign-tenants.cjs --file <ownership.json> [--database-url <url>] [--apply]
//
// Without --apply it only reports what WOULD happen and changes nothing.
//
// ownership.json:
// {
//   "tenants": [
//     { "id": "t-alpha", "slug": "alpha", "domain": "alpha", "name": "Alpha Association",
//       "branding": { "logo": null, "primaryColor": "#0284c7", "secondaryColor": "#d97706", "name": "Alpha Association" } }
//   ],
//   "roots": {
//     "t-alpha": {
//       "Venue": ["venue-alpha-1", "venue-alpha-2"],
//       "Organisation": ["org-alpha"],
//       "User": ["user-alpha"],
//       "QuotaTemplate": [], "NotificationTemplate": [], "SystemSetting": []
//     }
//   }
// }
//
// Requirements: the tenant expand migration must already be applied. The mapping must
// reference only ids that exist. A root id may appear under exactly one tenant.
const fs = require('node:fs')
const path = require('node:path')

const ROOT_TABLES = ['Venue', 'Organisation', 'User', 'QuotaTemplate', 'NotificationTemplate', 'SystemSetting', 'RequesterMergeLog']

// Children inherit from this parent, in this order. Each entry only runs once its parent
// table is fully assigned, so a chain (Venue -> Match -> Request -> RequestItem) resolves.
const DERIVED = [
  { table: 'Match', parent: 'Venue', on: 't."venueId" = p.id' },
  { table: 'Requester', parent: 'Organisation', on: 't."organisationId" = p.id' },
  { table: 'MatchSession', parent: 'Match', on: 't."matchId" = p.id' },
  { table: 'TicketCategory', parent: 'Match', on: 't."matchId" = p.id' },
  { table: 'ApprovalWorkflow', parent: 'Match', on: 't."matchId" = p.id' },
  { table: 'QuotaPool', parent: 'Match', on: 't."matchId" = p.id' },
  { table: 'Request', parent: 'Match', on: 't."matchId" = p.id' },
  { table: 'RequestItem', parent: 'Request', on: 't."requestId" = p.id' },
  { table: 'RequestAttachment', parent: 'Request', on: 't."requestId" = p.id' },
  { table: 'RequestComment', parent: 'Request', on: 't."requestId" = p.id' },
  { table: 'RequestReminder', parent: 'Request', on: 't."requestId" = p.id' },
  { table: 'InventoryPool', parent: 'Match', on: 't."matchId" = p.id' },
  { table: 'TicketValidity', parent: 'TicketCategory', on: 't."ticketCategoryId" = p.id' },
  { table: 'TicketSerial', parent: 'InventoryPool', on: 't."inventoryPoolId" = p.id' },
  { table: 'QuotaAllocation', parent: 'QuotaPool', on: 't."quotaPoolId" = p.id' },
  { table: 'QuotaTransfer', parent: 'QuotaPool', on: 't."fromQuotaId" = p.id' },
  { table: 'ApprovalStepDefinition', parent: 'ApprovalWorkflow', on: 't."workflowId" = p.id' },
  { table: 'ApprovalStep', parent: 'Request', on: 't."requestId" = p.id' },
  { table: 'ApprovalDecision', parent: 'ApprovalStep', on: 't."stepId" = p.id' },
  { table: 'Allocation', parent: 'Request', on: 't."requestId" = p.id' },
  { table: 'AllocationItem', parent: 'Allocation', on: 't."allocationId" = p.id' },
  { table: 'DistributionBatch', parent: 'Match', on: 't."matchId" = p.id' },
  { table: 'TicketIssuance', parent: 'AllocationItem', on: 't."allocationItemId" = p.id' },
  { table: 'TicketHandover', parent: 'Match', on: 't."matchId" = p.id' },
  { table: 'TicketReturn', parent: 'TicketIssuance', on: 't."issuanceId" = p.id' },
  { table: 'GateScan', parent: 'Match', on: 't."matchId" = p.id' },
  { table: 'NotificationLog', parent: 'NotificationTemplate', on: 't."templateId" = p.id' },
  { table: 'ImportJob', parent: 'Match', on: 't."matchId" = p.id' },
  { table: 'ImportRow', parent: 'ImportJob', on: 't."importJobId" = p.id' },
  { table: 'ExportJob', parent: 'Match', on: 't."matchId" = p.id' },
  { table: 'AuditEvent', parent: 'Match', on: 't."matchId" = p.id' },
]

const q = (identifier) => `"${identifier.replace(/"/g, '""')}"`
const quote = (text) => `'${String(text).replace(/'/g, "''")}'`
const idList = (ids) => ids.map(quote).join(', ')

function parseArguments(argv) {
  const options = { apply: false, file: null, databaseUrl: process.env.DATABASE_URL }
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--apply') options.apply = true
    else if (argv[index] === '--file') options.file = argv[++index]
    else if (argv[index] === '--database-url') options.databaseUrl = argv[++index]
  }
  return options
}

/** Validates the mapping before anything touches the database. Returns a list of errors. */
function validateMapping(mapping) {
  const errors = []
  if (!mapping || typeof mapping !== 'object') return ['mapping must be a JSON object']
  if (!Array.isArray(mapping.tenants) || mapping.tenants.length === 0) errors.push('mapping.tenants must be a non-empty array')
  if (mapping.roots === undefined || mapping.roots === null || typeof mapping.roots !== 'object') errors.push('mapping.roots must be an object keyed by tenant id')

  const seenIds = new Map()
  const seenSlugs = new Map()
  const seenDomains = new Map()
  for (const tenant of mapping.tenants || []) {
    for (const field of ['id', 'slug', 'domain', 'name']) {
      if (typeof tenant[field] !== 'string' || tenant[field].trim() === '') errors.push(`tenant ${JSON.stringify(tenant.id ?? tenant.name ?? '?')} is missing a valid "${field}"`)
    }
    if (seenIds.has(tenant.id)) errors.push(`tenant id ${tenant.id} is declared more than once`)
    seenIds.set(tenant.id, true)
    for (const [label, seen, value] of [['slug', seenSlugs, tenant.slug], ['domain', seenDomains, tenant.domain]]) {
      if (seen.has(value)) errors.push(`tenant ${label} ${value} is used by more than one tenant`)
      seen.set(value, true)
    }
    if (tenant.domain && tenant.slug && tenant.domain !== tenant.slug) {
      errors.push(`tenant ${tenant.id}: domain (${tenant.domain}) must equal slug (${tenant.slug}); the sign-in host is resolved by slug`)
    }
    if (tenant.id !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(tenant.id)) errors.push(`tenant id ${tenant.id} may only contain letters, digits, hyphens and underscores`)
  }

  const ownerOfRoot = new Map()
  for (const [tenantId, tables] of Object.entries(mapping.roots || {})) {
    if (!seenIds.has(tenantId)) errors.push(`roots name tenant "${tenantId}" which is not declared in mapping.tenants`)
    for (const [table, ids] of Object.entries(tables || {})) {
      if (!ROOT_TABLES.includes(table)) { errors.push(`roots.${tenantId}.${table}: not a root table (allowed: ${ROOT_TABLES.join(', ')})`); continue }
      if (!Array.isArray(ids)) { errors.push(`roots.${tenantId}.${table} must be an array of ids`); continue }
      for (const id of ids) {
        if (typeof id !== 'string' || id === '') { errors.push(`roots.${tenantId}.${table} contains an invalid id`); continue }
        const key = `${table}:${id}`
        if (ownerOfRoot.has(key)) errors.push(`${table} "${id}" is assigned to both ${ownerOfRoot.get(key)} and ${tenantId}`)
        ownerOfRoot.set(key, tenantId)
      }
    }
  }
  return errors
}

function planStatements(mapping) {
  const statements = []
  for (const tenant of mapping.tenants) {
    const branding = tenant.branding || { logo: null, primaryColor: '#0284c7', secondaryColor: '#d97706', name: tenant.name }
    // Insert the tenant if absent; never overwrite an existing tenant's identity. updatedAt has
    // no database default (Prisma maintains @updatedAt in the client), so it is supplied here.
    statements.push({
      label: `tenant ${tenant.id}`,
      sql: `INSERT INTO "Tenant" (id, name, slug, domain, branding, "createdAt", "updatedAt") VALUES (${quote(tenant.id)}, ${quote(tenant.name)}, ${quote(tenant.slug)}, ${quote(tenant.domain)}, ${quote(JSON.stringify(branding))}::jsonb, now(), now()) ON CONFLICT (id) DO NOTHING`,
    })
  }
  for (const [tenantId, tables] of Object.entries(mapping.roots || {})) {
    for (const [table, ids] of Object.entries(tables)) {
      if (!ROOT_TABLES.includes(table) || !Array.isArray(ids) || ids.length === 0) continue
      statements.push({
        label: `${table} <- ${tenantId}`,
        sql: `UPDATE ${q(table)} SET "tenantId" = ${quote(tenantId)} WHERE id IN (${idList(ids)}) AND "tenantId" IS DISTINCT FROM ${quote(tenantId)}`,
        expectCount: ids.length,
      })
    }
  }
  for (const { table, parent, on } of DERIVED) {
    statements.push({
      label: `${table} (from ${parent})`,
      sql: `UPDATE ${q(table)} t SET "tenantId" = p."tenantId" FROM ${q(parent)} p WHERE ${on} AND p."tenantId" IS NOT NULL AND t."tenantId" IS DISTINCT FROM p."tenantId"`,
    })
  }
  return statements
}

async function main() {
  const options = parseArguments(process.argv.slice(2))
  if (!options.file) { console.error('usage: assign-tenants.cjs --file <ownership.json> [--database-url <url>] [--apply]'); return 2 }
  if (!options.databaseUrl) { console.error('DATABASE_URL is required (or pass --database-url)'); return 2 }

  let mapping
  try { mapping = JSON.parse(fs.readFileSync(path.resolve(options.file), 'utf8')) }
  catch (error) { console.error(`cannot read mapping: ${error.message}`); return 2 }

  const errors = validateMapping(mapping)
  if (errors.length > 0) {
    console.error('The ownership mapping is not valid. Nothing was changed:')
    for (const error of errors) console.error(`  - ${error}`)
    return 2
  }

  // pg is a runtime dependency of the application and is present wherever this runs.
  const { Client } = require('pg')
  const client = new Client({ connectionString: options.databaseUrl })
  await client.connect()
  try {
    // Every check and every write happens in one transaction: either all of it applies or none.
    await client.query('BEGIN')
    await client.query('SET LOCAL client_min_messages = warning')

    const { rows: tenantTables } = await client.query(`SELECT to_regclass('public."Tenant"') IS NOT NULL AS present`)
    if (!tenantTables[0].present) {
      console.error('The tenant expand migration has not been applied to this database. Nothing was changed.')
      await client.query('ROLLBACK')
      return 3
    }

    // Every root id in the mapping must exist, and must not already belong to a different tenant.
    const problems = []
    for (const [tenantId, tables] of Object.entries(mapping.roots || {})) {
      for (const [table, ids] of Object.entries(tables)) {
        if (!Array.isArray(ids) || ids.length === 0) continue
        const { rows } = await client.query(`SELECT id, "tenantId" FROM ${q(table)} WHERE id = ANY($1::text[])`, [ids])
        const found = new Map(rows.map((row) => [row.id, row.tenantId]))
        for (const id of ids) {
          if (!found.has(id)) problems.push(`${table} "${id}" does not exist`)
          else if (found.get(id) !== null && found.get(id) !== tenantId) problems.push(`${table} "${id}" already belongs to tenant "${found.get(id)}"`)
        }
      }
    }

    // Run the plan inside the transaction and collect what each statement would do.
    const plan = planStatements(mapping)
    const results = []
    for (const step of plan) {
      const result = await client.query(step.sql)
      results.push({ label: step.label, count: result.rowCount })
    }

    // Report rows that would STILL have no tenant after this mapping, across every tenant-owned table.
    const unowned = []
    const { rows: tenantColumns } = await client.query(`
      SELECT table_name FROM information_schema.columns WHERE table_schema='public' AND column_name='tenantId' ORDER BY table_name`)
    for (const { table_name: tableName } of tenantColumns) {
      const { rows } = await client.query(`SELECT count(*)::int AS n FROM ${q(tableName)} WHERE "tenantId" IS NULL`)
      if (rows[0].n > 0) unowned.push(`${tableName}: ${rows[0].n}`)
    }

    console.log(options.apply ? 'Applying ownership mapping:' : 'DRY RUN - nothing will be changed. Plan:')
    for (const result of results) if (result.count > 0) console.log(`  ${result.label.padEnd(36)} ${result.count} row(s)`)
    if (unowned.length > 0) {
      console.log('')
      console.log('Rows that would STILL have no tenant after this mapping (the constrain step will refuse until they are mapped):')
      for (const line of unowned) console.log(`  ${line}`)
    } else {
      console.log('  (no rows would remain unowned)')
    }

    if (problems.length > 0) {
      console.error('')
      console.error('The mapping references records that do not exist or already belong to another tenant. Nothing was changed:')
      for (const problem of problems) console.error(`  - ${problem}`)
      await client.query('ROLLBACK')
      return 4
    }

    if (!options.apply) { await client.query('ROLLBACK'); console.log('\nRe-run with --apply to commit these changes.'); return 0 }

    await client.query('COMMIT')
    console.log('\nOwnership mapping applied.')
    return 0
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    console.error(`failed, nothing was changed: ${error.message}`)
    return 1
  } finally {
    await client.end()
  }
}

main().then(
  (code) => { process.exitCode = code },
  (error) => { console.error(`failed: ${error.message}`); process.exitCode = 1 },
)
