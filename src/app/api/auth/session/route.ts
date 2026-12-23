import { NextResponse } from 'next/server'
import { getSession } from '@/lib/auth-server'

// The response identifies the caller, so it must never be stored by a shared cache.
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const

/**
 * Returns the caller's current session in a `{ session }` envelope.
 * A missing, revoked or expired session yields `{ session: null }`; a storage failure
 * is logged and reported the same way so the page degrades to "signed out" instead of crashing.
 */
export async function GET(): Promise<NextResponse> {
  try {
    const session = await getSession()
    return NextResponse.json({ session }, { headers: NO_STORE_HEADERS })
  } catch (error: unknown) {
    console.error('Session fetch error:', error)
    return NextResponse.json({ session: null }, { headers: NO_STORE_HEADERS })
  }
}
