import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

/**
 * Caddy on-demand TLS `ask` endpoint (Module 4, restricted ask).
 *
 * Caddy calls `GET /api/platform/tls-ask/{host}?token={CADDY_ASK_TOKEN}` before it is allowed to
 * obtain an ACME certificate for a tenant subdomain. This endpoint answers 200 only when BOTH:
 *
 *   1. The token matches the host's own `CADDY_ASK_TOKEN` — the endpoint is only reachable from
 *      loopback, but the shared secret means a cert request that did not come from Caddy on
 *      this host (or any leaked knowledge of the path) is refused outright.
 *   2. The host label is a real, active tenant's address.
 *
 * Anything else — missing token, wrong token, unknown host, inactive or absent tenant, or a host
 * that is not a tenant label (platform host, reserved name, marketing domain) — is a refusal,
 * and Caddy will not issue the certificate. This is what keeps on-demand TLS from ever minting
 * certificates for names the platform does not own.
 */

const NO_STORE = { 'Cache-Control': 'no-store' } as const

function constantTimeEqual(a: string, b: string): boolean {
  const bufferA = Buffer.from(a)
  const bufferB = Buffer.from(b)
  if (bufferA.length !== bufferB.length) return false
  let mismatch = 0
  for (let i = 0; i < bufferA.length; i++) {
    mismatch |= bufferA[i] ^ bufferB[i]
  }
  return mismatch === 0
}

export async function GET(request: NextRequest, context: { params: Promise<{ host: string }> }): Promise<NextResponse> {
  const { host } = await context.params
  const expected = process.env.CADDY_ASK_TOKEN
  if (!expected) {
    // The feature is not configured on this host: refuse every issuance rather than open one.
    return NextResponse.json({ ok: false, reason: 'on_demand_tls_not_configured' }, { status: 503, headers: NO_STORE })
  }

  const token = request.nextUrl.searchParams.get('token') ?? ''
  if (token.length === 0 || !constantTimeEqual(token, expected)) {
    return NextResponse.json({ ok: false, reason: 'unauthorised_ask' }, { status: 403, headers: NO_STORE })
  }

  const platformDomain = (process.env.PLATFORM_DOMAIN ?? 'behindtheplay.com').toLowerCase()
  if (!host.toLowerCase().endsWith(`.${platformDomain}`)) {
    return NextResponse.json({ ok: false, reason: 'not_tenant_label' }, { status: 404, headers: NO_STORE })
  }
  const label = host.slice(0, -(platformDomain.length + 1)).toLowerCase()

  const tenant = await prisma.tenant.findFirst({ where: { slug: label }, select: { id: true, isActive: true } })
  if (!tenant || !tenant.isActive) {
    return NextResponse.json({ ok: false, reason: 'tenant_not_active' }, { status: 404, headers: NO_STORE })
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE })
}
