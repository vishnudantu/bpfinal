import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { runWithTenantScope } from '@/lib/tenant-context'

/**
 * Caddy on-demand TLS "ask" endpoint.
 *
 * Caddy calls this before it will obtain an ACME certificate for any name served by a site that
 * opts in with `tls { on_demand }`. Per `modules/caddytls/ondemand.go`, Caddy runs the configured
 * `on_demand_tls { ask <url> }` string through its replacer — which errors on placeholders it does
 * not know — then sets `?domain=<name>` on the URL and issues a plain GET. Two consequences shape
 * this file and the Caddyfile that calls it:
 *
 *   - the ask URL is a fixed path with no placeholders. `{domain}` is not a Caddy placeholder, and
 *     an unknown one fails the whole Caddyfile, taking every site down with it;
 *   - the requested name arrives in the `domain` query parameter, never in the path.
 *
 * A 2xx allows issuance; any other status cancels it and errors the TLS handshake. Caddy expects
 * the answer in milliseconds, so this is a single indexed read and nothing else.
 */

const NO_STORE = { 'Cache-Control': 'no-store' } as const

// The labels the platform serves itself: www, app, status and staging.
//
// These used to be refused here, on the reasoning that the wildcard tenant site must never obtain
// a certificate for them. That reasoning was wrong and cost an outage. `*.behindplay.com` matches
// `app.behindplay.com` too, so when the wildcard site is present Caddy resolves those names'
// certificates through the on-demand policy — and a refusal left `app`, `www`, `status` and
// `staging` with no certificate at all, while the apex kept serving from one loaded in December.
//
// They are the platform's own names, so granting them is correct. What the endpoint withholds is
// everything that is neither ours nor a live tenant, which is the property that actually matters:
// a name nobody owns can never be granted. Tenant slugs cannot collide with these, because
// onboarding refuses reserved slugs (lib/platform-onboarding).
const MAX_DOMAIN_LENGTH = 253

/** Read per request so the list can be changed without a rebuild; it is a set of a few labels. */
function platformLabels(): Set<string> {
  return new Set(
    (process.env.PLATFORM_HOST_LABELS ?? 'www,app,status,staging')
      .split(',')
      .map((label) => label.trim().toLowerCase())
      .filter(Boolean),
  )
}

// A single DNS label: letters, digits, and interior hyphens. Rejecting anything else at the
// boundary keeps the lookup to the exact shape a tenant slug can take.
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

const askQuerySchema = z.object({
  domain: z.string().trim().min(1).max(MAX_DOMAIN_LENGTH),
})

function deny(reason: string, status: number): NextResponse {
  return NextResponse.json({ ok: false, reason }, { status, headers: NO_STORE })
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requested = request.nextUrl.searchParams.get('domain') ?? ''
  const parsed = askQuerySchema.safeParse({ domain: requested })
  if (!parsed.success) {
    return deny('missing_domain', 400)
  }

  const domain = parsed.data.domain.toLowerCase()
  const platformDomain = (process.env.PLATFORM_DOMAIN ?? 'behindplay.com').toLowerCase()
  const suffix = `.${platformDomain}`

  // The apex itself is not a tenant, and neither is anything outside the platform domain.
  if (!domain.endsWith(suffix)) {
    return deny('not_tenant_label', 403)
  }

  const label = domain.slice(0, -suffix.length)
  if (!DNS_LABEL.test(label)) {
    return deny('invalid_label', 403)
  }

  // The platform's own hosts. Checked before the tenant lookup because they are not tenants.
  if (platformLabels().has(label)) {
    return NextResponse.json({ ok: true }, { headers: NO_STORE })
  }

  try {
    // Caddy sends no session, so this request carries no tenant scope and the extension refuses
    // every query under it ("no authenticated tenant scope" — tenant-prisma checks for a scope
    // before it consults PLATFORM_ONLY_MODELS). Platform scope is the established way for
    // scope-less work to reach a platform table; lib/integrations and lib/provisioning-runner do
    // the same. It is confined to the closure below, which is the only code that runs under it
    // and touches nothing but Tenant.
    const tenant = await runWithTenantScope(
      { kind: 'platform' },
      async () => prisma.tenant.findFirst({ where: { slug: label }, select: { id: true, isActive: true } }),
    )

    // Fail closed: an absent, inactive, or unresolvable tenant is a refusal, never an issuance.
    if (!tenant || !tenant.isActive) {
      return deny('tenant_not_active', 404)
    }

    return NextResponse.json({ ok: true }, { headers: NO_STORE })
  } catch (error) {
    console.error('TLS ask lookup failed', error)
    return deny('lookup_failed', 503)
  }
}