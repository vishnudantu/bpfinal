/**
 * Module enforcement (addendum: a tenant chooses which modules it uses at setup; a disabled
 * module is hidden and its routes refuse).
 *
 * The session carries `enabledModules` (the tenant's choice) and `tenantSetupComplete`. A handler
 * that belongs to a module can declare that module, or `withPermission` derives it from the
 * permission prefix. Enforcement is conservative:
 *
 *   - the platform administrator (no tenant) is never gated;
 *   - a tenant that has NOT completed setup is never gated by module (the dashboard redirects it
 *     to setup first; a 403 before setup would be a confusing dead end);
 *   - a tenant that HAS completed setup and did not enable a module is refused (403).
 */

/** The module keys a tenant can enable, matching lib/tenant-profile. */
export const MODULE_KEYS = ['cricket', 'selection', 'ticketing', 'organisation', 'registrations', 'monitoring'] as const
export type ModuleKey = (typeof MODULE_KEYS)[number]

/** Maps a permission to the module whose routes declare it, or null when it is not module-gated. */
export function moduleRequired(permission: string): ModuleKey | null {
  // The cricket domain: people, selection, organisation. Ticketing and its pre-existing modules
  // are deliberately left ungated so the legacy ticket operations never regress.
  if (permission.startsWith('person:')) return 'cricket'
  if (permission.startsWith('selection:')) return 'cricket'
  if (permission.startsWith('org:')) return 'cricket'
  return null
}

/** True when the tenant has enabled `module`, given the session. */
export function isModuleEnabled(
  session: { tenantId: string | null; enabledModules?: string[]; tenantSetupComplete?: boolean },
  module: ModuleKey,
): boolean {
  if (session.tenantId === null) return true
  // Setup not yet completed: don't gate (the dashboard redirects to setup instead).
  if (session.tenantSetupComplete === false) return true
  const enabled = session.enabledModules ?? []
  return enabled.includes(module)
}
