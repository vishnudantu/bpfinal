'use client'

import { useState, useEffect, useCallback } from 'react'
import type { SessionPayload } from '@/lib/auth-client'

export function useSession() {
  const [session, setSession] = useState<SessionPayload | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function fetchSession() {
      try {
        const response = await fetch('/api/auth/session')
        if (response.ok) {
          const data = await response.json()
          setSession(data.session)
        } else {
          setSession(null)
        }
      } catch (error) {
        console.error('Failed to fetch session:', error)
        setSession(null)
      } finally {
        setLoading(false)
      }
    }

    fetchSession()
  }, [])

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/auth/session')
      if (response.ok) {
        const data = await response.json()
        setSession(data.session)
      } else {
        setSession(null)
      }
    } catch (error) {
      console.error('Failed to refresh session:', error)
      setSession(null)
    }
  }, [])

  return { session, user: session, loading, refresh }
}
