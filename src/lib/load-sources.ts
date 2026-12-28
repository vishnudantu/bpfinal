/**
 * Loads several sources independently, so one refusal limits the page instead of blanking it.
 *
 * The pattern this replaces fetched a list of endpoints into a single `Promise.all` that rejected
 * on the first failure. One 403 — typically an endpoint needing a permission the current role does
 * not hold — discarded data that had loaded perfectly well, and the screen said only that something
 * had failed.
 *
 * The distinction that matters is between a source that is *unavailable* and one that is *not
 * yours*. A refused permission is expected for some roles and should be explained; a connection
 * failure is a fault and should be reported as one. `explainRefusal` draws that line.
 */

export type SourceResult<T> =
  | { readonly ok: true; readonly data: T }
  // `ok: false` is present so the union discriminates. Without it `.ok` is not a property of
  // every variant and TypeScript refuses to narrow on it.
  | { readonly ok: false; readonly status: number }

/**
 * Fetch one source. Never throws: a rejection is reported as a status so the caller can carry on
 * with whatever else arrived.
 */
export async function loadSource<T>(url: string): Promise<SourceResult<T>> {
  try {
    const response = await fetch(url, { cache: "no-store" })
    if (!response.ok) return { ok: false, status: response.status }
    return { ok: true, data: (await response.json()) as T }
  } catch {
    return { ok: false, status: 0 }
  }
}

/**
 * A sentence about one refused source, in terms a person can act on.
 *
 * "Forbidden" tells an association administrator nothing. Naming what they cannot do, and who can
 * grant it, is the difference between a dead end and a next step.
 */
export function explainRefusal(label: string, status: number): string {
  if (status === 403) return `${label} is not available to your role — ask your association administrator for access`
  if (status === 401) return `your session has expired — sign in again to load ${label.toLowerCase()}`
  if (status === 0) return `${label} could not be reached`
  return `${label} could not be loaded`
}

/** Join the problems into one message, or return nothing when every source arrived. */
export function summariseFailures(problems: readonly string[]): string {
  return problems.length === 0 ? "" : problems.join(". ") + "."
}