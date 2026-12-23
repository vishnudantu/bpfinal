/**
 * Decides which hostname a request may be believed for, and resolves it to a tenant.
 *
 * Threat model (measured, not assumed): a client that reaches the application directly
 * controls `Host`, `X-Forwarded-Host` and `X-Forwarded-For` in full. A Next.js route
 * handler cannot read the socket peer address, so it cannot tell a proxy's headers from a
 * client's. Therefore no header is trusted because of where it claims to come from:
 *
 * - The hostname is always taken from `Host`. `X-Forwarded-Host` is never consulted, so it
 *   cannot be used to influence tenant resolution at all.
 * - A hostname is only believed if it is one of the application domains the operator
 *   configured (`TRUSTED_HOSTS`). Anything else is rejected before any lookup.
 * - Client addresses from `X-Forwarded-For` are only used when the operator states that a
 *   proxy fronts the application (`TRUST_PROXY=true`); otherwise the direct peer is unknown
 *   and all callers share one rate-limit bucket rather than a spoofable one.
 *
 * There is no default tenant anywhere in this module: an unrecognised host resolves to nothing.
 */

export interface TrustedHostConfig {
  /** Lower-cased application hostnames this deployment answers for. Empty = trust nothing. */
  readonly hosts: readonly string[]
}

export interface TenantDomainMatch {
  /** The configured application domain the host is a subdomain of (or equals). */
  readonly platformDomain: string
  /** Hostname with the platform domain removed, or null for the apex itself. */
  readonly subdomain: string | null
}

export type TenantHostResolution =
  | { readonly kind: 'tenant'; readonly hostname: string; readonly subdomain: string; readonly platformDomain: string }
  | { readonly kind: 'platform'; readonly hostname: string; readonly platformDomain: string }
  | { readonly kind: 'rejected'; readonly reason: 'missing_host' | 'untrusted_host' | 'invalid_subdomain' }

/** Normalises a hostname: lower-case, without a port, without a trailing dot. Null if malformed. */
export function normalizeHostname(value: string | null | undefined): string | null {
  if (!value) return null
  let candidate = value.trim().toLowerCase()
  if (candidate.startsWith('[')) {
    const end = candidate.indexOf(']')
    if (end === -1) return null
    candidate = candidate.slice(0, end + 1)
  } else {
    const colon = candidate.indexOf(':')
    if (colon !== -1) candidate = candidate.slice(0, colon)
  }
  candidate = candidate.replace(/\.+$/, '')
  if (!candidate || candidate.length > 253) return null
  const isDomain = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(candidate)
  const isIpv6 = candidate.startsWith('[') && candidate.endsWith(']') && /^[0-9a-f:]+$/i.test(candidate.slice(1, -1))
  return isDomain || isIpv6 ? candidate : null
}

/** Parses a comma/whitespace separated list of hostnames. Invalid entries are dropped. */
export function parseTrustedHosts(value: string | undefined): string[] {
  if (!value) return []
  return value
    .split(/[,\s]+/)
    .map((entry) => normalizeHostname(entry))
    .filter((entry): entry is string => entry !== null)
}

/**
 * A tenant label: 1..63 chars of letters/digits, with single hyphens only between them.
 * Consecutive hyphens are excluded on purpose: they are the punycode (`xn--`) notation
 * used for international look-alike domains.
 */
const SUBDOMAIN_LABEL = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** Longest valid label is 63 characters. */
const MAX_LABEL_LENGTH = 63
/**
 * Hosts at or under these prefixes belong to the platform, never to a tenant. They are not
 * tenant names, so no session is resolved for a tenant on such a host.
 *
 * Exported so that tenant creation refuses exactly these names: a tenant created under one of
 * them could never be reached, because this resolver would treat its host as the platform.
 */
export const RESERVED_SUBDOMAINS: ReadonlySet<string> = new Set(['www', 'app', 'api', 'staging', 'admin', 'mail', 'static', 'status'])

type PlatformMatch =
  | { readonly outcome: 'platform' }
  | { readonly outcome: 'subdomain'; readonly label: string }
  | { readonly outcome: 'none' }

function matchPlatform(hostname: string, platformDomain: string): PlatformMatch {
  if (hostname === platformDomain) return { outcome: 'platform' }
  if (!hostname.endsWith(`.${platformDomain}`)) return { outcome: 'none' }
  return { outcome: 'subdomain', label: hostname.slice(0, -(platformDomain.length + 1)) }
}

/**
 * Classifies a raw Host header against the configured application domains.
 * A host equal to a platform domain is the platform itself; a single valid label beneath
 * one is a candidate tenant. A host that matches no configured domain is untrusted.
 */
export function resolveTenantHost(rawHost: string | null | undefined, config: TrustedHostConfig): TenantHostResolution {
  const hostname = normalizeHostname(rawHost)
  if (!hostname) return { kind: 'rejected', reason: 'missing_host' }

  const matches = config.hosts
    .map((platformDomain) => ({ platformDomain, match: matchPlatform(hostname, platformDomain) }))
    .filter((entry) => entry.match.outcome !== 'none')
    // Prefer the longest matching platform domain: tenant.a.example.com belongs to a.example.com.
    .sort((left, right) => right.platformDomain.length - left.platformDomain.length)
  const best = matches[0]
  if (!best || best.match.outcome === 'none') return { kind: 'rejected', reason: 'untrusted_host' }

  // A reserved label is infrastructure, never a tenant name: it is served by the platform
  // itself, exactly as the bare domain is, and can never resolve to a tenant.
  if (best.match.outcome === 'platform' || RESERVED_SUBDOMAINS.has(best.match.label)) {
    return { kind: 'platform', hostname, platformDomain: best.platformDomain }
  }
  const label = best.match.label
  if (label.length > MAX_LABEL_LENGTH || !SUBDOMAIN_LABEL.test(label)) {
    return { kind: 'rejected', reason: 'invalid_subdomain' }
  }
  return { kind: 'tenant', hostname, subdomain: label, platformDomain: best.platformDomain }
}
