import { NextRequest, NextResponse } from 'next/server'
import { safeCallbackPath, SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth-core'
import { parseTrustedHosts, resolveTenantHost } from '@/lib/tenant-host'

// Middleware runs in the Edge runtime, where Prisma Client and `next/headers`
// are unavailable. It only verifies the signed session token; the database-backed
// session check (revocation, expiry, current permissions) runs in the server
// routes through `getSession` from '@/lib/auth-server'.
//
// Pages reachable without a session. Keep this an exact-match set so a new
// protected route is protected by default. `/mfa/verify` is public because it is
// reached from the login page before a session exists; `/mfa/enroll` is not,
// because it changes an existing account's settings.
const PUBLIC_PAGE_PATHS = new Set([
  '/',
  '/landing',
  '/login',
  '/forgot-password',
  '/health',
  '/mfa/verify',
])

function isPublicPage(pathname: string): boolean {
  return PUBLIC_PAGE_PATHS.has(pathname)
}

export async function middleware(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl
  // Pure host classification: no database, no Prisma, so it is safe in the Edge runtime.
  const host = resolveTenantHost(request.headers.get('host'), { hosts: parseTrustedHosts(process.env.TRUSTED_HOSTS) })
  // Older invitations included an ID. Redemption still requires a valid single-use token.
  if (/^\/invite\/[a-zA-Z0-9_-]+\/?$/.test(pathname)) {
    const target = request.nextUrl.clone()
    target.pathname = '/invite'
    const response = NextResponse.redirect(target, 307)
    response.headers.set('Cache-Control', 'no-store')
    response.headers.set('Referrer-Policy', 'no-referrer')
    return response
  }
  if (pathname === '/invite' || pathname === '/reset-password') {
    const response = NextResponse.next()
    response.headers.set('Cache-Control', 'no-store')
    response.headers.set('Referrer-Policy', 'no-referrer')
    return response
  }
  if (pathname.startsWith('/api/') || isPublicPage(pathname)) {
    // A tenant host is a workspace address, not a storefront. `/` and `/landing` are public so the
    // marketing page can be served on the platform domain, but a visitor who reached
    // `{tenant}.behindplay.com` was sent there to sign in, so they get the sign-in page.
    if (host.kind === 'tenant' && (pathname === '/' || pathname === '/landing')) {
      const target = request.nextUrl.clone()
      target.pathname = '/login'
      target.search = ''
      const response = NextResponse.redirect(target, 307)
      response.headers.set('Cache-Control', 'no-store')
      response.headers.set('Referrer-Policy', 'no-referrer')
      return response
    }
    return NextResponse.next()
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value
  const claims = token ? await verifySessionToken(token) : null
  if (claims) return NextResponse.next()

  const loginUrl = request.nextUrl.clone()
  loginUrl.pathname = '/login'
  loginUrl.search = ''
  loginUrl.searchParams.set('callbackUrl', safeCallbackPath(`${pathname}${search}`))
  return NextResponse.redirect(loginUrl)
}

export const config = {
  // Public static files are left alone. `manifest.json` is requested by the browser without a
  // session (it names the installed app and its icon), exactly like favicon.ico. It is anchored
  // to the whole name, so only that one file is exempt.
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|manifest\\.json$|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
}
