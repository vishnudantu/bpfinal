/**
 * Whether a session may be used on the host a request was sent to.
 *
 * Sign-in resolves the tenant from the validated Host and refuses a user on the wrong one. That
 * is not enough on its own: a session cookie is presented on every later request, so every
 * authenticated request must check the session against its host again. Otherwise a session
 * issued on one tenant's host is accepted on another tenant's, and on the platform's.
 *
 * The rule, for a session whose tenant is `tenantId` (null for the platform administrator):
 *
 *   host is untrusted, malformed or a reserved label   ->  no session
 *   host is a platform host                            ->  platform sessions only, and
 *                                                         only on the administration host
 *   host is a tenant label                             ->  sessions of that tenant only,
 *                                                         and only for an active tenant
 *
 * The platform administrator therefore never operates from a tenant's host, a tenant user
 * never operates from the platform's, and platform administration is reachable only on the
 * one host configured for it: the marketing site, `www` and `status` serve pages, not
 * authenticated administration. The tenant is decided from the session, which was read from
 * the database, never from a header alone.
 */
import { normalizeHostname, resolveTenantHost, type TrustedHostConfig } from './tenant-host'

/** What a session is: the tenant it belongs to, or null for the platform administrator. */
export interface SessionIdentity {
  readonly tenantId: string | null
  readonly roles: readonly string[]
}

export interface SessionHostConfig {
  /** The application domains this deployment answers for. */
  readonly hosts: readonly string[]
  /**
   * The single host on which the platform administrator may act, for example
   * `app.behindplay.com` in production and `staging.behindplay.com` in staging.
   */
  readonly administrationHost: string | null
}

/**
 * Decides whether `session` may be used on `rawHost`. Pure.
 *
 * `hostTenantId` is the id of the active tenant the host names, resolved by the caller against
 * the database, or null when the host names no tenant, the tenant is unknown, or it is disabled.
 */
export function sessionAllowedOnHost(
  session: SessionIdentity,
  rawHost: string | null | undefined,
  config: SessionHostConfig,
  hostTenantId: string | null,
): boolean {
  const host = resolveTenantHost(rawHost, { hosts: config.hosts })
  // An untrusted, malformed host: no identity may be assumed on it.
  if (host.kind === 'rejected') return false

  // The platform itself: only the platform administrator, who belongs to no tenant, and only
  // on the host configured for administration. With none configured, nowhere.
  if (host.kind === 'platform') {
    const administration = normalizeHostname(config.administrationHost)
    return session.tenantId === null && administration !== null && host.hostname === administration
  }

  // A tenant host. The session must belong to exactly the active tenant the host names.
  return hostTenantId !== null && session.tenantId === hostTenantId
}
