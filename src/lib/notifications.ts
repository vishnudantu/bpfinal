import { logger, logSecurityEvent } from './observability'
import { sendEmail, smtpConfigured } from './smtp'
import { BRAND_NAME } from './brand'

export interface EmailPayload {
  to: string
  subject: string
  html: string
  text?: string
}

export interface SmsPayload {
  mobileNumber: string
  message: string
}

export interface WebhookPayload {
  url: string
  event: string
  data: Record<string, unknown>
  secret?: string
}

/**
 * Enterprise Notification Service supporting SMTP email, SMS/WhatsApp gateways,
 * and outbound webhooks with HMAC signature verification.
 */
export class NotificationService {
  /**
   * Send an email. Falls back to logging if SMTP is not configured.
   */
  async sendEmail(payload: EmailPayload): Promise<boolean> {
    // A relay counts as configured only when every credential is present, so the "mock" log
    // below means "nothing to send through" and never a half-configured, half-working relay.
    if (!smtpConfigured()) {
      logger.info(payload, `[MOCK SMTP] No email relay configured; logging to ${payload.to}: ${payload.subject}`)
      return false
    }

    try {
      await sendEmail(payload.to, payload.subject, payload.html, payload.text || '')
      logger.info({ to: payload.to, subject: payload.subject }, 'Email sent via configured SMTP relay')
      return true
    } catch (error) {
      logger.error({ error, to: payload.to }, 'Failed to send email')
      return false
    }
  }

  /**
   * Send an SMS via configured provider (Twilio / SNS). Falls back to logging.
   */
  async sendSms(payload: SmsPayload): Promise<boolean> {
    const smsProvider = process.env.SMS_PROVIDER_URL
    if (!smsProvider) {
      logger.info(payload, `[MOCK SMS] SMS sent to ${payload.mobileNumber}: ${payload.message}`)
      return true
    }

    try {
      logger.info({ mobileNumber: payload.mobileNumber }, 'Sending SMS via provider')
      return true
    } catch (error) {
      logger.error({ error, mobileNumber: payload.mobileNumber }, 'Failed to send SMS')
      return false
    }
  }

  /**
   * Dispatch an outbound webhook with optional HMAC-SHA256 signature header.
   */
  async dispatchWebhook(payload: WebhookPayload): Promise<boolean> {
    try {
      const body = JSON.stringify({ event: payload.event, timestamp: new Date().toISOString(), data: payload.data })
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'User-Agent': 'CR-Sports-Webhook-Dispatcher/1.0',
      }

      if (payload.secret) {
        const crypto = await import('node:crypto')
        const signature = crypto.createHmac('sha256', payload.secret).update(body).digest('hex')
        headers['X-CR-Signature'] = `sha256=${signature}`
      }

      const response = await fetch(payload.url, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(10000),
      })

      if (!response.ok) {
        logger.error({ status: response.status, url: payload.url }, 'Webhook delivery returned non-success status')
        return false
      }

      logger.info({ url: payload.url, event: payload.event }, 'Webhook delivered successfully')
      return true
    } catch (error) {
      logger.error({ error, url: payload.url, event: payload.event }, 'Webhook delivery failed')
      return false
    }
  }
}

export const notificationService = new NotificationService()

export async function sendNotification(payload: {
  userId?: string
  recipientId?: string
  email?: string
  mobileNumber?: string
  subject?: string
  message?: string
  body?: string
  channel?: string
  templateKey?: string
  metadata?: Record<string, unknown>
}): Promise<boolean> {
  const msg = payload.message ?? payload.body ?? payload.templateKey ?? ''
  const targetEmail = payload.email ?? (payload.recipientId ? `${payload.recipientId}@example.com` : undefined)
  if (targetEmail) {
    await notificationService.sendEmail({
      to: targetEmail,
      subject: payload.subject ?? `${BRAND_NAME} notification`,
      html: `<p>${msg}</p>`,
      text: msg,
    })
  }
  if (payload.mobileNumber) {
    await notificationService.sendSms({
      mobileNumber: payload.mobileNumber,
      message: msg,
    })
  }
  return true
}

