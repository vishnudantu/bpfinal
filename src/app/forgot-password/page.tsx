"use client"

import * as React from "react"
import { z } from "zod"
import { useForm } from "react-hook-form"
import { formResolver } from "@/lib/validation/form-resolver"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Loader2, Mail } from "lucide-react"
import Link from "next/link"
import { AuthFallback, AuthShell } from "@/components/brand/auth-shell"

const schema = z.object({
  email: z.string().email("Enter a valid email address"),
})
type Values = z.infer<typeof schema>

export default function ForgotPasswordPage() {
  return (
    <React.Suspense fallback={<AuthFallback />}>
      <ForgotPasswordForm />
    </React.Suspense>
  )
}

function ForgotPasswordForm() {
  const [loading, setLoading] = React.useState(false)
  // The result of the request: whether a reset was issued and whether delivery was confirmed.
  const [outcome, setOutcome] = React.useState<{ delivered: boolean; pending: boolean } | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({
    resolver: formResolver(schema),
    defaultValues: { email: "" },
  })

  const onSubmit = async (data: Values) => {
    setLoading(true)
    setError(null)
    setOutcome(null)
    try {
      const res = await fetch("/api/auth/password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      })
      const body = await res.json()
      if (!res.ok) {
        setError(body.error ?? "Something went wrong. Try again.")
        return
      }
      // The same response is sent whether or not the account exists, so it cannot be probed.
      setOutcome({ delivered: Boolean(body.delivered), pending: Boolean(body.pendingDelivery) })
    } catch {
      setError("An unexpected error occurred")
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell
      title="Reset your password"
      description="Enter the email of your account and we will send a link to set a new password."
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
        {error && (
          <Alert variant="destructive" className="text-sm">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {outcome && (
          <Alert className="text-sm">
            <AlertTitle>
              <Mail className="mr-1 h-4 w-4" aria-hidden="true" /> Check your inbox
            </AlertTitle>
            <AlertDescription>
              {outcome.delivered ? (
                <p>A reset link was sent to your email. It is single-use and expires in an hour.</p>
              ) : outcome.pending ? (
                <p>
                  A reset link was prepared for your account. Email is not configured on this server
                  yet, so the link is not yet delivered — an operator will complete the reset from the
                  administration console.
                </p>
              ) : (
                <p>If an account exists for that address, a reset link will be sent to it.</p>
              )}
            </AlertDescription>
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
            disabled={loading || Boolean(outcome)}
            aria-invalid={!!errors.email || undefined}
            aria-describedby={errors.email ? "email-error" : undefined}
          />
          {errors.email && (
            <p id="email-error" role="alert" className="text-sm text-destructive">{errors.email.message}</p>
          )}
        </div>

        <Button type="submit" className="w-full" size="lg" loading={loading}>
          {loading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              Sending link...
            </>
          ) : (
            "Send reset link"
          )}
        </Button>
      </form>

      <div className="mt-8 text-sm text-muted-foreground">
        <Link
          href="/login"
          className="font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          Back to sign in
        </Link>
      </div>
    </AuthShell>
  )
}
