import { AsyncLocalStorage } from 'node:async_hooks'
import { ApiError } from './api-core'

/**
 * Request-scoped tenant context.
 *
 * Every database access in a tenant-scoped request runs inside one of these scopes, and the
 * Prisma tenant extension (lib/tenant-prisma) reads the scope from here. The scope is set
 * once, from the validated server session, and never from request input.
 *
 *  - `tenant`:   the session belongs to an active tenant; every tenant-owned row is restricted to it.
 *  - `platform`: the session is a platform administrator (`SUPER_ADMIN` with no tenant).
 *  - `user`:     one account whose identity was just proven, before any session exists.
 *  - `none`:     no scope has been established. Tenant-owned models are fully blocked.
 *
 * `none` deliberately has no tenant attached. There is no default, fallback or "legacy" tenant.
 */
export type TenantScope =
  | { readonly kind: 'tenant'; readonly tenantId: string }
  | { readonly kind: 'platform' }
  /**
   * One account whose identity has already been proven, before any session exists: the user
   * who just entered a correct password or MFA code. Reaches that account's own row only.
   */
  | { readonly kind: 'user'; readonly userId: string }
  | { readonly kind: 'none' }

const NO_SCOPE: TenantScope = { kind: 'none' }
const storage = new AsyncLocalStorage<TenantScope>()

/** Runs `fn` with `scope` active for the duration of its async work. */
export function runWithTenantScope<T>(scope: TenantScope, fn: () => T): T {
  return storage.run(Object.freeze(scope), fn)
}

/**
 * Runs `fn` as the one account `userId`, whose identity the caller has already verified
 * (correct password at sign-in, a verified MFA code). Used for nothing but that account's own
 * row and its session tokens; it grants no access to any tenant's data.
 */
export function runAsVerifiedUser<T>(userId: string, fn: () => T): T {
  return storage.run(Object.freeze({ kind: 'user', userId }), fn)
}

/** The scope of the current request, or `none` when none has been established. */
export function currentTenantScope(): TenantScope {
  return storage.getStore() ?? NO_SCOPE
}

/** Role that identifies a platform administrator. There is exactly one. */
export const PLATFORM_ADMIN_ROLE = 'SUPER_ADMIN'

/**
 * Derives the scope for an authenticated user.
 *
 * A tenant user must belong to an active tenant. A platform administrator is a user with the
 * platform role and no tenant. Anything else — a user with neither a tenant nor the platform
 * role, or one carrying both — yields `none`, because granting it any tenant would either
 * expose all tenants' data or invent a membership that does not exist.
 */
export function deriveTenantScope(user: {
  readonly tenantId: string | null
  readonly tenantActive: boolean
  readonly roles: readonly string[]
}): TenantScope {
  const isPlatformAdmin = user.roles.includes(PLATFORM_ADMIN_ROLE)
  if (user.tenantId === null) {
    return isPlatformAdmin ? { kind: 'platform' } : { kind: 'none' }
  }
  if (!user.tenantActive) return { kind: 'none' }
  // A platform administrator is, by definition, outside the tenants. A user that claims both
  // is a misconfiguration; treat it as the narrower tenant identity rather than the wider one.
  return { kind: 'tenant', tenantId: user.tenantId }
}

/**
 * Builds the tenant scope that corresponds to an already-resolved session.
 *
 * Used when a session is supplied directly rather than read from a request (the API wrapper's
 * test seam), so that a supplied session is always paired with the scope that belongs to it
 * instead of running unscoped. Production code derives the scope from live database state in
 * lib/auth-server and does not use this.
 */
export function tenantScopeForSession(session: {
  readonly tenantId: string | null
  readonly roles: readonly string[]
}): TenantScope {
  const isPlatformAdmin = session.roles.includes(PLATFORM_ADMIN_ROLE)
  if (session.tenantId === null) return isPlatformAdmin ? { kind: 'platform' } : { kind: 'none' }
  return { kind: 'tenant', tenantId: session.tenantId }
}

/** Runs `fn` in the scope of a supplied session. Test seam for the API wrapper. */
export function runInSessionScope<T>(
  session: { readonly tenantId: string | null; readonly roles: readonly string[] } | null,
  fn: () => T,
): T {
  if (!session) return fn()
  return runWithTenantScope(tenantScopeForSession(session), fn)
}

/**
 * The tenant id of the current request, taken from the active tenant scope.
 *
 * This is the ONLY source of a tenant id for writes. It comes from the validated session, so
 * a caller cannot choose a tenant, and it is by definition the same value the Prisma tenant
 * extension restricts reads to. Throws outside a tenant scope: there is no tenant to write for.
 */
export function requireTenantId(): string {
  const scope = currentTenantScope()
  if (scope.kind === 'tenant') return scope.tenantId
  // Platform administration and tenant administration are separate: a platform administrator
  // has no tenant, so it cannot create or own a tenant's records (accounts, roles, tenants and
  // platform settings are what it administers). Refused explicitly, not reported as a fault.
  if (scope.kind === 'platform') {
    throw new ApiError(403, 'A platform administrator cannot create tenant records: sign in as a user of that tenant')
  }
  throw new ApiError(403, 'A tenant-owned write requires a tenant scope: run inside withSessionScope as a tenant user')
}

/**
 * Adds tenant ownership to the data of a tenant-owned create.
 *
 * `tenantId` is taken from the current request's tenant scope and cannot be supplied by the
 * caller, so request data can never override it. The generic is constrained rather than
 * widened, so Prisma keeps inferring the rest of the input and its return type.
 */
export function ownedByTenant<TData extends object>(data: TData): TData & { tenantId: string } {
  return { ...data, tenantId: requireTenantId() }
}

/**
 * Same as `ownedByTenant`, for every row of a `createMany` or a nested `create: [...]`.
 * The tenant is resolved once, so every row in one write belongs to the same tenant.
 */
export function allOwnedByTenant<TData extends object>(rows: readonly TData[]): Array<TData & { tenantId: string }> {
  const tenantId = requireTenantId()
  return rows.map((row) => ({ ...row, tenantId }))
}

/**
 * Whether the current session is inside a tenant. Destructive operations on a tenant's own
 * records require this in addition to whatever role or permission the route checks.
 *
 * The reason is structural: the platform administrator has no tenant, so its scope is not
 * restricted to one. A delete issued in the platform scope therefore reaches every tenant's
 * rows, and an id taken from a request could name any tenant's record. Platform administration
 * (accounts, roles, tenants, platform settings) and tenant administration are separate.
 */
export function inTenantScope(): boolean {
  return currentTenantScope().kind === 'tenant'
}

/**
 * Refuses, with HTTP 403, unless the session is inside a tenant. For routes that remove or
 * rewrite a tenant's records, so that they can never run unrestricted across tenants.
 */
export function requireTenantScope(): void {
  if (!inTenantScope()) {
    throw new ApiError(403, 'This action belongs to a tenant: sign in as a user of that tenant')
  }
}

/**
 * Whether the session is the platform administrator: the platform role and no tenant.
 *
 * A user that carries the platform role but sits inside a tenant is NOT the platform
 * administrator (see deriveTenantScope): its scope is that tenant's, and granting it platform
 * powers would hand one tenant the platform's tables. Pure.
 */
export function isPlatformAdministrator(session: {
  readonly tenantId: string | null
  readonly roles: readonly string[]
}): boolean {
  return session.tenantId === null && session.roles.includes(PLATFORM_ADMIN_ROLE)
}

/**
 * Throws, with HTTP 403, unless the session is the platform administrator.
 *
 * For routes that manage the platform itself: role and permission definitions, vendor
 * integration credentials, the list of tenants. These are shared by every tenant, so a
 * permission such as `settings:write` — which a tenant role may hold — is not enough to reach
 * them. The data layer refuses these tables to a tenant session as well (lib/tenant-prisma);
 * this guard makes that intent explicit in the route and answers 403 instead of a fault.
 */
export function requirePlatformAdministrator(session: {
  readonly tenantId: string | null
  readonly roles: readonly string[]
}): void {
  if (!isPlatformAdministrator(session)) {
    throw new ApiError(403, 'This action is restricted to the platform administrator')
  }
}
