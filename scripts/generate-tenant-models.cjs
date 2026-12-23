#!/usr/bin/env node
// Regenerates src/lib/tenant-models.ts from prisma/schema.prisma.
// Usage: node scripts/generate-tenant-models.cjs [--check]
//   --check  exit 1 if the generated file is out of date (for CI); writes nothing.
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const schemaPath = path.join(root, 'prisma', 'schema.prisma')
const targetPath = path.join(root, 'src', 'lib', 'tenant-models.ts')

/** Models that hold tenant-owned data for reads but are platform tables for identity. */
const READ_SCOPED_ONLY = ['User']

const schema = fs.readFileSync(schemaPath, 'utf8')
// capture 1: model name, capture 2: the model body up to its closing brace at line start
const models = [...schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)]
  .filter(([, , body]) => /^\s+tenantId\s+/m.test(body))
  .map((match) => match[1])
  .filter((name) => !READ_SCOPED_ONLY.includes(name))
  .sort((a, b) => a.localeCompare(b))

const header = `/**
 * Models whose rows belong to exactly one tenant.
 *
 * GENERATED FILE - do not edit by hand.
 * Source: prisma/schema.prisma (every model declaring a \`tenantId\` field).
 * Regenerate: node scripts/generate-tenant-models.cjs
 *
 * Deliberately excluded because they are platform-wide by design:
 *   Tenant, Role, Permission, RolePermission, RoleAssignment, SessionToken,
 *   and User (an identity table that is tenant-scoped for reads in lib/tenant-prisma).
 */
export const TENANT_OWNED_MODELS = [
`
const footer = `] as const

export type TenantOwnedModel = (typeof TENANT_OWNED_MODELS)[number]

const TENANT_OWNED_MODEL_SET = new Set<string>(TENANT_OWNED_MODELS)

export function isTenantOwnedModel(model: string | undefined): model is TenantOwnedModel {
  return model !== undefined && TENANT_OWNED_MODEL_SET.has(model)
}
`

const content = header + models.map((name) => `  '${name}',`).join('\n') + '\n' + footer

if (process.argv.includes('--check')) {
  const current = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, 'utf8') : ''
  if (current !== content) {
    console.error('src/lib/tenant-models.ts is out of date. Run: node scripts/generate-tenant-models.cjs')
    process.exit(1)
  }
  console.log(`tenant-models.ts is up to date (${models.length} models)`)
  process.exit(0)
}

// Guards against a broken generator writing a broken file: every entry must be a bare model
// name that exists in the schema, or nothing is written.
const declared = new Set([...schema.matchAll(/^model\s+(\w+)\s*\{/gm)].map((match) => match[1]))
const invalid = models.filter((name) => !/^[A-Za-z][A-Za-z0-9]*$/.test(name) || !declared.has(name))
if (models.length === 0 || invalid.length > 0) {
  console.error(`Refusing to write: ${invalid.length} invalid model names: ${invalid.slice(0, 3).join(', ')}`)
  process.exit(1)
}

fs.writeFileSync(targetPath, content)
console.log(`Wrote src/lib/tenant-models.ts (${models.length} tenant-owned models: ${models.slice(0, 4).join(', ')}, ...)`)
