import { z } from 'zod'
import { ApiError } from './api-core'
import { normalizeHostname, resolveTenantHost, RESERVED_SUBDOMAINS } from './tenant-host'

/**
 * Validation for creating a tenant from the platform (lib and route: POST /api/platform/tenants).
 *
 * Everything here is pure. The module decides what a well-formed onboarding request is and
 * classifies a failure into the HTTP status the route answers; it touches no database and reads
 * nothing from the request beyond the value it is given.
 *
 * The request may describe ONLY: the organisation, its address label, and the first
 * administrator of the new tenant. It may not name a role, a permission, a tenant, a host, a
 * domain, or ask for sample data: those are decided by the route from the session and from
 * constants, never from what a caller sends.
 */

/** The role a tenant's first administrator is given. There is one, and it is not the platform's. */
export const TENANT_ADMINISTRATOR_ROLE = 'MATCH_ADMIN'

/**
 * A tenant label: 1..63 characters of lower-case letters and digits, with single hyphens only
 * between them. This is the grammar `lib/tenant-host` accepts for a host label, so a slug that
 * passes here is one host resolution can resolve.
 *
 * Consecutive hyphens are refused: `xn--` is the punycode notation used for international
 * look-alike domains, and a label such as `xn--example` must never name a tenant.
 */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Longest valid host label (RFC 1035); the host resolver enforces the same bound. */
const SLUG_MAX_LENGTH = 63

/**
 * Labels that can never name a tenant.
 *
 * The first group is the host resolver's own list: a tenant created under one of them could
 * never be reached, because its host would be treated as the platform itself. The list is read
 * from the resolver rather than repeated, so the two cannot disagree.
 *
 * The second group is reserved on top of that: other names an operator can reasonably be
 * expected to use for infrastructure, and the addresses a deployment names for its environments
 * (`staging.behindplay.com` is the staging platform's own host).
 */
const ADDITIONALLY_RESERVED_SLUGS: ReadonlySet<string> = new Set([
  'alpha', 'beta', 'demo', 'dev', 'development', 'test', 'testing', 'sandbox', 'preview',
  'prod', 'production', 'live', 'ops', 'ftp', 'smtp', 'pop', 'imap', 'webmail', 'mx',
  'ns', 'ns1', 'ns2', 'cdn', 'assets', 'media', 'files', 'download', 'docs', 'help', 'support',
  'blog', 'shop', 'store', 'login', 'signin', 'sso', 'oauth', 'auth', 'id', 'account',
  'platform', 'root', 'system', 'internal', 'backoffice', 'cpanel', 'webdisk', 'autodiscover',
  'autoconfig', 'localhost', 'behindplay',
  // Module 3: the full reserved-hostname list the SaaS owner must never be able to claim.
  'www', 'app', 'admin', 'api', 'staging', 'status', 'mail', 'portal', 'billing', 'monitoring',
])

/** True when `value` contains no control character (C0 or DEL). */
const hasNoControlCharacter = (value: string) => [...value].every((character) => {
  const code = character.charCodeAt(0)
  return code > 0x1f && code !== 0x7f
})

/** A tenant label that is valid and not reserved. */
export function isValidTenantSlug(slug: string): boolean {
  return slug.length <= SLUG_MAX_LENGTH && SLUG.test(slug) && !isReservedTenantSlug(slug)
}

/** True for a label host resolution would never resolve to a tenant, or that is reserved here. */
export function isReservedTenantSlug(slug: string): boolean {
  return RESERVED_SUBDOMAINS.has(slug) || ADDITIONALLY_RESERVED_SLUGS.has(slug)
}

/** Minimum length of an administrator password set by the platform. */
// Kept for the legacy reset path; the new invitation flow lets the administrator set their own
// password, validated by the centralised password policy (lib/password-policy).
export const MINIMUM_ADMIN_PASSWORD_LENGTH = 16
/** Longest password accepted: bounds the work bcrypt is asked to do (it reads 72 bytes). */
const MAXIMUM_PASSWORD_LENGTH = 128

/**
 * Branding a tenant may start with. The same constraints as the branding a tenant sets for
 * itself (api/tenants/onboard): a colour is six hex digits and a logo is a path to an image
 * file on this origin, so no URL, stylesheet or script can be carried through either.
 */
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/
const SAFE_LOGO = /^\/[^\s"'<>\\#?]*\.(?:png|jpe?g|webp|svg|gif)$/i

const brandingSchema = z.object({
  logoUrl: z.string().trim().max(300).regex(SAFE_LOGO).optional(),
  primaryColor: z.string().regex(HEX_COLOR).optional(),
  secondaryColor: z.string().regex(HEX_COLOR).optional(),
}).strict()

/**
 * The shape of an onboarding request. `.strict()` throughout: a key that is not listed here,
 * such as `roleId`, `tenantId`, `permissions`, `domain`, `host` or `includeSampleData`, is
 * refused rather than ignored, so nothing unasked-for can slip in beside the allowed fields.
 *
 * Every string is trimmed and bounded. The slug is validated by `refine` rather than `regex`
 * alone so a reserved name and a malformed one are both refused here, in one place.
 *
 * The slug is NOT lower-cased for the caller. It becomes a hostname, so an operator who types
 * `Example-Sports` is told to correct it rather than silently given `example-sports`: an address
 * should be the one that was asked for. (The administrator's email is different: an email
 * address is case-insensitive in practice and is normalised, as it is everywhere else in the
 * application, so one account cannot be created twice under two spellings.)
 */
const onboardingSchema = z.object({
  organisationName: z.string().trim().min(2).max(120).refine(hasNoControlCharacter, 'Must not contain control characters'),
  shortName: z.string().trim().max(60).refine(hasNoControlCharacter, 'Must not contain control characters').optional(),
  associationType: z.string().trim().max(60).optional(),
  sport: z.string().trim().max(60).optional(),
  state: z.string().trim().max(60).optional(),
  slug: z.string().trim().max(SLUG_MAX_LENGTH)
    .refine((slug) => SLUG.test(slug), 'Use lower-case letters and digits separated by single hyphens')
    .refine((slug) => !isReservedTenantSlug(slug), 'That address is reserved and cannot be used for a tenant'),
  administratorFullName: z.string().trim().min(2).max(150).refine(hasNoControlCharacter, 'Must not contain control characters'),
  administratorEmail: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  administratorMobileNumber: z.string().trim().max(30).optional(),
  branding: brandingSchema.optional(),
}).strict()

export type OnboardingRequest = z.infer<typeof onboardingSchema>

/** Names of the fields a validation problem is reported against; used for a stable error shape. */
export type OnboardingField =
  | 'organisationName' | 'shortName' | 'associationType' | 'sport' | 'state' | 'slug'
  | 'administratorFullName' | 'administratorEmail' | 'administratorMobileNumber' | 'branding'

/**
 * Parses and validates an onboarding request.
 *
 * Throws `ApiError` (HTTP 400) when the value is not a well-formed request. The error carries
 * one message per field, and never echoes a submitted value: the password in particular is
 * neither named in a message nor included in the details.
 */
export function parseOnboardingRequest(value: unknown): OnboardingRequest {
  const parsed = onboardingSchema.safeParse(value)
  if (parsed.success) return parsed.data
  const details = parsed.error.issues
    // A problem is reported against the field it concerns, and nothing else about the input.
    .map((issue) => ({ field: issue.path.join('.') || 'body', message: issue.message }))
  throw new ApiError(400, 'Invalid onboarding request', details)
}

/** What the route must know about the request's host to accept a platform write. */
export interface PlatformHostConfig {
  /** The application domains this deployment answers for. */
  readonly hosts: readonly string[]
  /** The one host on which the platform administrator may act. */
  readonly administrationHost: string | null
}

/**
 * Throws (HTTP 403) unless `rawHost` is the configured administration host.
 *
 * The session layer already ends a platform session that arrives on any other host, so a request
 * that reaches a route with a platform session was, by construction, sent to this host. This is
 * the same rule stated again where the write happens, so the decision does not depend on that
 * being true: a platform write is made only on the administration host, whatever led up to it.
 *
 * The host is classified with the same resolver sessions use, so "the administration host" means
 * the same thing in both places, and a host that is not trusted is refused here as well.
 */
export function requirePlatformAdministrationHost(rawHost: string | null | undefined, config: PlatformHostConfig): void {
  const resolved = resolveTenantHost(rawHost, { hosts: config.hosts })
  const administration = normalizeHostname(config.administrationHost)
  const onAdministrationHost = resolved.kind === 'platform' && administration !== null && resolved.hostname === administration
  if (!onAdministrationHost) {
    throw new ApiError(403, 'Tenants can only be created from the platform administration address')
  }
}

/** The outcome of the uniqueness checks the route runs before creating anything. */
export type ConflictKind = 'slug' | 'administratorEmail'

/** HTTP 409: something the request asks to create already exists. Names no existing record. */
export class OnboardingConflictError extends ApiError {
  constructor(readonly kind: ConflictKind, message: string, details?: unknown) {
    super(409, message, details)
    this.name = 'OnboardingConflictError'
  }
}
