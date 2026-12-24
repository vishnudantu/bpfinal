import { z } from 'zod'
import type { SessionPayload } from '@/lib/auth-client'
import {
  isReservedTenantSlug,
  isValidTenantSlug,
} from '@/lib/platform-onboarding'

/**
 * Client-side rules for the platform onboarding form (POST /api/platform/tenants).
 *
 * These mirror the server's own schema in `lib/platform-onboarding` so a platform administrator
 * is told about a problem as they type rather than after a round trip. They are a convenience,
 * not a gate: the API validates everything again and is the authority. Where a rule can be shared
 * it is imported rather than repeated (the reserved-slug list, the slug grammar, the minimum
 * password length), so the two cannot drift apart. What cannot be shared is the confirm-password
 * field, which exists only on the form.
 *
 * This module is pure: it imports no React and touches no network, so the rules and the access
 * decision below can be unit-tested directly.
 */

/** The platform domain a tenant's address sits beneath; used only for the address illustration. */
export const TENANT_ADDRESS_DOMAIN = 'behindplay.com'

/** True when `value` contains no control character (C0 or DEL), as the server requires of names. */
const hasNoControlCharacter = (value: string) => [...value].every((character) => {
  const code = character.charCodeAt(0)
  return code > 0x1f && code !== 0x7f
})

/** A colour is six hex digits, as the server requires of branding; empty means "use the default". */
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/
const optionalColorField = z.string()
  .refine((value) => value === '' || HEX_COLOR.test(value), 'Use a six-digit hex colour such as #00AEED')

/** Longest valid host label (RFC 1035); the server enforces the same bound. */
const SLUG_MAX_LENGTH = 63

/**
 * The address label, validated exactly as the server validates it and with the server's two
 * distinct messages: a malformed label and a reserved one are different problems.
 *
 * The slug is deliberately NOT lower-cased: it becomes a hostname, so an address must be the one
 * that was asked for. Upper-case input is refused by the API and is refused here too.
 */
const slugField = z.string().trim().min(1, 'Enter an address for the organisation').max(SLUG_MAX_LENGTH, 'Use at most 63 characters')
  .superRefine((slug, context) => {
    // Length and emptiness are already reported above; one problem, one message.
    if (slug.length === 0 || slug.length > SLUG_MAX_LENGTH) return
    if (isReservedTenantSlug(slug)) {
      context.addIssue({ code: 'custom', message: 'That address is reserved and cannot be used for a tenant' })
      return
    }
    if (!isValidTenantSlug(slug)) {
      context.addIssue({ code: 'custom', message: 'Use lower-case letters and digits separated by single hyphens' })
    }
  })

/**
 * The form's schema. Unlike the server's request schema it also carries `confirmPassword`, and
 * the two must agree. The server's messages are reused so the same problem reads the same way
 * wherever it is reported.
 */
export const onboardingFormSchema = z.object({
  organisationName: z.string().trim().min(2, 'Enter at least 2 characters').max(120, 'Enter at most 120 characters')
    .refine(hasNoControlCharacter, 'Must not contain control characters'),
  shortName: z.string().trim().max(60).refine(hasNoControlCharacter, 'Must not contain control characters').optional(),
  associationType: z.string().trim().max(60).optional(),
  sport: z.string().trim().max(60).optional(),
  state: z.string().trim().max(60).optional(),
  slug: slugField,
  administratorFullName: z.string().trim().min(2, 'Enter at least 2 characters').max(150, 'Enter at most 150 characters')
    .refine(hasNoControlCharacter, 'Must not contain control characters'),
  administratorEmail: z.string().trim().email('Enter a valid email address').max(254, 'Enter at most 254 characters'),
  administratorMobileNumber: z.string().trim().max(30).optional(),
  primaryColor: optionalColorField,
  secondaryColor: optionalColorField,
})

export type OnboardingFormValues = z.infer<typeof onboardingFormSchema>

/** The form's fields by name; a server `details[].field` is mapped onto one of these. */
export type OnboardingFormField =
  | 'organisationName'
  | 'shortName'
  | 'associationType'
  | 'sport'
  | 'state'
  | 'slug'
  | 'administratorFullName'
  | 'administratorEmail'
  | 'administratorMobileNumber'
  | 'primaryColor'
  | 'secondaryColor'

/**
 * The fields the API accepts, which is what the form sends. There is no password: the
 * administrator sets one when they accept the invitation. Branding colours travel under
 * `branding` as the API expects.
 */
export interface OnboardingRequestBody {
  organisationName: string
  shortName?: string
  associationType?: string
  sport?: string
  state?: string
  slug: string
  administratorFullName: string
  administratorEmail: string
  administratorMobileNumber?: string
  branding?: { primaryColor?: string; secondaryColor?: string }
}

/**
 * Builds the exact body the API accepts. The API rejects any key other than the ones it lists,
 * so `confirmPassword`/`administratorPassword` are gone, and `branding` is included only when a
 * colour was chosen.
 */
export function toOnboardingRequestBody(values: OnboardingFormValues): OnboardingRequestBody {
  const branding = { primaryColor: values.primaryColor || undefined, secondaryColor: values.secondaryColor || undefined }
  const hasBranding = branding.primaryColor !== undefined || branding.secondaryColor !== undefined
  return {
    organisationName: values.organisationName,
    ...(values.shortName ? { shortName: values.shortName } : {}),
    ...(values.associationType ? { associationType: values.associationType } : {}),
    ...(values.sport ? { sport: values.sport } : {}),
    ...(values.state ? { state: values.state } : {}),
    slug: values.slug,
    administratorFullName: values.administratorFullName,
    administratorEmail: values.administratorEmail,
    ...(values.administratorMobileNumber ? { administratorMobileNumber: values.administratorMobileNumber } : {}),
    ...(hasBranding ? { branding } : {}),
  }
}

/**
 * The role that marks the platform administrator in a session.
 * A tenant administrator holding `settings:write` is not enough, and a tenant user that also
 * carries this role is still a tenant user.
 */
const PLATFORM_ADMINISTRATOR_ROLE = 'SUPER_ADMIN'

/** What the onboarding page should do for a given session state. */
export type OnboardingAccess = 'loading' | 'sign-in' | 'denied' | 'allowed'

/** The minimum a session must expose for the access decision; the full payload satisfies it. */
export type OnboardingSession = Pick<SessionPayload, 'tenantId' | 'roles'>

/**
 * Decides who may see the platform onboarding form.
 *
 * The order is the point. While the session is still loading NOTHING is decided and nothing is
 * redirected: a redirect made before the session is known would send a signed-in platform
 * administrator to the login page on every visit, and a form shown before the session is known
 * would be shown to everyone for a moment. Only once loading has finished:
 *
 *   - no session            -> sign in first, and come back here afterwards;
 *   - inside a tenant       -> denied, whatever roles are held. A tenant user must never see a
 *                              usable form, so the tenant check comes BEFORE the role check;
 *   - no tenant, no role    -> denied;
 *   - no tenant, SUPER_ADMIN -> allowed.
 *
 * This is a UI convenience only. The API enforces the same rule itself on every request, so a
 * person who somehow reaches the form without being allowed gains nothing by submitting it.
 */
export function decideOnboardingAccess(session: OnboardingSession | null, loading: boolean): OnboardingAccess {
  if (loading) return 'loading'
  if (!session) return 'sign-in'
  if (session.tenantId !== null) return 'denied'
  if (!session.roles.includes(PLATFORM_ADMINISTRATOR_ROLE)) return 'denied'
  return 'allowed'
}

/** The sign-in page to send a visitor to, and the path to bring them back to afterwards. */
export const ONBOARDING_PATH = '/platform/onboard'
export const ONBOARDING_SIGN_IN_PATH = `/login?callbackUrl=${encodeURIComponent(ONBOARDING_PATH)}`
