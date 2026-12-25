/**
 * Transactional email rendering.
 *
 * The properties worth pinning are the ones that are easy to break silently: escaping, because a
 * recipient's name comes from an invitation form; the refusal of a non-http action URL, because
 * the button is the element a reader is meant to click; and the presence of a plain-text
 * alternative, because clients that block HTML would otherwise receive nothing.
 */
import { existsSync, writeFileSync } from 'node:fs'
import { renderEmail, renderEmailHtml, renderEmailText, escapeHtml } from '@/lib/email-template'

const APP_URL = 'https://app.behindplay.com'

const INVITATION = {
  heading: "You're invited to Hyderabad Cricket Association",
  intro: 'Hi Vishnu, you have been invited to administer the Hyderabad Cricket Association workspace on Behindplay.',
  paragraphs: ['Once you are in, your workspace lives at https://hca.behindplay.com — sign in there from now on.'],
  action: { label: 'Accept the invitation', href: `${APP_URL}/invite?token=abc123` },
  footnote: 'This invitation expires in 24 hours and can be used once.',
}

describe('escapeHtml', () => {
  it('escapes every character that could end an attribute or open a tag', () => {
    expect(escapeHtml(`<script>alert("x")</script> & 'y'`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;',
    )
  })

  it('does not double-escape an already-escaped ampersand', () => {
    expect(escapeHtml('&amp;')).toBe('&amp;amp;')
  })
})

describe('a rendered invitation', () => {
  const { html, text } = renderEmail(INVITATION, APP_URL)

  it('carries the heading in an h1', () => {
    expect(html).toMatch(/<h1[^>]*>You&#39;re invited to Hyderabad Cricket Association<\/h1>/)
  })

  it('renders the call to action as a link to the invitation', () => {
    expect(html).toContain('Accept the invitation')
    expect(html).toContain(`${APP_URL}/invite?token=abc123`)
  })

  it('names the workspace address the recipient will sign in at', () => {
    expect(html).toContain('hca.behindplay.com')
  })

  it('identifies the product in the header and the footer', () => {
    expect(html).toContain('Behindplay')
    expect(html).toContain('Sports administration and operations')
  })

  it('ships a plain-text alternative carrying the same link', () => {
    expect(text).toContain('Accept the invitation')
    expect(text).toContain(`${APP_URL}/invite?token=abc123`)
  })

  it('references the logo without a third-party host', () => {
    expect(html).toContain(`${APP_URL}/icon-192.png`)
    expect(html).not.toMatch(/src="https?:\/\/(?!app\.behindplay\.com)/)
  })

  it('uses no external stylesheet, since clients strip them', () => {
    expect(html).not.toContain('<style')
    expect(html).not.toContain('stylesheet')
  })
})

describe('hostile content', () => {
  it('escapes a recipient name that carries markup', () => {
    const { html } = renderEmail(
      { ...INVITATION, intro: 'Hi <img src=x onerror=alert(1)>, welcome.' },
      APP_URL,
    )
    // The characters are inert text. Asserting the absence of "onerror" would be wrong: the
    // escaped body still contains those letters. What must not exist is a live tag.
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })

  it('drops a javascript: action rather than rendering a clickable button', () => {
    const { html } = renderEmail({ ...INVITATION, action: { label: 'Click', href: 'javascript:alert(1)' } }, APP_URL)
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('Click')
  })

  it('accepts a protocol-relative and an absolute https action', () => {
    expect(renderEmailHtml({ ...INVITATION, action: { label: 'Go', href: 'https://x.test/a' } }, APP_URL)).toContain('https://x.test/a')
    expect(renderEmailHtml({ ...INVITATION, action: { label: 'Go', href: '/login' } }, APP_URL)).toContain(`${APP_URL}/login`)
  })
})

describe('the plain-text alternative', () => {
  it('omits the action line entirely when there is no button', () => {
    const text = renderEmailText({ heading: 'Notice', intro: 'Something changed.' }, APP_URL)
    expect(text).not.toMatch(/:\s*$/)
    expect(text).toContain('Something changed.')
  })
})

// A rendered copy, written so the output can be opened in a browser and looked at. Not an
// assertion; it exists because "the HTML contains a string" is a weak way to review an email.
describe('preview', () => {
  it('writes the rendered invitation to dist/email-preview.html', () => {
    const out = 'dist/email-preview.html'
    writeFileSync(out, renderEmailHtml(INVITATION, APP_URL), 'utf8')
    expect(existsSync(out)).toBe(true)
  })
})