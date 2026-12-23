import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { mfaService, mfaAttemptKey, mfaLoginRateLimiter } from '@/lib/mfa'
import { ApiError, errorResponse } from '@/lib/api-server'
import { createSession, hasPermission, withSessionScope, type SessionPayload } from '@/lib/auth-server'
import { runWithTenantScope } from '@/lib/tenant-context'
import { requireMayManageUser } from '@/lib/user-administration'
import { clearMfaChallengeCookie, consumeMfaChallenge, readMfaChallengeCookie } from '@/lib/mfa-challenge'

const NO_STORE = { 'Cache-Control': 'no-store' } as const

interface MfaRequest {
  path?: unknown
  code?: unknown
}

/**
 * Every response of this route is authentication state and must never be stored, errors
 * included: an error can carry whether an account exists or has a factor enrolled.
 */
const withoutCaching = (response: NextResponse): NextResponse => {
  response.headers.set('Cache-Control', 'no-store')
  return response
}

const unauthorized = (): NextResponse =>
  NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: NO_STORE })

async function readBody(request: NextRequest): Promise<MfaRequest> {
  try {
    const body: unknown = await request.json()
    return typeof body === 'object' && body !== null ? (body as MfaRequest) : {}
  } catch {
    return {}
  }
}

/**
 * Second factor of sign-in. Redeems the challenge issued after a correct password.
 * The account is taken from the challenge, never from the request: the client supplies only
 * the code. A valid code completes sign-in; anything else fails closed.
 */
async function completeSignIn(code: string): Promise<NextResponse> {
  const userId = consumeMfaChallenge(await readMfaChallengeCookie())
  // A missing, expired or already-used challenge: there is nobody to verify a code for, and no
  // code comparison is performed, so this cannot be used to test codes against an account.
  if (!userId) {
    await clearMfaChallengeCookie()
    return NextResponse.json({ success: false, error: 'Your sign-in attempt has expired. Start again.' }, { status: 401, headers: NO_STORE })
  }

  // No session exists yet, so the account is loaded in the platform scope. The query is awaited
  // inside the callback, so it runs while that scope is active (Prisma's builder is lazy).
  const user = await runWithTenantScope({ kind: 'platform' }, async () =>
    prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, isActive: true, mfaEnabled: true } }))
  // The challenge is honoured only for an active account that still has MFA enabled.
  const valid = Boolean(user?.isActive && user.mfaEnabled && code) && await mfaService.verify(userId, code)
  await clearMfaChallengeCookie()

  const rateLimitKey = mfaAttemptKey(user?.email ?? 'unknown')
  if (!valid) {
    await mfaLoginRateLimiter.fail(rateLimitKey)
    return NextResponse.json({ success: false, error: 'Invalid verification code' }, { status: 401, headers: NO_STORE })
  }
  await mfaLoginRateLimiter.succeed(rateLimitKey)

  await createSession({ userId })
  return NextResponse.json({ success: true }, { headers: NO_STORE })
}

/**
 * Multi-factor management for a signed-in user. Targeting another account requires
 * `users:mfa_admin`; every caller needs `account:mfa`. Turning the factor off always requires
 * a current code, so a stolen session is not enough to disable it.
 */
async function manage(request: NextRequest, method: 'GET' | 'POST', session: SessionPayload, body: MfaRequest): Promise<NextResponse> {
  // The body is passed in already parsed: a request body can be read only once, and POST has read it.
  const path = method === 'POST' ? body.path : request.nextUrl.searchParams.get('path')
  const requestedUserId = method === 'POST' ? undefined : request.nextUrl.searchParams.get('userId')
  const code = typeof body.code === 'string' ? body.code.trim() : ''

  const targetUserId = requestedUserId ?? session.userId
  const forbidden = (error: string): NextResponse => NextResponse.json({ success: false, error }, { status: 403, headers: NO_STORE })
  if (targetUserId !== session.userId && !hasPermission(session.permissions, 'users:mfa_admin')) return forbidden('Forbidden')
  if (!hasPermission(session.permissions, 'account:mfa')) return forbidden('Forbidden')

  // Managing ANOTHER account: the id came from the request, so the account's tenant is read
  // from its row and the session must be allowed to manage that tenant's accounts. A tenant
  // administrator is told "not found" for an account outside its tenant, as elsewhere.
  if (targetUserId !== session.userId) {
    const target = await prisma.user.findUnique({ where: { id: targetUserId }, select: { id: true, tenantId: true } })
    if (!target) return NextResponse.json({ success: false, error: 'User not found' }, { status: 404, headers: NO_STORE })
    requireMayManageUser(target)
  }

  switch (path) {
    case 'enroll': {
      const { secret, recoveryCodes } = await mfaService.enroll(targetUserId)
      return NextResponse.json({ success: true, data: { secret, recoveryCodes } }, { headers: NO_STORE })
    }
    case 'enable': {
      if (!code) return NextResponse.json({ success: false, error: 'Verification code required to enable MFA' }, { status: 400, headers: NO_STORE })
      if (!(await mfaService.verify(targetUserId, code))) {
        return NextResponse.json({ success: false, error: 'Invalid verification code' }, { status: 401, headers: NO_STORE })
      }
      await mfaService.enable(targetUserId)
      return NextResponse.json({ success: true }, { headers: NO_STORE })
    }
    case 'disable': {
      if (!code) return NextResponse.json({ success: false, error: 'A current verification code is required to disable MFA' }, { status: 400, headers: NO_STORE })
      if (!(await mfaService.verify(targetUserId, code))) {
        return NextResponse.json({ success: false, error: 'Invalid verification code' }, { status: 401, headers: NO_STORE })
      }
      await mfaService.disable(targetUserId)
      return NextResponse.json({ success: true }, { headers: NO_STORE })
    }
    case 'is-enabled': {
      const enabled = await mfaService.isEnabled(targetUserId)
      return NextResponse.json({ success: true, data: { enabled } }, { headers: NO_STORE })
    }
    default:
      return NextResponse.json({ success: false, error: 'Unknown MFA operation' }, { status: 400, headers: NO_STORE })
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const body = await readBody(request)
    // `verify` is the second factor of sign-in and the only operation reachable without a session.
    if (body.path === 'verify') return await completeSignIn(typeof body.code === 'string' ? body.code.trim() : '')
    return await withSessionScope((session) => (session ? manage(request, 'POST', session, body) : Promise.resolve(unauthorized())))
  } catch (error: unknown) {
    return withoutCaching(errorResponse(error instanceof ApiError ? error : new Error('MFA operation failed')))
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    return await withSessionScope((session) => (session ? manage(request, 'GET', session, {}) : Promise.resolve(unauthorized())))
  } catch (error: unknown) {
    return withoutCaching(errorResponse(error instanceof ApiError ? error : new Error('MFA operation failed')))
  }
}
