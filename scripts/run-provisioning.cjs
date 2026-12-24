#!/usr/bin/env node
/**
 * Background provisioning runner (Module 5) — the cron/Job entrypoint that advances every tenant
 * onboarding job that is due. Run it on a short interval:
 *
 *   node scripts/run-provisioning.cjs
 *
 * Each run is idempotent and each step is cheap; failures are recorded with bounded backoff and
 * never re-create the tenant or lose data. It loads the repository's .env files and executes the
 * runner against the database DATABASE_URL points at — the disposable development database when
 * run locally.
 */
const fs = require('node:fs')
const path = require('node:path')

const repoRoot = path.resolve(__dirname, '..')

/** Loads the repository's .env files the same way the rest of the project's scripts do. */
function loadEnvironment() {
  const values = {}
  for (const name of ['.env', '.env.local']) {
    try {
      for (const line of fs.readFileSync(path.join(repoRoot, name), 'utf8').split(/\r?\n/)) {
        if (!line || line.startsWith('#')) continue
        const separator = line.indexOf('=')
        if (separator === -1) continue
        const key = line.slice(0, separator).trim()
        const value = line.slice(separator + 1).trim().replace(/^["']|["']$/g, '')
        if (!(key in values)) values[key] = value
      }
    } catch { /* file not present */ }
  }
  return values
}

function main() {
  Object.assign(process.env, loadEnvironment())

  // The runner lives in TypeScript; execute it the way the project runs its other TS scripts
  // (ts-node as a CommonJS module so the @prisma/client and @ alias chains resolve).
  const tsNodePath = path.join(repoRoot, 'node_modules/ts-node/dist/bin.js')
  const { spawnSync } = require('node:child_process')
  const result = spawnSync(
    process.execPath,
    [tsNodePath, '--compiler-options', '{"module":"CommonJS"}', path.join(repoRoot, 'scripts/run-provisioning-entry.ts')],
    { cwd: repoRoot, stdio: 'inherit' },
  )
  process.exit(result.status === null ? 1 : result.status)
}

main()
