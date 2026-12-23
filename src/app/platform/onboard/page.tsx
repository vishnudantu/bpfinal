"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useSession } from "@/hooks/use-session"
import { OnboardingForm } from "@/components/platform/onboarding-form"
import {
  decideOnboardingAccess,
  ONBOARDING_SIGN_IN_PATH,
} from "@/lib/validation/onboarding-form"

/**
 * /platform/onboard — the platform administrator creates a tenant.
 *
 * This page decides WHO may use the form and nothing else; the form itself lives in
 * `components/platform/onboarding-form`. The app shell (sidebar and header) wraps this content
 * from the layout, so only page content is rendered here.
 *
 * THE AUTHORIZATION ORDER IS THE POINT. While the session is loading, no decision is made and no
 * redirect happens: a redirect made before the session is known would send a signed-in platform
 * administrator to the login page on every visit. Only once loading has finished:
 *
 *   - no session            -> replace the location with the sign-in page, asking it to send the
 *                              person back here afterwards (a `safeCallbackPath`-compatible path);
 *   - a tenant user         -> the access-denied notice. Never a form;
 *   - no tenant, no role    -> the access-denied notice;
 *   - no tenant, SUPER_ADMIN -> the form.
 *
 * The decision is made by `decideOnboardingAccess` and the result decides what is rendered: the
 * `<OnboardingForm>` mounts the form element ONLY for `'allowed'`. Everything else returns a
 * loading or denied state, or nothing while redirecting. It is a render guard, not a CSS hide.
 *
 * THE UI CHECK IS SUPPLEMENTARY. It spares the wrong people a dead end and a wasted form fill.
 * The API (POST /api/platform/tenants) enforces authorization itself on every request, so this
 * page grants nothing on its own; it only decides what is shown.
 */
export default function PlatformOnboardPage() {
  const router = useRouter()
  const { session, loading } = useSession()
  const access = decideOnboardingAccess(session, loading)

  // Redirect only once the session is known to be absent. `loading` never reaches this branch.
  React.useEffect(() => {
    if (access !== "sign-in") return
    router.replace(ONBOARDING_SIGN_IN_PATH)
  }, [access, router])

  return (
    <div className="mx-auto w-full max-w-2xl py-6">
      <OnboardingForm access={access} />
    </div>
  )
}
