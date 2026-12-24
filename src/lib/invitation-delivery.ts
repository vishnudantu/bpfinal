import { prisma } from './prisma'
import { notificationService } from './notifications'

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
  const invitation = await prisma.adminInvitation.findUnique({ where: { id: invitationId }, select: { id: true, email: true, fullName: true, tenantId: true } })
  if (!invitation) throw new Error('Invitation not found')

  const link = `${appUrl.replace(/\/+$/, '')}/invite?token=${encodeURIComponent(token)}`
  const subject = 'Your invitation to the Behindplay workspace'
  const html = `<p>Hi ${invitation.fullName},</p><p>You have been invited to administer an association workspace.</p><p><a href="${link}">Accept the invitation</a> — it expires in 24 hours.</p>`

  let delivered = false
  let deliveryStatus: 'DELIVERED' | 'PENDING' | 'SKIPPED' = 'PENDING'
  if (emailDeliveryConfigured()) {
    const ok = await notificationService.sendEmail({ to: invitation.email, subject, html })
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
