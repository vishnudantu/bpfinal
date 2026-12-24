import { NextRequest, NextResponse } from 'next/server'
import * as authServer from './auth-server'
import { hasPermission } from './auth-server'
import type { SessionPayload } from './auth-server'
import { runInSessionScope } from './tenant-context'
import { isModuleEnabled, moduleRequired, type ModuleKey } from './module-gate'

// Re-export core utilities for convenience
export { ApiError, errorResponse, parseJsonBody, parseQueryParams } from './api-core'
import { ApiError, errorResponse } from './api-core'

// ---------------------------------------------------------------------------
// Auth + permission wrapper (server-only)
// ---------------------------------------------------------------------------

type SessionGetter = () => Promise<SessionPayload | null>

/**
 * Resolves the session and runs the given work inside that session's tenant scope.
 * The session is resolved exactly once, so the identity that was authorised is always the
 * same one that decides the tenant scope.
 */
type ScopedSessionRunner = <T>(fn: (session: SessionPayload | null) => Promise<T>) => Promise<T>

/** Raised when a handler would run without an established tenant scope. Never falls back. */
class TenantScopeUnavailableError extends Error {
  constructor() {
    super('Tenant scope could not be established for this request')
    this.name = 'TenantScopeUnavailableError'
  }
}

export interface WithApiHandlerOptions {
  /**
   * Supplies the session directly instead of reading it from the request. A test seam: the
   * session is then paired with the tenant scope that belongs to it, so a supplied session
   * is never paired with a different scope decision and never runs unscoped.
   */
  getSession?: SessionGetter
  logger?: {
    error(message: string, error: unknown): void
  }
  /**
   * The module this handler belongs to. When the tenant has disabled that module (its
   * `enabledModules` does not include it), the handler refuses 403. The platform administrator
   * is never gated. Omit for routes that are not module-gated.
   */
  module?: ModuleKey
}

/**
 * Chooses how a request's session is resolved and scoped.
 *
 * Production: the real `withSessionScope` resolves the session from the request and
 * establishes its tenant scope in one step. It is looked up through the module at call time;
 * if it is unavailable the request fails closed rather than running without a tenant.
 *
 * Test seam: an explicitly supplied `getSession` is honoured, and the scope is derived from
 * the session it returned.
 */
function resolveRunner(options: WithApiHandlerOptions): ScopedSessionRunner {
  const injected = options.getSession
  if (injected) {
    return async (fn) => {
      const session = await injected()
      return runInSessionScope(session, () => fn(session))
    }
  }
  return async (fn) => {
    const runner = (authServer as { withSessionScope?: ScopedSessionRunner }).withSessionScope
    if (typeof runner !== 'function') throw new TenantScopeUnavailableError()
    return runner(fn)
  }
}

export function withApiHandler<TContext = { params: Promise<Record<string, string | string[]>> }>(
  handler: (request: NextRequest, session: SessionPayload, context?: TContext) => Promise<NextResponse>,
  options: WithApiHandlerOptions = {},
): (request: NextRequest, ...context: [TContext] | []) => Promise<NextResponse> {
  const logger = options.logger ?? {
    error(message: string, error: unknown) {
      console.error(message, error)
    },
  }
  const run = resolveRunner(options)

  return async (request: NextRequest, ...contextArgs: [TContext] | []): Promise<NextResponse> => {
    const context = contextArgs[0]
    try {
      return await run(async (session) => {
        if (!session) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
        }
        if (options.module && !isModuleEnabled(session, options.module)) {
          return NextResponse.json({ success: false, error: 'This module is not enabled for this organisation' }, { status: 403 })
        }
        return await handler(request, session, context)
      })
    } catch (error: unknown) {
      return errorResponse(error, logger)
    }
  }
}

export function withPermission<TContext = { params: Promise<Record<string, string | string[]>> }>(
  permission: string,
  handler: (request: NextRequest, session: SessionPayload, context?: TContext) => Promise<NextResponse>,
  sessionGetter?: SessionGetter,
  module?: WithApiHandlerOptions['module'],
): (request: NextRequest, ...context: [TContext] | []) => Promise<NextResponse> {
  // A module is derived from the permission prefix when not passed explicitly, so every
  // permission-gated route is also module-gated by default.
  const effectiveModule = module ?? moduleRequired(permission)
  return withApiHandler<TContext>(async (request, session, context) => {
    if (!hasPermission(session.permissions, permission)) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
    }
    return handler(request, session, context)
  }, { getSession: sessionGetter, module: effectiveModule ?? undefined })
}
