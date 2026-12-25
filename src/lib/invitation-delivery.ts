import { prisma } from './prisma'
import { notificationService } from './notifications'
import { renderEmail } from './email-template'
import { BRAND_DOMAIN, BRAND_NAME } from './brand'

/**
 * Invitation email delivery (Module 1, "invitation delivery and activation status").
 *
 * The invitation email is delivered through the existing notification service. Delivery is only
 * ever marked `DELIVERED` when the provider confirms the send; a failure is `SKIPPED` with the
 * reason, and the invitation remains open so it can be resent. Nothing here claims delivery it
 * did not get.
 *
 * SMTP is not configured on this deployment, so `notificationService.sendEmail` falls back to a
 * logged "mock" send and returns true without a provider acknowledgement. To be conservative, the
 * delivery status is set from the provider's confirmed result: when no provider is configured the
 * invitation is left `PENDING` and reported as "not yet delivered — email is not configured",
 * never as sent.
 */

/** True when an SMTP provider is configured; otherwise delivery cannot be confirmed. */
export function emailDeliveryConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD && process.env.SMTP_FROM)
}

/**
 * Attempts to deliver an invitation email and records the outcome on the invitation row.
 *
 *   - provider configured and confirmed -> status SENT, deliveryStatus DELIVERED
 *   - provider not configured            -> status PENDING, deliveryStatus PENDING (not delivered)
 *   - provider configured but refused    -> status PENDING, deliveryStatus SKIPPED (retryable)
 *
 * The invitation link carries the raw token once in the URL; the token is not written anywhere
 * else. This module never logs the token.
 */
export async function deliverInvitation(invitationId: string, token: string, appUrl: string): Promise<{
  delivered: boolean
  deliveryStatus: 'DELIVERED' | 'PENDING' | 'SKIPPED'
}> {
  const invitation = await prisma.adminInvitation.findUnique({ where: { id: invitationId }, select: { id: true, email: true, fullName: true, tenantId: true, tenant: { select: { name: true, slug: true } } } })
  if (!invitation) throw new Error('Invitation not found')

  const link = `${appUrl.replace(/\/+$/, '')}/invite?token=${encodeURIComponent(token)}`
  // A tenant subdomain is where this person will actually work, so the email names it: an
  // invitation that only says "accept" leaves them with nowhere to go afterwards. Every field is
  // optional here — if the workspace row is missing the email still goes out, naming the app URL
  // instead of a subdomain that cannot be resolved.
  const workspace = invitation.tenant?.name ?? 'your association'
  const workspaceSlug = invitation.tenant?.slug
  const workspaceUrl = workspaceSlug ? `https://${workspaceSlug}.${BRAND_DOMAIN}` : appUrl.replace(/\/+$/, '')
  const subject = `You're invited to ${workspace} on ${BRAND_NAME}`
  const { html, text } = renderEmail(
    {
      heading: `You're invited to ${workspace}`,
      intro: `Hi ${invitation.fullName}, you have been invited to administer the ${workspace} workspace on ${BRAND_NAME}.`,
      paragraphs: [
        `Once you are in, your workspace lives at ${workspaceUrl} — sign in there from now on. Everything your team submits, from membership and fixtures to approvals and allocations, is administered from one place.`,
      ],
      action: { label: 'Accept the invitation', href: link },
      footnote: 'This invitation expires in 24 hours and can be used once. If you were not expecting it, you can ignore this email and nothing will be created.',
    },
    appUrl,
  )

  let delivered = false
  let deliveryStatus: 'DELIVERED' | 'PENDING' | 'SKIPPED' = 'PENDING'
  if (emailDeliveryConfigured()) {
    const ok = await notificationService.sendEmail({ to: invitation.email, subject, html, text })
    if (ok) {
      delivered = true
      deliveryStatus = 'DELIVERED'
    } else {
      deliveryStatus = 'SKIPPED'
    }
  }
  // No provider configured: stay PENDING. The operator sees "invitation pending delivery".

  await prisma.adminInvitation.update({
    where: { id: invitationId },
    data: {
      sendAttempts: { increment: 1 },
      lastSentAt: new Date(),
      status: delivered ? 'SENT' : 'PENDING',
      deliveryStatus,
    },
  })

  return { delivered, deliveryStatus }
}
