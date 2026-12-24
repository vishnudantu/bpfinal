import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError } from './api-core'
import { requireTenantId } from './tenant-context'

/**
 * The tenant's administrative profile (lib/tenant-profile). One row per tenant, upserted by the
 * tenant's own first-run setup. Values are tenant-owned; the tenant id comes from the session, so
 * a tenant can never write another tenant's profile.
 */

export class TenantProfileError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'TenantProfileError'
  }
}

/** The modules a tenant can enable. New modules append here; a disabled module hides and refuses. */
export const TENANT_MODULES = [
  'cricket',
  'ticketing',
  'organisation',
  'selection',
  'monitoring',
  'registrations',
] as const

export type TenantModule = (typeof TENANT_MODULES)[number]

export const profileSchema = z.object({
  timeZone: z.string().trim().min(1).max(64).optional(),
  financialYearStartMonth: z.number().int().min(1).max(12).optional(),
  languages: z.array(z.string().trim().min(2).max(12)).max(5).default([]),
  enabledModules: z.array(z.enum(TENANT_MODULES)).max(20).default([]),
  seasonCategories: z.array(z.string().trim().min(2).max(20)).max(20).default([]),
})

export type TenantProfileTx = Pick<Prisma.TransactionClient, 'tenantProfile'>

/**
 * Saves (upserts) the tenant's profile. The tenant is the session's own, never a caller-supplied
 * id. Missing fields are left as-is; empty lists are stored as empty.
 */
export async function saveTenantProfile(tx: TenantProfileTx, input: unknown) {
  const data = profileSchema.parse(input)
  const tenantId = requireTenantId()

  return tx.tenantProfile.upsert({
    where: { tenantId },
    create: {
      tenantId,
      timeZone: data.timeZone ?? null,
      financialYearStartMonth: data.financialYearStartMonth ?? null,
      languages: data.languages,
      enabledModules: data.enabledModules,
      seasonCategories: data.seasonCategories,
    },
    update: {
      timeZone: data.timeZone ?? null,
      financialYearStartMonth: data.financialYearStartMonth ?? null,
      languages: data.languages,
      enabledModules: data.enabledModules,
      seasonCategories: data.seasonCategories,
    },
  })
}

/** Whether the tenant has completed first-run setup (a profile row exists). */
export async function hasTenantProfile(tx: TenantProfileTx): Promise<boolean> {
  const tenantId = requireTenantId()
  const profile = await tx.tenantProfile.findUnique({ where: { tenantId }, select: { tenantId: true } })
  return profile !== null
}
