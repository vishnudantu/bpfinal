/**
 * Venue facilities module (lib/venue-facilities), against the REAL tenant extension.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { runWithTenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import {
  createVenueZone, createVenueAsset, createVenueInspection, createVenueWarranty,
  listVenueZones, listVenueAssets, type VenueFacilitiesTx,
} from '@/lib/venue-facilities'

interface Query { model: string; operation: string; args: Record<string, unknown> }
const sent: Query[] = []
const rows: Record<string, Array<Record<string, unknown>>> = {
  VenueZone: [], VenueAsset: [], VenueInspection: [], VenueWarranty: [], Venue: [], User: [],
}

function created(model: string): Array<Record<string, unknown>> {
  return sent.filter((q) => q.model === model && q.operation === 'create').map((q) => (q.args.data as Record<string, unknown>) ?? {})
}
function conditionsOf(where: Record<string, unknown>): Array<Record<string, unknown>> {
  const own = Object.keys(where).filter((k) => k !== 'AND' && k !== 'OR' && k !== 'NOT').length ? [where] : []
  return [...own, ...(where.AND as Array<Record<string, unknown>> | undefined ?? [])]
}
function valueOf(conds: Array<Record<string, unknown>>, field: string): unknown {
  for (const c of conds) if (c[field] !== undefined) return c[field]
  return undefined
}
function tenantMatches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  const t = valueOf(conditionsOf(where), 'tenantId')
  return t === undefined || row.tenantId === t
}
function scalarMatch(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  for (const key of Object.keys(where)) {
    if (key === 'AND' || key === 'OR' || key === 'NOT') continue
    const expected = where[key]
    if (expected !== null && typeof expected === 'object' && !Array.isArray(expected) && !(expected instanceof Date)) {
      const op = expected as Record<string, unknown>
      if ('lt' in op && !(row[key] as number < (op.lt as number))) return false
      if ('lte' in op && !(row[key] as number <= (op.lte as number))) return false
      if ('gt' in op && !(row[key] as number > (op.gt as number))) return false
      if ('gte' in op && !(row[key] as number >= (op.gte as number))) return false
      continue
    }
    if (row[key] !== expected) return false
  }
  const or = where.OR as Array<Record<string, unknown>> | undefined
  if (or && !or.some((b) => scalarMatch(row, b))) return false
  const and = where.AND as Array<Record<string, unknown>> | undefined
  if (and) return and.every((b) => scalarMatch(row, b))
  return true
}

function recordingClient() {
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  const recorder = Prisma.defineExtension({
    name: 'recorder',
    query: {
      $allOperations({ model, operation, args }) {
        const name = String(model)
        const record = (args ?? {}) as Record<string, unknown>
        sent.push({ model: name, operation, args: record })
        if (operation === 'findFirst') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const hit = (rows[name] ?? []).find((row) => tenantMatches(row, where) && scalarMatch(row, where))
          return Promise.resolve(hit ? { ...hit } : null)
        }
        if (operation === 'findMany') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const select = (record.select ?? {}) as Record<string, boolean>
          const hits = (rows[name] ?? []).filter((row) => tenantMatches(row, where) && scalarMatch(row, where))
          return Promise.resolve(hits.map((row) => Object.keys(select).length ? Object.keys(select).reduce<Record<string, unknown>>((acc, k) => { acc[k] = row[k]; return acc }, {}) : { ...row }))
        }
        if (operation === 'count') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const hits = (rows[name] ?? []).filter((row) => tenantMatches(row, where) && scalarMatch(row, where))
          return Promise.resolve(hits.length)
        }
        if (operation === 'create') {
          const data = (record.data ?? {}) as Record<string, unknown>
          rows[name] = rows[name] ?? []
          const row = { id: `${name.toLowerCase()}-${rows[name].length + 1}`, ...data }
          rows[name].push(row)
          return Promise.resolve(row)
        }
        return Promise.resolve({ count: 0 })
      },
    },
  })
  return base.$extends(tenantIsolationExtension()).$extends(recorder)
}

const db = recordingClient() as unknown as VenueFacilitiesTx
const asTenant = <T>(tenantId: string, work: () => Promise<T>) => runWithTenantScope({ kind: 'tenant', tenantId }, async () => work())
const SESSION = { userId: 'actor-1' }

function seedVenue(id: string, tenantId: string) { rows.Venue.push({ id, name: `Venue ${id}`, tenantId }) }

beforeEach(() => {
  sent.length = 0
  for (const k of Object.keys(rows)) rows[k] = []
})

describe('venue facilities', () => {
  it('creates a venue zone, stamped to the tenant', async () => {
    seedVenue('v1', 'tenant-alpha')
    const zone = await asTenant('tenant-alpha', () => createVenueZone(db, SESSION, {
      venueId: 'v1', zoneType: 'STAND', code: 'A', name: 'North Stand', capacity: 5000,
    }))
    expect(zone.tenantId).toBe('tenant-alpha')
    expect(created('VenueZone')[0]).toMatchObject({ venueId: 'v1', zoneType: 'STAND', code: 'A', tenantId: 'tenant-alpha' })
  })

  it('refuses a duplicate zone code (409)', async () => {
    seedVenue('v1', 'tenant-alpha')
    rows.VenueZone.push({ id: 'z1', venueId: 'v1', code: 'A', tenantId: 'tenant-alpha' })
    await expect(asTenant('tenant-alpha', () => createVenueZone(db, SESSION, {
      venueId: 'v1', zoneType: 'STAND', code: 'A', name: 'Duplicate',
    }))).rejects.toMatchObject({ status: 409 })
  })

  it('creates a venue asset within a zone', async () => {
    rows.VenueZone.push({ id: 'z1', venueId: 'v1', tenantId: 'tenant-alpha' })
    const asset = await asTenant('tenant-alpha', () => createVenueAsset(db, SESSION, {
      zoneId: 'z1', assetType: 'SEAT', code: 'SEAT-A12', name: 'Seat A12',
    }))
    expect(asset.tenantId).toBe('tenant-alpha')
    expect(created('VenueAsset')[0]).toMatchObject({ zoneId: 'z1', assetType: 'SEAT', code: 'SEAT-A12', status: 'ACTIVE', tenantId: 'tenant-alpha' })
  })

  it('records an inspection for an asset', async () => {
    rows.VenueAsset.push({ id: 'a1', tenantId: 'tenant-alpha' })
    const inspection = await asTenant('tenant-alpha', () => createVenueInspection(db, SESSION, {
      assetId: 'a1', inspectionType: 'PRE_EVENT', condition: 'GOOD', fitForUse: true,
    }))
    expect(inspection.inspectorId).toBe('actor-1')
    expect(created('VenueInspection')[0]).toMatchObject({ assetId: 'a1', inspectionType: 'PRE_EVENT', condition: 'GOOD', tenantId: 'tenant-alpha' })
  })

  it('refuses an inspection with neither asset nor zone (400)', async () => {
    await expect(asTenant('tenant-alpha', () => createVenueInspection(db, SESSION, {
      inspectionType: 'SCHEDULED', condition: 'GOOD',
    }))).rejects.toMatchObject({ status: 400 })
  })

  it('creates a warranty for an asset', async () => {
    rows.VenueAsset.push({ id: 'a1', tenantId: 'tenant-alpha' })
    const warranty = await asTenant('tenant-alpha', () => createVenueWarranty(db, SESSION, {
      assetId: 'a1', warrantyType: 'AMC', provider: 'Acme Facilities',
      coverageStart: '2026-01-01', coverageEnd: '2027-01-01',
    }))
    expect(created('VenueWarranty')[0]).toMatchObject({ assetId: 'a1', warrantyType: 'AMC', provider: 'Acme Facilities', tenantId: 'tenant-alpha' })
  })

  it('refuses a warranty with end before start (400)', async () => {
    rows.VenueAsset.push({ id: 'a1', tenantId: 'tenant-alpha' })
    await expect(asTenant('tenant-alpha', () => createVenueWarranty(db, SESSION, {
      assetId: 'a1', warrantyType: 'AMC', provider: 'Acme',
      coverageStart: '2027-01-01', coverageEnd: '2026-01-01',
    }))).rejects.toMatchObject({ status: 400 })
  })
})
