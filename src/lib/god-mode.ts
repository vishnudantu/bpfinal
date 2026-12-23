import type { Prisma } from '@prisma/client'
import { ApiError } from './api'
import { currentTenantScope } from './tenant-context'

/**
 * Exactly the storage this module uses: the three SystemSetting operations it performs.
 * Both `prisma` and an interactive-transaction client satisfy it, so either can be passed,
 * and a test can supply a plain object without a cast.
 */
export interface SettingStore {
  systemSetting: {
    findUnique(args: Prisma.SystemSettingFindUniqueArgs): Promise<{ value: string } | null>
    upsert(args: Prisma.SystemSettingUpsertArgs): Promise<unknown>
    deleteMany(args: Prisma.SystemSettingDeleteManyArgs): Promise<{ count: number }>
  }
}

const key = 'approvals.god_mode_user_id'

/**
 * The tenant a GOD-mode change applies to.
 *
 *   tenant session     always the session tenant. A value passed by the caller is ignored, so
 *                      no tenant administrator can reach another tenant's designation.
 *   platform admin     has no tenant of its own, so it names the tenant of the user it is
 *                      managing — a value the route read from that user's row, not a request.
 *   anything else      refused. There is no default tenant.
 */
function resolveTenant(explicitTenantId: string | null | undefined): string {
  const scope = currentTenantScope()
  if (scope.kind === 'tenant') return scope.tenantId
  if (scope.kind === 'platform') {
    if (!explicitTenantId) {
      throw new ApiError(400, 'GOD Mode belongs to a tenant: supply the tenant of the user being managed')
    }
    return explicitTenantId
  }
  throw new ApiError(403, 'GOD Mode can only be changed by a tenant administrator or the platform administrator')
}

/**
 * The tenant a GOD-mode read concerns.
 *
 *   tenant session     the session tenant; a value passed by the caller is ignored.
 *   platform admin     the tenant of the user it is looking at, which the route read from that
 *                      user's row. Without it there is nothing to look at.
 */
function resolveReadTenant(explicitTenantId: string | null | undefined): string | undefined {
  const scope = currentTenantScope()
  if (scope.kind === 'tenant') return scope.tenantId
  // A platform administrator managing another platform administrator (no tenant): nothing to read.
  if (scope.kind === 'platform') return explicitTenantId ?? undefined
  return undefined
}

/** The account designated in the tenant the caller is acting in, if any. */
export async function godModeUser(db: SettingStore, tenantId?: string | null): Promise<string | undefined> {
  const resolved = resolveReadTenant(tenantId)
  if (!resolved) return undefined
  const setting = await db.systemSetting.findUnique({
    where: { tenantId_key: { tenantId: resolved, key } },
    select: { value: true },
  })
  return setting?.value
}

export async function setGodMode(db: SettingStore, userId: string, enabled: boolean, tenantId?: string | null): Promise<void> {
  const resolved = resolveTenant(tenantId)
  const where = { tenantId_key: { tenantId: resolved, key } }
  if (!enabled) {
    await db.systemSetting.deleteMany({ where: { ...where, value: userId } })
    return
  }
  const existing = await db.systemSetting.findUnique({ where, select: { id: true, value: true } })
  if (existing && existing.value !== userId) {
    throw new ApiError(409, 'Disable GOD Mode on the current user before enabling it on another account.')
  }
  await db.systemSetting.upsert({
    where,
    create: { tenantId: resolved, key, value: userId, category: 'APPROVALS', isPublic: false },
    update: { value: userId },
  })
}
