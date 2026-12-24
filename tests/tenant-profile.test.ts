/**
 * Tenant profile (lib/tenant-profile), against the REAL tenant extension.
 * Same recording-client harness as the other service suites.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { runWithTenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import { saveTenantProfile, hasTenantProfile, type TenantProfileTx } from '@/lib/tenant-profile'

interface Query { model: string; operation: string; args: Record<string, unknown> }
const sent: Query[] = []
const rows: Record<string, Array<Record<string, unknown>>> = { TenantProfile: [] }

function recordingClient() {
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  const recorder = Prisma.defineExtension({
    name: 'recorder',
    query: {
      $allOperations({ model, operation, args }) {
        const name = String(model)
        const record = (args ?? {}) as Record<string, unknown>
        sent.push({ model: name, operation, args: record })
        if (operation === 'upsert') {
          const where = record.where as Record<string, unknown>
          const data = record.create as Record<string, unknown>
          rows[name] = rows[name] ?? []
          const row = { id: `${name.toLowerCase()}-1`, ...data, tenantId: where.tenantId }
          rows[name].push(row)
          return Promise.resolve(row)
        }
        if (operation === 'findUnique') {
          const where = record.where as Record<string, unknown>
          const hit = (rows[name] ?? []).find((r) => r.tenantId === where.tenantId)
          return Promise.resolve(hit ? { ...hit } : null)
        }
        return Promise.resolve(null)
      },
    },
  })
  return base.$extends(tenantIsolationExtension()).$extends(recorder)
}

const db = recordingClient() as unknown as TenantProfileTx
const asTenant = <T>(tenantId: string, work: () => Promise<T>) => runWithTenantScope({ kind: 'tenant', tenantId }, async () => work())

beforeEach(() => {
  sent.length = 0
  for (const k of Object.keys(rows)) rows[k] = []
})

describe('tenant profile', () => {
  it('upserts a profile for the session tenant, never a caller-supplied id', async () => {
    const p = await asTenant('tenant-alpha', () => saveTenantProfile(db, {
      timeZone: 'Asia/Kolkata', financialYearStartMonth: 4, languages: ['en-IN'], enabledModules: ['cricket', 'selection'], seasonCategories: ['U19'],
    }))
    expect(p.tenantId).toBe('tenant-alpha')
    expect(p.enabledModules).toEqual(['cricket', 'selection'])
  })

  it('reports no profile before setup and true after', async () => {
    expect(await asTenant('tenant-alpha', () => hasTenantProfile(db))).toBe(false)
    await asTenant('tenant-alpha', () => saveTenantProfile(db, { seasonCategories: ['U19'] }))
    expect(await asTenant('tenant-alpha', () => hasTenantProfile(db))).toBe(true)
  })
})
