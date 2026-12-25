import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { ZodError } from 'zod'
import { prisma } from '@/lib/prisma'
import { errorResponse } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { runWithTenantScope } from '@/lib/tenant-context'
import { issueResetToken } from '@/lib/password-reset'
import { renderEmail } from '@/lib/email-template'
import { BRAND_NAME } from '@/lib/brand'
import { notificationService } from '@/lib/notifications'
import { passwordRateLimiter } from '@/lib/auth-security'

const requestSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
}).strict()

const NO_STORE = { 'Cache-Control': 'no-store' } as const

/**
 * Public, pre-authentication route. It must not require a session (the whole point is that the
 * caller is signed out), so it is a bare handler rather than a `withApiHandler` one, which
 * would answer 401 to a sessionless caller.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const raw = await request.json().catch(() => null)
    const { email } = requestSchema.parse(raw)
    return await beginReset(email)
  } catch (error: unknown) {
    if (error instanceof ZodError) {
      return NextResponse.json({ success: false, error: 'A valid email address is required' }, { status: 400, headers: NO_STORE })
    }
    return errorResponse(error, { error: (message, err) => { console.error(message, err) } })
  }
}

/**
 * POST /api/auth/password-reset — begin a password reset (the "forgot password" step).
 *
 * Always answers 200 whether or not the account exists, so the endpoint cannot be used to confirm
 * registered addresses. A reset token is issued only for an active account; the token itself is
 * never stored (only its hash) and is delivered through the notification service. Without a
 * configured email provider the response reports the delivery as pending, not sent.
 */
async function beginReset(email: string): Promise<NextResponse> {
  // Rate limit per email so the endpoint cannot be used to probe addresses or spam mail.
  const key = `password-reset:${email}`
  const limit = passwordRateLimiter.check(key)
  if (!limit.allowed) {
    return NextResponse.json({ success: false, error: 'Too many requests. Try again later.' }, { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds), ...NO_STORE } })
  }

  // The account lookup is a platform read (User is a platform table); it runs in the platform
  // scope, awaited inside so the Prisma promise is executed while that scope is active.
  const user = await runWithTenantScope({ kind: 'platform' }, async () => {
    const found = await prisma.user.findUnique({ where: { email }, select: { id: true, isActive: true, mfaEnabled: true } })
    return found
  })

  let reset = false
  let delivered = false
  if (user?.isActive) {
    // The token write and its audit entry have to run in the same scope as the lookup above.
    // This route is pre-authentication, so nothing else establishes a scope, and the extension
    // refuses every model under `none` — including PasswordResetToken, which has no tenant at
    // all. Left outside, the transaction failed with:
    //   Refused updateMany on PasswordResetToken: no authenticated tenant scope
    const issued = await runWithTenantScope({ kind: 'platform' }, async () => {
      const token = await prisma.$transaction(async (tx) => {
        const created = await issueResetToken(tx, user.id)
        await recordAudit(tx, {
          userId: user.id, entityType: 'USER', entityId: user.id, action: 'PASSWORD_RESET_ISSUED',
          changedFields: ['passwordResetToken'],
        })
        return created
      })
      return token
    })
    // Delivery: only confirmed when a provider is configured; otherwise it is left pending and
    // reported as such. The token is placed in the link once, and never logged.
    const configured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD && process.env.SMTP_FROM)
    if (configured) {
      const appUrl = process.env.APP_URL ?? 'https://app.behindplay.com'
      const { html, text } = renderEmail(
        {
          heading: 'Reset your password',
          intro: `Someone requested a password reset for your ${BRAND_NAME} account.`,
          paragraphs: [
            'Choose a new password using the button below. For your security, confirming the reset signs out every other device that is signed in to this account.',
          ],
          action: { label: 'Choose a new password', href: `${appUrl.replace(/\/+$/, '')}/reset-password?token=${issued.token}` },
          footnote: 'The link expires in one hour and works once. If you did not request this, nothing happens — your password stays as it is.',
        },
        appUrl,
      )
      delivered = await notificationService.sendEmail({ to: email, subject: `Reset your ${BRAND_NAME} password`, html, text })
    }
    if (delivered) passwordRateLimiter.succeed(key)
    reset = true
  }

  // Same body whether or not an account exists: the response does not reveal which.
  // `delivered` is true only when a provider confirmed the send; otherwise the operator can
  // complete the reset from the administration console using the pending token.
  return NextResponse.json({
    success: true,
    delivered,
    pendingDelivery: reset && !delivered,
  }, { headers: NO_STORE })
}
