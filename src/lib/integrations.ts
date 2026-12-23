import { prisma } from '@/lib/prisma'
import { currentTenantScope, runWithTenantScope } from '@/lib/tenant-context'
import type { TenantCredential } from '@/lib/webhook-identity'

/**
 * Integration configuration is stored in the database so it can be edited from the
 * Integrations admin page. Environment variables remain the fallback for deployments that
 * prefer secrets outside the database.
 *
 * Two kinds of key live in two different tables, because they have different owners:
 *
 *  - PLATFORM keys (credentials for SMTP, SMS and webhooks) belong to the operator of the
 *    platform. They are stored in PlatformSetting, which no tenant scope can reach.
 *  - The pricing set-off is a tenant's own policy and is stored in that tenant's SystemSetting.
 *
 * A platform setting is only readable when the caller is the platform administrator. A
 * tenant session gets nothing, so a tenant can never read or depend on vendor credentials.
 */

/** Vendor-owned keys. Secrets are masked by the admin route and never returned in clear. */
export const PLATFORM_SETTING_KEYS = [
  'integration.smtp.host', 'integration.smtp.port', 'integration.smtp.secure',
  'integration.smtp.user', 'integration.smtp.password', 'integration.smtp.from',
  'integration.email.enabled', 'integration.sms.enabled', 'integration.whatsapp.enabled',
  'integration.twilio.account_sid', 'integration.twilio.auth_token', 'integration.twilio.from',
] as const

/**
 * Keys that each tenant owns. The District webhook secret is one of them: a sale is of one
 * tenant's inventory, so each tenant that uses District is given its own secret, and the
 * secret presented with a request is what says whose inventory may be sold. It is never
 * inferred from the request.
 */
export const DISTRICT_WEBHOOK_SECRET_KEY = 'integration.district.webhook_secret'
export const TENANT_SETTING_KEYS = ['pricing.complimentary_setoff_per_ticket', DISTRICT_WEBHOOK_SECRET_KEY] as const

/** Every key the Integrations page manages. Kept for callers that enumerate them. */
export const INTEGRATION_KEYS = [...PLATFORM_SETTING_KEYS, ...TENANT_SETTING_KEYS] as const

export type IntegrationConfig = Record<string, string>

const isPlatformSettingKey = (key: string): boolean => (PLATFORM_SETTING_KEYS as readonly string[]).includes(key)
const isTenantSettingKey = (key: string): boolean => (TENANT_SETTING_KEYS as readonly string[]).includes(key)

/** Platform settings. Empty unless the caller is the platform administrator. */
export async function getPlatformConfig(): Promise<IntegrationConfig> {
  if (currentTenantScope().kind !== 'platform') return {}
  const settings = await prisma.platformSetting.findMany({
    where: { key: { in: [...PLATFORM_SETTING_KEYS] } },
    select: { key: true, value: true },
  })
  return Object.fromEntries(settings.map((setting) => [setting.key, setting.value]))
}

/** The current tenant's own settings. Empty outside a tenant scope. */
export async function getTenantConfig(): Promise<IntegrationConfig> {
  const scope = currentTenantScope()
  if (scope.kind !== 'tenant') return {}
  const settings = await prisma.systemSetting.findMany({
    where: { tenantId: scope.tenantId, key: { in: [...TENANT_SETTING_KEYS] } },
    select: { key: true, value: true },
  })
  return Object.fromEntries(settings.map((setting) => [setting.key, setting.value]))
}

/**
 * Every integration value the caller is allowed to see: the tenant's own settings, plus the
 * platform's when the caller is the platform administrator.
 */
export async function getIntegrationConfig(): Promise<IntegrationConfig> {
  const [tenant, platform] = await Promise.all([getTenantConfig(), getPlatformConfig()])
  return { ...platform, ...tenant }
}

/**
 * The District webhook secret stored by every tenant. Only the webhook receiver uses this: it
 * must find which tenant a request is for before any tenant scope exists, so the read spans
 * tenants and runs in the platform scope. It returns this one key and nothing else.
 */
export async function districtWebhookCredentials(): Promise<TenantCredential[]> {
  return runWithTenantScope({ kind: 'platform' }, async () => {
    const settings = await prisma.systemSetting.findMany({
      where: { key: DISTRICT_WEBHOOK_SECRET_KEY },
      select: { tenantId: true, value: true },
    })
    return settings.map((setting) => ({ tenantId: setting.tenantId, secret: setting.value }))
  })
}

/** Saves platform settings. Refuses anything unless the caller is the platform administrator. */
export async function saveIntegrationConfig(values: Record<string, string>): Promise<void> {
  const scope = currentTenantScope()
  // No session: nothing may be saved. (A session of kind `none` never reaches here, but do not rely on that.)
  if (scope.kind === 'none') {
    throw new Error('Integration settings can only be saved by an authenticated administrator')
  }
  for (const [key, value] of Object.entries(values)) {
    if (!INTEGRATION_KEYS.includes(key as (typeof INTEGRATION_KEYS)[number])) continue
    // Masked secrets are left unchanged so the UI can show "configured" without exposing them.
    if (value === '__UNCHANGED__') continue

    if (isPlatformSettingKey(key)) {
      // Vendor credentials: platform administrator only.
      if (scope.kind !== 'platform') continue
      await prisma.platformSetting.upsert({
        where: { key },
        create: { key, value, category: 'Integrations', description: key },
        update: { value },
      })
      continue
    }

    if (isTenantSettingKey(key) && scope.kind === 'tenant') {
      await prisma.systemSetting.upsert({
        where: { tenantId_key: { tenantId: scope.tenantId, key } },
        create: { tenantId: scope.tenantId, key, value, category: 'Pricing', description: key },
        update: { value },
      })
    }
  }
}

export function configValue(config: IntegrationConfig, key: string, envFallback?: string): string {
  return config[key] ?? (envFallback ? process.env[envFallback] ?? '' : '')
}
