import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { requirePlatformAdministrator } from '@/lib/tenant-context'
import { isValidTenantSlug } from '@/lib/platform-onboarding'

const NO_STORE = { 'Cache-Control': 'no-store' } as const

/**
 * GET /api/platform/slug-availability?slug=xxx — real-time, case-insensitive availability of a
 * tenant slug, for the onboarding form. Platform administrator only.
 */
export const GET = withApiHandler(async (request: NextRequest, session) => {
  requirePlatformAdministrator(session)
  const slug = (request.nextUrl.searchParams.get('slug') ?? '').trim().toLowerCase()
  if (!slug) {
    return NextResponse.json({ success: true, available: false, reason: 'empty' }, { headers: NO_STORE })
  }
  if (!isValidTenantSlug(slug)) {
    return NextResponse.json({ success: true, available: false, reason: 'invalid' }, { headers: NO_STORE })
  }
  const existing = await prisma.tenant.findUnique({ where: { slug }, select: { id: true } })
  return NextResponse.json({ success: true, available: !existing, reason: existing ? 'taken' : undefined }, { headers: NO_STORE })
})
