"use client"

import * as React from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { z } from "zod"
import { useForm } from "react-hook-form"
import { formResolver } from "@/lib/validation/form-resolver"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Loader2, Eye, EyeOff, CheckCircle2, XCircle } from "lucide-react"
import { AuthFallback, AuthShell } from "@/components/brand/auth-shell"

const schema = z
  .object({
    fullName: z.string().min(2, "Enter your full name").max(150),
    password: z.string().min(7, "At least 7 characters").max(64, "At most 64 characters"),
    confirmPassword: z.string().min(1, "Confirm the password"),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  })

type Values = z.infer<typeof schema>

export default function InvitePage() {
  return (
    <React.Suspense fallback={<AuthFallback />}>
      <InviteForm />
    </React.Suspense>
  )
}

function InviteForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const token = searchParams.get("token") ?? ""

  const [loading, setLoading] = React.useState(false)
  const [done, setDone] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [showPassword, setShowPassword] = React.useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({
    resolver: formResolver(schema),
    defaultValues: { fullName: "", password: "", confirmPassword: "" },
  })

  const onSubmit = async (data: Values) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/invitations/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password: data.password, confirmPassword: data.confirmPassword }),
      })
      const body = await res.json()
      if (!res.ok) {
        setError(body.error ?? "This invitation is not valid or has expired.")
        return
      }
      setDone(true)
      // The invitation link carries the tenant's host; the new administrator signs in there.
      router.push("/login")
    } catch {
      setError("An unexpected error occurred")
    } finally {
      setLoading(false)
    }
  }

  if (!token) {
    return (
      <AuthShell title="Join your organisation" description="Follow the invitation link you received.">
        <Alert variant="destructive" className="text-sm">
          <AlertDescription>
            <XCircle className="mr-1 h-4 w-4" aria-hidden="true" />
            This invitation link is missing its token. Ask your platform administrator to resend it.
          </AlertDescription>
        </Alert>
      </AuthShell>
    )
  }

  if (done) {
    return (
      <AuthShell title="Account created" description="Your invitation has been accepted.">
        <Alert className="text-sm">
          <CheckCircle2 className="mr-1 h-4 w-4" aria-hidden="true" />
          <AlertDescription>
            You can now sign in with your email and the password you just set. You will be asked to
            enrol a second-factor method on your first sign-in.
          </AlertDescription>
        </Alert>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title="Create your account"
      description="You've been invited to administer an association. Set your password to accept the invitation."
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
        {error && (
          <Alert variant="destructive" className="text-sm">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-2">
          <Label htmlFor="fullName">Full name</Label>
          <Input
            id="fullName"
            autoComplete="name"
            {...register("fullName")}
            disabled={loading}
            aria-invalid={!!errors.fullName || undefined}
          />
          {errors.fullName && (
            <p role="alert" className="text-sm text-destructive">{errors.fullName.message}</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              {...register("password")}
              disabled={loading}
              aria-invalid={!!errors.password || undefined}
              aria-describedby={errors.password ? "password-error" : undefined}
              className="pr-12"
            />
            <button
              type="button"
              onClick={() => setShowPassword((shown) => !shown)}
              disabled={loading}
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
          <p className="text-xs text-muted-foreground">7 to 64 characters. You will add a second factor after signing in.</p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="confirmPassword">Confirm password</Label>
          <Input
            id="confirmPassword"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            {...register("confirmPassword")}
            disabled={loading}
            aria-invalid={!!errors.confirmPassword || undefined}
            aria-describedby={errors.confirmPassword ? "confirm-error" : undefined}
          />
          {errors.confirmPassword && (
            <p id="confirm-error" role="alert" className="text-sm text-destructive">{errors.confirmPassword.message}</p>
          )}
        </div>

        <Button type="submit" className="w-full" size="lg" loading={loading}>
          {loading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              Creating account...
            </>
          ) : (
            "Create account & continue"
          )}
        </Button>
      </form>
    </AuthShell>
  )
}
