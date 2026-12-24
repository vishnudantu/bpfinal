import nodemailer from 'nodemailer';

/**
 * The application's outbound email transport. Provider-agnostic: it is configured entirely
 * from the environment, so the same build works with any SMTP relay (Brevo, SMTP.org, an
 * internal Postfix, ...). Only the credentials change.
 *
 * Brevo relay (the configured default):
 *   SMTP_HOST=smtp-relay.brevo.com
 *   SMTP_PORT=587
 *   SMTP_SECURE=false            (587 = STARTTLS; use 465 + true for implicit TLS)
 *   SMTP_USER=<login, e.g. login@smtp-brevo.com>
 *   SMTP_PASSWORD=<SMTP key>
 *   SMTP_FROM=<a verified sender address>
 */

/** The transport exists only when a full set of credentials is configured. */
export function smtpConfigured(): boolean {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM } = process.env
  return Boolean(SMTP_HOST && SMTP_USER && SMTP_PASSWORD && SMTP_FROM)
}

function buildTransport() {
  const port = Number(process.env.SMTP_PORT ?? 587)
  const secure = process.env.SMTP_SECURE === 'true' ? true : port === 465
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASSWORD,
    },
    // A mail relay that accepts unknown hosts should not be silently treated as trustworthy:
    // keep Node's default certificate verification.
    tls: { rejectUnauthorized: true },
  })
}

/**
 * Sends one email through the configured relay.
 *
 * Throws when no relay is configured — callers that "fall back to a mock/log send" must check
 * `smtpConfigured()` first, so that "the provider confirmed delivery" and "delivery was skipped
 * because nothing is configured" are never confused.
 */
export const sendEmail = async (to: string, subject: string, html: string, text: string) => {
  if (!smtpConfigured()) throw new Error('SMTP is not configured on this host')
  const transporter = buildTransport()
  const info = await transporter.sendMail({
    from: process.env.SMTP_FROM,
    to,
    subject,
    text,
    html,
  })
  return info
}
