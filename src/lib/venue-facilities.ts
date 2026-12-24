import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError } from './api-core'
import { ownedByTenant } from './tenant-context'

/**
 * Venue facilities module (Release 5, J1): venue zones, assets, inspections, and warranties.
 * Zones are physical subdivisions (stands, blocks, gates). Assets are trackable items (seats,
 * lights, generators). Inspections record condition and fitness. Warranties track coverage.
 */

export class VenueFacilitiesError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'VenueFacilitiesError'
  }
}

export const ZONE_TYPES = ['STAND', 'BLOCK', 'ROOM', 'PITCH_SQUARE', 'GATE', 'ENTRANCE', 'EXIT'] as const
export const ASSET_TYPES = ['SEAT', 'LIGHT', 'SPEAKER', 'CAMERA', 'SCOREBOARD', 'FLOODLIGHT', 'GENERATOR', 'OTHER'] as const
export const ASSET_STATUS = ['ACTIVE', 'MAINTENANCE', 'RETIRED', 'DAMAGED'] as const
export const INSPECTION_TYPES = ['SCHEDULED', 'AD_HOC', 'PRE_EVENT', 'POST_EVENT', 'ANNUAL'] as const
export const INSPECTION_CONDITIONS = ['GOOD', 'FAIR', 'POOR', 'CRITICAL'] as const
export const WARRANTY_TYPES = ['MANUFACTURER', 'AMC', 'INSURANCE', 'EXTENDED'] as const

export const createZoneSchema = z.object({
  venueId: z.string().min(1),
  zoneType: z.enum(ZONE_TYPES),
  code: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(200),
  capacity: z.number().int().positive().optional(),
  accessControlled: z.boolean().default(false),
  qrReference: z.string().trim().max(200).optional(),
})

export const createAssetSchema = z.object({
  zoneId: z.string().min(1),
  assetType: z.enum(ASSET_TYPES),
  code: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(200),
  manufacturer: z.string().trim().max(200).optional(),
  model: z.string().trim().max(100).optional(),
  qrReference: z.string().trim().max(200).optional(),
  installedOn: z.coerce.date().optional(),
})

export const createInspectionSchema = z.object({
  assetId: z.string().optional(),
  zoneId: z.string().optional(),
  inspectionType: z.enum(INSPECTION_TYPES),
  condition: z.enum(INSPECTION_CONDITIONS),
  defects: z.record(z.string(), z.unknown()).optional(),
  fitForUse: z.boolean().default(true),
  nextInspectionOn: z.coerce.date().optional(),
  notes: z.string().trim().max(2000).optional(),
})

export const createWarrantySchema = z.object({
  assetId: z.string().min(1),
  warrantyType: z.enum(WARRANTY_TYPES),
  provider: z.string().trim().min(1).max(200),
  reference: z.string().trim().max(100).optional(),
  coverageStart: z.coerce.date(),
  coverageEnd: z.coerce.date(),
  coverage: z.string().trim().max(1000).optional(),
  cost: z.number().positive().optional(),
})

export type VenueFacilitiesTx = Pick<
  Prisma.TransactionClient,
  'venueZone' | 'venueAsset' | 'venueInspection' | 'venueWarranty' | 'venue' | 'user'
>

type Actor = { userId: string }

/** Creates a venue zone (stand, block, gate, etc.). */
export async function createVenueZone(tx: VenueFacilitiesTx, session: Actor, input: unknown) {
  const data = createZoneSchema.parse(input)

  const venue = await tx.venue.findFirst({ where: { id: data.venueId }, select: { id: true } })
  if (!venue) throw new VenueFacilitiesError(404, 'Venue not found')

  const existing = await tx.venueZone.findFirst({
    where: { venueId: data.venueId, code: data.code },
    select: { id: true },
  })
  if (existing) throw new VenueFacilitiesError(409, 'A zone with this code already exists in this venue')

  return tx.venueZone.create({
    data: ownedByTenant({
      venueId: data.venueId,
      zoneType: data.zoneType,
      code: data.code,
      name: data.name,
      capacity: data.capacity ?? null,
      accessControlled: data.accessControlled,
      qrReference: data.qrReference ?? null,
    }),
  })
}

/** Creates a venue asset (seat, light, generator, etc.) within a zone. */
export async function createVenueAsset(tx: VenueFacilitiesTx, session: Actor, input: unknown) {
  const data = createAssetSchema.parse(input)

  const zone = await tx.venueZone.findFirst({ where: { id: data.zoneId }, select: { id: true } })
  if (!zone) throw new VenueFacilitiesError(404, 'Venue zone not found')

  const existing = await tx.venueAsset.findFirst({
    where: { zoneId: data.zoneId, code: data.code },
    select: { id: true },
  })
  if (existing) throw new VenueFacilitiesError(409, 'An asset with this code already exists in this zone')

  return tx.venueAsset.create({
    data: ownedByTenant({
      zoneId: data.zoneId,
      assetType: data.assetType,
      code: data.code,
      name: data.name,
      manufacturer: data.manufacturer ?? null,
      model: data.model ?? null,
      qrReference: data.qrReference ?? null,
      installedOn: data.installedOn ?? null,
      status: 'ACTIVE',
    }),
  })
}

/** Records a venue inspection (scheduled, ad-hoc, pre/post event, annual). */
export async function createVenueInspection(tx: VenueFacilitiesTx, session: Actor, input: unknown) {
  const data = createInspectionSchema.parse(input)

  if (!data.assetId && !data.zoneId) {
    throw new VenueFacilitiesError(400, 'An inspection must reference either an asset or a zone')
  }

  if (data.assetId) {
    const asset = await tx.venueAsset.findFirst({ where: { id: data.assetId }, select: { id: true } })
    if (!asset) throw new VenueFacilitiesError(404, 'Asset not found')
  }

  if (data.zoneId) {
    const zone = await tx.venueZone.findFirst({ where: { id: data.zoneId }, select: { id: true } })
    if (!zone) throw new VenueFacilitiesError(404, 'Venue zone not found')
  }

  return tx.venueInspection.create({
    data: ownedByTenant({
      assetId: data.assetId ?? null,
      zoneId: data.zoneId ?? null,
      inspectionType: data.inspectionType,
      inspectorId: session.userId,
      condition: data.condition,
      defects: (data.defects ?? null) as Prisma.InputJsonValue | typeof Prisma.DbNull,
      fitForUse: data.fitForUse,
      nextInspectionOn: data.nextInspectionOn ?? null,
      notes: data.notes ?? null,
    }),
  })
}

/** Creates a warranty or AMC record for a venue asset. */
export async function createVenueWarranty(tx: VenueFacilitiesTx, session: Actor, input: unknown) {
  const data = createWarrantySchema.parse(input)

  const asset = await tx.venueAsset.findFirst({ where: { id: data.assetId }, select: { id: true } })
  if (!asset) throw new VenueFacilitiesError(404, 'Asset not found')

  if (data.coverageEnd <= data.coverageStart) {
    throw new VenueFacilitiesError(400, 'Coverage end must be after coverage start')
  }

  return tx.venueWarranty.create({
    data: ownedByTenant({
      assetId: data.assetId,
      warrantyType: data.warrantyType,
      provider: data.provider,
      reference: data.reference ?? null,
      coverageStart: data.coverageStart,
      coverageEnd: data.coverageEnd,
      coverage: data.coverage ?? null,
      cost: data.cost != null ? new Prisma.Decimal(data.cost) : null,
    }),
  })
}

/** Lists venue zones for a venue, with asset counts. */
export async function listVenueZones(tx: VenueFacilitiesTx, venueId: string) {
  return tx.venueZone.findMany({
    where: { venueId },
    include: {
      assets: { select: { id: true, status: true } },
    },
    orderBy: { code: 'asc' },
  })
}

/** Lists venue assets for a zone, with inspection and warranty summaries. */
export async function listVenueAssets(tx: VenueFacilitiesTx, zoneId: string) {
  return tx.venueAsset.findMany({
    where: { zoneId },
    include: {
      inspections: { orderBy: { inspectedOn: 'desc' }, take: 3 },
      warranties: { where: { isActive: true }, orderBy: { coverageEnd: 'desc' }, take: 1 },
    },
    orderBy: { code: 'asc' },
  })
}

/** Lists recent inspections, optionally filtered by asset or zone. */
export async function listVenueInspections(
  tx: VenueFacilitiesTx,
  filters?: { assetId?: string; zoneId?: string },
) {
  const where: Record<string, unknown> = {}
  if (filters?.assetId) where.assetId = filters.assetId
  if (filters?.zoneId) where.zoneId = filters.zoneId

  return tx.venueInspection.findMany({
    where,
    include: {
      asset: { select: { id: true, code: true, name: true } },
      inspector: { select: { id: true, fullName: true } },
    },
    orderBy: { inspectedOn: 'desc' },
    take: 100,
  })
}
