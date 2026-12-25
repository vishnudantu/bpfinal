import { BRAND_DOMAIN, BRAND_NAME, BRAND_TAGLINE } from './brand'

/**
 * Transactional email rendering.
 *
 * Every outbound message goes through `renderEmail`, so there is one place that decides what a
 * Behindplay email looks like. Previously each caller wrote its own `<p>` tags, which is why
 * invitations and password resets arrived as bare lines of text.
 *
 * The constraints that shape this file are email clients, not browsers:
 *
 *  - Layout is table-based. Outlook on Windows renders with Word, which ignores flexbox, grid and
 *    most margin behaviour; nested tables are the only layout that survives it.
 *  - Every style is inline. A `<style>` block is stripped by Gmail's web clip and by many
 *    corporate filters.
 *  - The logo is a small PNG mark plus a text wordmark. The wordmark is the fallback: remote
 *    images are blocked by default in Outlook and often in Gmail, and an email whose header is
 *    an empty box looks like phishing. The text always renders.
 *  - Nothing is loaded from a third party, so no recipient's address book is disclosed to an
 *    analytics service by the act of opening a message.
 *
 * All interpolated values are escaped. Recipient names come from an invitation form and are not
 * trusted.
 */

const COLORS = {
  cyan: '#00AEED',
  violet: '#5C29F4',
  ink: '#0F172A',
  muted: '#64748B',
  surface: '#F8FAFC',
  border: '#E2E8F0',
} as const

const CONTAINER_WIDTH = 600

export interface EmailAction {
  readonly label: string
  readonly href: string
}

export interface EmailContent {
  /** One line at the top of the body, in the heading style. */
  readonly heading: string
  /** The first paragraph, set in the body voice. */
  readonly intro: string
  /** Further paragraphs, each its own block. */
  readonly paragraphs?: readonly string[]
  /** The single call to action. An email with two buttons has no call to action. */
  readonly action?: EmailAction
  /** Small print under the button: an expiry, a caveat, a "you can ignore this" line. */
  readonly footnote?: string
  /** How the message closes. Defaults to the product name. */
  readonly signoff?: string
}

export interface RenderedEmail {
  readonly html: string
  readonly text: string
}

const HTML_ESCAPES: ReadonlyMap<string, string> = new Map([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
  ["'", '&#39;'],
])

/** Escapes text for an HTML body. `&` is replaced first so later replacements are not re-escaped. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES.get(character) ?? character)
}

/**
 * Refuses a `javascript:` or `data:` action URL.
 *
 * The only hrefs are ones this module builds from a configured app URL, but the button is the one
 * element a reader is expected to click, so the scheme is checked rather than assumed.
 */
function safeHref(href: string): string | null {
  const trimmed = href.trim()
  if (!/^(https?:)?\/\//i.test(trimmed) && !trimmed.startsWith('/')) return null
  return trimmed
}

/** Plain-text body, for clients that block HTML and for the multipart alternative. */
export function renderEmailText(content: EmailContent, appUrl: string): string {
  const lines: string[] = [BRAND_NAME, BRAND_TAGLINE, '', content.heading, '', content.intro]
  for (const paragraph of content.paragraphs ?? []) lines.push('', paragraph)
  if (content.action) {
    const href = content.action.href
    lines.push('', `${content.action.label}:`, safeHref(href)?.startsWith('http') ? href : `${appUrl}${href}`)
  }
  if (content.footnote) lines.push('', content.footnote)
  lines.push('', `— ${content.signoff ?? `The ${BRAND_NAME} team`}`)
  lines.push('', `${BRAND_DOMAIN} · ${BRAND_TAGLINE}`)
  return lines.join('\n')
}

/** Absolute URL for a path served by the app, used for the logo and the button. */
function absolute(appUrl: string, path: string): string {
  return path.startsWith('http') ? path : `${appUrl.replace(/\/+$/, '')}${path}`
}

/**
 * The HTML body.
 *
 * Structure, outermost in: a tinted page, a white card, and inside the card a header, a body and
 * a footer separated by rules. Each is its own table row so that a client which drops one
 * section still leaves the others intact.
 */
export function renderEmailHtml(content: EmailContent, appUrl: string): string {
  const action = content.action ? safeHref(content.action.href) : null
  const paragraphs = (content.paragraphs ?? [])
    .map(
      (paragraph) =>
        `<p style="margin:0 0 18px;font-size:15px;line-height:24px;color:${COLORS.ink};">${escapeHtml(paragraph)}</p>`,
    )
    .join('')

  const button = action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 6px;">
  <tr><td align="center" bgcolor="${COLORS.violet}" style="border-radius:8px;">
    <a href="${escapeHtml(absolute(appUrl, action))}" style="display:inline-block;padding:14px 30px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;line-height:1;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(content.action!.label)}</a>
  </td></tr>
</table>`
    : ''

  const footnote = content.footnote
    ? `<p style="margin:14px 0 0;font-size:13px;line-height:20px;color:${COLORS.muted};">${escapeHtml(content.footnote)}</p>`
    : ''

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(content.heading)}</title></head>
<body style="margin:0;padding:0;background:${COLORS.surface};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLORS.surface};padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="${CONTAINER_WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${CONTAINER_WIDTH}px;max-width:100%;background:#ffffff;border:1px solid ${COLORS.border};border-radius:12px;">

<tr><td style="padding:28px 40px 20px;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
    <td style="padding-right:12px;vertical-align:middle;">
      <img src="${escapeHtml(absolute(appUrl, '/icon-192.png'))}" width="36" height="36" alt="${escapeHtml(BRAND_NAME)}" style="display:block;width:36px;height:36px;border:0;border-radius:8px;">
    </td>
    <td style="vertical-align:middle;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:19px;font-weight:700;letter-spacing:-0.3px;color:${COLORS.ink};">${escapeHtml(BRAND_NAME)}</td>
  </tr></table>
</td></tr>

<tr><td style="padding:0 40px;">
  <div style="height:3px;width:56px;background:${COLORS.cyan};border-radius:2px;font-size:0;line-height:0;">&nbsp;</div>
</td></tr>

<tr><td style="padding:22px 40px 8px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <h1 style="margin:0 0 14px;font-size:24px;line-height:32px;font-weight:700;letter-spacing:-0.4px;color:${COLORS.ink};">${escapeHtml(content.heading)}</h1>
  <p style="margin:0 0 18px;font-size:15px;line-height:24px;color:${COLORS.ink};">${escapeHtml(content.intro)}</p>
  ${paragraphs}
  ${button}
  ${footnote}
</td></tr>

<tr><td style="padding:28px 40px 32px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
    <td style="border-top:1px solid ${COLORS.border};padding-top:18px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:19px;color:${COLORS.muted};">
      ${escapeHtml(BRAND_NAME)} &middot; ${escapeHtml(BRAND_TAGLINE)}<br>
      <a href="https://${escapeHtml(BRAND_DOMAIN)}" style="color:${COLORS.cyan};text-decoration:none;">${escapeHtml(BRAND_DOMAIN)}</a>
    </td>
  </tr></table>
</td></tr>

</table>
</td></tr>
</table>
</body></html>`
}

/** Both bodies for one message, ready to hand to the transport. */
export function renderEmail(content: EmailContent, appUrl: string): RenderedEmail {
  return { html: renderEmailHtml(content, appUrl), text: renderEmailText(content, appUrl) }
}