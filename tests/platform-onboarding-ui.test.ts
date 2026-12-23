/**
 * Platform onboarding page (/platform/onboard): who may see the form, and what the form sends.
 *
 * HOW THIS IS TESTED, AND WHY. The project has no component-testing harness: no
 * `@testing-library/react`, no jsdom, and `jest.config.cjs` runs in a `node` environment with
 * `testMatch` limited to `.test.ts` files under `tests/`. Nothing was installed to write this file.
 *
 * So the page's behaviour is tested the way the rest of this suite tests behaviour: through the
 * pure functions the page is built from. The authorization decision is a pure function,
 * `decideOnboardingAccess(session, loading)`, and the page is a literal `switch` over its result:
 * the form component is mounted ONLY in the `'allowed'` branch. Testing the function therefore
 * tests exactly what decides whether the form is rendered or a redirect happens. The schema the
 * form validates with, and the mapping onto the API's request body, are tested alongside it.
 */
import type { SessionPayload } from '@/lib/auth-client'
import {
  decideOnboardingAccess,
  ONBOARDING_PATH,
  ONBOARDING_SIGN_IN_PATH,
  onboardingFormSchema,
  toOnboardingRequestBody,
  type OnboardingFormValues,
} from '@/lib/validation/onboarding-form'
import { safeCallbackPath } from '@/lib/auth-core'
import { parseOnboardingRequest } from '@/lib/platform-onboarding'

/** The platform administrator: no tenant, platform role. */
const PLATFORM_ADMIN: SessionPayload = {
  userId: 'root', email: 'root@platform.test', fullName: 'Platform Admin',
  roles: ['SUPER_ADMIN'], permissions: [], tenantId: null, tenantBranding: null,
}
/** A tenant administrator: inside a tenant. */
const TENANT_USER: SessionPayload = {
  userId: 'match-admin', email: 'admin@alpha.test', fullName: 'Alpha Match Admin',
  roles: ['MATCH_ADMIN'], permissions: [], tenantId: 'tenant-alpha', tenantBranding: null,
}
/** A tenant user that ALSO carries the platform role: a misconfiguration, still a tenant user. */
const TENANT_USER_WITH_SUPER_ADMIN: SessionPayload = { ...TENANT_USER, roles: ['SUPER_ADMIN'] }
/** No tenant and no platform role: nobody in particular. */
const TENANTLESS_WITHOUT_ROLE: SessionPayload = { ...PLATFORM_ADMIN, roles: ['AUDITOR'] }
/** No tenant, no roles at all. */
const TENANTLESS_WITH_NO_ROLES: SessionPayload = { ...PLATFORM_ADMIN, roles: [] }

describe('decideOnboardingAccess: the authorization decision behind /platform/onboard', () => {
  it('(a) makes NO decision and NO redirect while the session is still loading, whoever it will turn out to be', () => {
    // Every loading state must answer 'loading': neither 'sign-in' (which would redirect a
    // signed-in administrator to the login page) nor 'allowed'/'denied' (which would decide
    // before the session is known). The page renders a loading state and nothing else for it.
    expect(decideOnboardingAccess(null, true)).toBe('loading')
    expect(decideOnboardingAccess(PLATFORM_ADMIN, true)).toBe('loading')
    expect(decideOnboardingAccess(TENANT_USER, true)).toBe('loading')
    expect(decideOnboardingAccess(TENANTLESS_WITHOUT_ROLE, true)).toBe('loading')
  })

  it('(b) allows the platform administrator: no tenant, and the SUPER_ADMIN role', () => {
    expect(decideOnboardingAccess(PLATFORM_ADMIN, false)).toBe('allowed')
  })

  it('allows a platform administrator who also holds other roles', () => {
    expect(decideOnboardingAccess({ ...PLATFORM_ADMIN, roles: ['AUDITOR', 'SUPER_ADMIN'] }, false)).toBe('allowed')
  })

  it('(c) denies a tenant user, so the form is never rendered for them', () => {
    expect(decideOnboardingAccess(TENANT_USER, false)).toBe('denied')
  })

  it('(c) denies a tenant user that also carries SUPER_ADMIN: being inside a tenant is not the platform', () => {
    // The role check alone would let this through; the tenant check comes first on purpose.
    expect(decideOnboardingAccess(TENANT_USER_WITH_SUPER_ADMIN, false)).toBe('denied')
  })

  it('(d) denies a session with no tenant but without the SUPER_ADMIN role', () => {
    expect(decideOnboardingAccess(TENANTLESS_WITHOUT_ROLE, false)).toBe('denied')
    expect(decideOnboardingAccess(TENANTLESS_WITH_NO_ROLES, false)).toBe('denied')
  })

  it('(e) sends a visitor with no session to sign in', () => {
    expect(decideOnboardingAccess(null, false)).toBe('sign-in')
  })

  it('the sign-in target carries a callback path that is safe and returns to this page', () => {
    // The login page runs `callbackUrl` through safeCallbackPath; the value sent must survive it
    // and come back as the onboarding path, not fall back to /dashboard.
    const callbackUrl = new URL(ONBOARDING_SIGN_IN_PATH, 'https://behindplay.com').searchParams.get('callbackUrl')
    expect(ONBOARDING_SIGN_IN_PATH.startsWith('/login?callbackUrl=')).toBe(true)
    expect(callbackUrl).toBe(ONBOARDING_PATH)
    expect(safeCallbackPath(callbackUrl)).toBe(ONBOARDING_PATH)
  })
})

describe('onboardingFormSchema: the client mirrors the server rules', () => {
  const valid: OnboardingFormValues = {
    organisationName: 'Alpha Sports', slug: 'alpha-sports', administratorFullName: 'Ada Lovelace',
    administratorEmail: 'ada@example.test', administratorPassword: 'correct-horse-battery',
    confirmPassword: 'correct-horse-battery', primaryColor: '', secondaryColor: '',
  }
  const with_ = (patch: Partial<OnboardingFormValues>): OnboardingFormValues => ({ ...valid, ...patch })
  const issuesOf = (values: OnboardingFormValues) => {
    const result = onboardingFormSchema.safeParse(values)
    return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'))
  }

  it('accepts a well-formed form', () => {
    expect(onboardingFormSchema.safeParse(valid).success).toBe(true)
  })

  it('every value the client accepts is also accepted by the server', () => {
    // The point of mirroring: nothing passes here and is then refused by the API's own parser.
    const accepted = [valid, with_({ primaryColor: '#00AEED', secondaryColor: '#101021' }), with_({ slug: 'a' }), with_({ slug: '2024' })]
    for (const values of accepted) {
      const client = onboardingFormSchema.safeParse(values)
      if (!client.success) throw new Error('the client refused a value this test expects it to accept')
      expect(() => parseOnboardingRequest(toOnboardingRequestBody(client.data))).not.toThrow()
    }
  })

  it('refuses an upper-case slug rather than lower-casing it, as the server does', () => {
    expect(issuesOf(with_({ slug: 'Alpha-Sports' }))).toEqual(['slug'])
  })

  it('refuses a reserved slug', () => {
    expect(issuesOf(with_({ slug: 'platform' }))).toEqual(['slug'])
    expect(issuesOf(with_({ slug: 'www' }))).toEqual(['slug'])
  })

  it.each(['a--b', 'ab-', '-ab', 'alpha sports', 'alpha_sports'])('refuses the malformed slug %p', (slug) => {
    expect(issuesOf(with_({ slug }))).toEqual(['slug'])
  })

  it('bounds the slug at 63 characters', () => {
    expect(issuesOf(with_({ slug: 'a'.repeat(63) }))).toEqual([])
    expect(issuesOf(with_({ slug: 'a'.repeat(64) }))).toEqual(['slug'])
  })

  it('requires a password of at least 16 characters', () => {
    expect(issuesOf(with_({ administratorPassword: 'a'.repeat(15), confirmPassword: 'a'.repeat(15) }))).toEqual(['administratorPassword'])
    expect(issuesOf(with_({ administratorPassword: 'a'.repeat(16), confirmPassword: 'a'.repeat(16) }))).toEqual([])
  })

  it('reports a mismatch between the password and its confirmation', () => {
    const result = onboardingFormSchema.safeParse(with_({ confirmPassword: 'something-else' }))
    expect(result.success).toBe(false)
    if (result.success) return
    expect(result.error.issues).toEqual([expect.objectContaining({ path: ['confirmPassword'], message: 'Passwords do not match' })])
  })

  it('requires the confirmation to be filled in', () => {
    expect(issuesOf(with_({ confirmPassword: '' }))).toEqual(['confirmPassword'])
  })

  it('refuses control characters in the names', () => {
    expect(issuesOf(with_({ organisationName: 'Alpha\u0007Sports' }))).toEqual(['organisationName'])
    expect(issuesOf(with_({ administratorFullName: 'Ada\u001fLovelace' }))).toEqual(['administratorFullName'])
  })

  it('refuses an invalid email', () => {
    expect(issuesOf(with_({ administratorEmail: 'not-an-email' }))).toEqual(['administratorEmail'])
  })

  it('refuses a colour that is not six hex digits', () => {
    expect(issuesOf(with_({ primaryColor: 'red' }))).toEqual(['primaryColor'])
    expect(issuesOf(with_({ secondaryColor: '#fff' }))).toEqual(['secondaryColor'])
  })

  it('treats an empty colour as "use the default", so a form without branding can be submitted', () => {
    // The colour inputs start empty; the fields are optional and must not block a valid submit.
    expect(issuesOf(with_({ primaryColor: '', secondaryColor: '' }))).toEqual([])
  })

  it('names every invalid field at once, so the whole form can be corrected in one pass', () => {
    const result = onboardingFormSchema.safeParse(with_({ organisationName: '', slug: 'Bad Slug', administratorEmail: 'x' }))
    expect(result.success).toBe(false)
    if (result.success) return
    expect(result.error.issues.map((issue) => issue.path.join('.')).sort()).toEqual(['administratorEmail', 'organisationName', 'slug'])
  })
})

describe('toOnboardingRequestBody: what is sent to POST /api/platform/tenants', () => {
  const parsed = (patch: Partial<OnboardingFormValues>) => onboardingFormSchema.parse({
    organisationName: 'Alpha Sports', slug: 'alpha-sports', administratorFullName: 'Ada Lovelace',
    administratorEmail: 'ada@example.test', administratorPassword: 'correct-horse-battery',
    confirmPassword: 'correct-horse-battery', primaryColor: '', secondaryColor: '',
    ...patch,
  })

  it('sends only the keys the API accepts, and never the confirmation field', () => {
    const body: Record<string, unknown> = { ...toOnboardingRequestBody(parsed({})) }
    expect(Object.keys(body).sort()).toEqual(['administratorEmail', 'administratorFullName', 'administratorPassword', 'organisationName', 'slug'])
    expect(body).not.toHaveProperty('confirmPassword')
  })

  it('includes branding only when a colour was chosen', () => {
    expect(toOnboardingRequestBody(parsed({}))).not.toHaveProperty('branding')
    expect(toOnboardingRequestBody(parsed({ primaryColor: '#00AEED' }))).toEqual(expect.objectContaining({ branding: { primaryColor: '#00AEED', secondaryColor: undefined } }))
  })

  it('produces a body the server accepts', () => {
    const body = toOnboardingRequestBody(parsed({ primaryColor: '#00AEED', secondaryColor: '#101021' }))
    expect(() => parseOnboardingRequest(body)).not.toThrow()
  })
})
