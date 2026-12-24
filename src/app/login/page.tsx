"use client"

import * as React from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { formResolver } from "@/lib/validation/form-resolver"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Loader2, Eye, EyeOff } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { safeCallbackPath } from "@/lib/auth-core"
import { AuthFallback, AuthShell } from "@/components/brand/auth-shell"

const loginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(1, "Password is required"),
})

type LoginForm = z.infer<typeof loginSchema>

export default function LoginPage() {
  return <React.Suspense fallback={<AuthFallback />}><LoginForm /></React.Suspense>
}

function LoginForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { toast } = useToast()
  const [isLoading, setIsLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const callbackUrl = safeCallbackPath(searchParams.get("callbackUrl"))

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginForm>({
    // The project's Zod and form-resolver releases do not match; this yields field errors
    // from the same schema instead of throwing (see lib/validation/form-resolver).
    resolver: formResolver(loginSchema),
  })

  const onSubmit = async (data: LoginForm) => {
    setIsLoading(true)
    setError(null)

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      })

      const result = await res.json()

      if (!res.ok) {
        // The password was accepted but a second factor is required. The server has issued a
        // short-lived challenge in an HttpOnly cookie; the verify page sends only the code.
        if (result.mfaRequired) {
          const mfaUrl = `/mfa/verify?callbackUrl=${encodeURIComponent(callbackUrl)}`
          router.push(mfaUrl)
          return
        }
        setError(result.error || "Login failed")
        return
      }

      toast({
        title: "Welcome back!",
        description: `Signed in as ${result.user.fullName}`,
      })

      // The platform administrator (no tenant) signs into the platform panel, not a tenant
      // dashboard. Everyone else continues to their tenant. A callbackUrl is honoured only
      // when it is safe and local.
      const home = result.user.tenantId === null ? "/platform" : "/dashboard"
      const destination = callbackUrl === "/dashboard" ? home : callbackUrl
      router.push(destination)
      router.refresh()
    } catch {
      setError("An unexpected error occurred")
    } finally {
      setIsLoading(false)
    }
  }

  // Presentation state only: whether the password is shown as typed.
  const [showPassword, setShowPassword] = React.useState(false)
  const serverErrorId = React.useId()

  return (
    <AuthShell
      title="Sign in"
      description="Use your organisation's account to reach your requests, approvals and allocations."
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
        {error && (
          <Alert variant="destructive" className="text-sm">
            <AlertDescription id={serverErrorId}>{error}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="you@example.com"
            {...register("email")}
            disabled={isLoading}
            aria-invalid={!!errors.email || undefined}
            aria-describedby={errors.email ? "email-error" : undefined}
          />
          {errors.email && (
            <p id="email-error" role="alert" className="text-sm text-destructive">{errors.email.message}</p>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="password">Password</Label>
            <Link
              href="/forgot-password"
              className="text-right text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Forgot your password?
            </Link>
          </div>
          <div className="relative">
            <Input
              id="password"
              // The type toggles with the visibility control; the value and the field are unchanged.
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              {...register("password")}
              disabled={isLoading}
              aria-invalid={!!errors.password || undefined}
              aria-describedby={errors.password ? "password-error" : undefined}
              className="pr-12"
            />
            <button
              type="button"
              onClick={() => setShowPassword((shown) => !shown)}
              disabled={isLoading}
              aria-pressed={showPassword}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
            >
              {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
          {errors.password && (
            <p id="password-error" role="alert" className="text-sm text-destructive">{errors.password.message}</p>
          )}
        </div>

        <Button type="submit" className="w-full" size="lg" loading={isLoading}>
          {isLoading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              Signing in...
            </>
          ) : (
            "Sign in"
          )}
        </Button>
      </form>

      <p className="mt-8 text-sm leading-relaxed text-muted-foreground">
        Accounts are created by your administrator.
      </p>
    </AuthShell>
  )
}
