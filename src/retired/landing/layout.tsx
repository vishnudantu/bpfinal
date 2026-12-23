'use client'

import { Providers } from './providers'

export default function LandingLayout({ children }: { children: React.ReactNode }) {
  return (
    <Providers>
      <div className="min-h-screen bg-gradient-to-br from-gray-900 via-blue-900 to-indigo-900 text-white">
        {children}
      </div>
    </Providers>
  )
}
