/**
 * The product's name and the text derived from it, in one place.
 *
 * Everything a user or a recipient reads uses these: page titles, documents, notification text
 * and the label an authenticator app shows for an enrolled account. Internal identifiers
 * (cookie names, file-name prefixes, database keys) are deliberately NOT derived from here:
 * they are stable technical references and renaming them would break existing sessions,
 * saved filters and tests for a cosmetic reason.
 */
export const BRAND_NAME = "Behindplay"
export const BRAND_DOMAIN = "behindplay.com"

/** What the product is, for places that need one neutral line (sign-in, exported documents). */
export const BRAND_TAGLINE = "Sports administration and operations"

/**
 * The issuer shown in an authenticator app for an enrolled account.
 *
 * This is the label only. It takes effect for accounts enrolled from now on; an account that is
 * already enrolled keeps the label its authenticator app stored at the time.
 */
export const MFA_ISSUER = BRAND_NAME

/**
 * The `otpauth://` URI an authenticator app scans when an account enrols.
 *
 * Same URI the enrolment page has always produced, with the issuer above in place of the former
 * product name: time-based, HMAC-SHA1, 6 digits, a 30-second step. `accountLabel` is what the
 * authenticator shows for the entry.
 */
export function mfaProvisioningUri(secret: string, accountLabel: string): string {
  const issuer = encodeURIComponent(MFA_ISSUER)
  return `otpauth://totp/${issuer}:${encodeURIComponent(accountLabel)}?secret=${encodeURIComponent(secret)}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`
}
