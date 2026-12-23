import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { withSessionOr } from '@/lib/auth-server'

const NO_STORE = { 'Cache-Control': 'no-store' } as const

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/
const SAFE_LOGO = /^\/[^\s"'<>\\]*\.(?:png|jpe?g|webp|svg|gif)$/i

/**
 * Branding a tenant may set for itself. Everything is constrained:
 *  - colours are 6-digit hex, so no CSS or script can be smuggled through them;
 *  - a logo is a same-origin path to an image file, never an arbitrary URL or scheme;
 *  - the name is bounded and free of control characters.
 */
/** True when `value` contains no control character (C0 or DEL). Written without a regex so the
 *  rejection is explicit and not a pattern the linter flags for embedding control characters. */
const hasNoControlCharacter = (value: string) => [...value].every((character) => {
  const code = character.charCodeAt(0)
  return code > 0x1f && code !== 0x7f
})

const onboardingSchema = z.object({
  institutionName: z.string().trim().min(2).max(120).refine(hasNoControlCharacter, 'Must not contain control characters'),
  logoUrl: z.string().trim().max(300).regex(SAFE_LOGO).optional().or(z.literal('')),
  primaryColor: z.string().regex(HEX_COLOR).optional(),
  secondaryColor: z.string().regex(HEX_COLOR).optional(),
}).strict()

export async function POST(request: NextRequest) {
  try {
    // The tenant is taken from the session, so a tenant can only update its own record.
    return await withSessionOr(
      NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE }),
      async (session) => {
        if (!session.tenantId) {
          return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })
        }

        const parsed = onboardingSchema.safeParse(await request.json().catch(() => null))
        if (!parsed.success) {
          return NextResponse.json(
            { error: 'Invalid branding', details: parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })) },
            { status: 400, headers: NO_STORE },
          )
        }
        const data = parsed.data

        // Re-read the tenant and refuse if it is no longer active: the session may predate
        // a deactivation, and a disabled tenant must not be able to change its record.
        const tenant = await prisma.tenant.findUnique({ where: { id: session.tenantId }, select: { id: true, isActive: true } })
        if (!tenant?.isActive) {
          return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })
        }

        await prisma.tenant.update({
          where: { id: tenant.id },
          data: {
            name: data.institutionName,
            branding: {
              logo: data.logoUrl || null,
              primaryColor: data.primaryColor || '#3b82f6',
              secondaryColor: data.secondaryColor || '#1e40af',
              name: data.institutionName,
            },
          },
        })

        return NextResponse.json({ success: true, message: 'Institution setup complete' }, { headers: NO_STORE })
      },
    )
  } catch (error) {
    console.error('Tenant onboarding error:', error)
    return NextResponse.json({ error: 'Failed to save institution setup' }, { status: 500, headers: NO_STORE })
  }
}
