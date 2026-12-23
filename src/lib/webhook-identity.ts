import { createHmac, timingSafeEqual } from 'node:crypto'

/** A webhook credential as stored for one tenant. */
export interface TenantCredential {
  readonly tenantId: string
  readonly secret: string
}

/**
 * Compares two secrets in time independent of where they first differ and of their lengths.
 *
 * Both are hashed to a fixed size first. Hashing (rather than truncating or padding) means two
 * different secrets can never compare equal because of how they were normalised.
 */
export function secretEquals(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b))
}

function digest(value: string): Buffer {
  return createHmac('sha256', value).update('credential-comparison').digest()
}

/** HMAC-SHA256 of `body` under `secret`, as a lowercase hex string. */
export function hmacSha256Hex(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body, 'utf8').digest('hex')
}

/**
 * The one tenant a webhook call is made for.
 *
 * Each tenant that uses an integration is given its own secret. The secret presented with the
 * request therefore says whose data the request may touch, and nothing else does: a tenant is
 * never inferred from the request body, so an id in the payload cannot point at another
 * tenant's records.
 *
 * Every candidate is compared, so the time taken does not depend on whether or where a match
 * is found. Pure.
 *
 * @returns the matching tenant, or `null` when the secret matches none, or matches more than
 *          one tenant: a secret shared by two tenants identifies neither.
 */
export function identifyWebhookTenant(presented: string, candidates: readonly TenantCredential[]): TenantCredential | null {
  if (!presented) return null
  const matches = candidates.filter((candidate) => candidate.secret !== '' && secretEquals(presented, candidate.secret))
  return matches.length === 1 ? matches[0] : null
}

/**
 * Whether `provided` is a valid HMAC-SHA256 signature of `rawBody` under `secret`.
 * Accepts the signature with or without a leading `sha256=`.
 */
export function signatureMatches(rawBody: string, secret: string, provided: string): boolean {
  if (!provided || !secret) return false
  return secretEquals(provided.replace(/^sha256=/, ''), hmacSha256Hex(secret, rawBody))
}
