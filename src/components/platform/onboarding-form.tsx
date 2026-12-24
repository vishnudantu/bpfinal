"use client"

import * as React from "react"
import Link from "next/link"
import { useForm, type FieldErrors, type UseFormRegister, type UseFormSetError, type UseFormSetValue } from "react-hook-form"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { cn } from "@/lib/utils"
import {
  onboardingFormSchema,
  toOnboardingRequestBody,
  TENANT_ADDRESS_DOMAIN,
  type OnboardingAccess,
  type OnboardingFormField,
  type OnboardingFormValues,
} from "@/lib/validation/onboarding-form"
import { formResolver } from "@/lib/validation/form-resolver"

/**
 * The platform onboarding form, and the states around it.
 *
 * WHO SEES WHAT. This component is given the authorization decision (`access`) already made by
 * `decideOnboardingAccess`, and renders one of four things from it: a loading state, nothing
 * (the page is redirecting), an access-denied notice, or the form. The decision is a render
 * guard, not a CSS hide: the `<form>` element and every input in it exist in the tree ONLY when
 * `access === 'allowed'`. A tenant user, or a tenantless user without SUPER_ADMIN, is never
 * handed a usable form.
 *
 * THE UI CHECK IS SUPPLEMENTARY. It exists so the right people see the right screen and nobody
 * fills in a form that cannot work. The API enforces authorization itself on every request
 * (401/403), so this layer grants nothing on its own; a person who reached the form without being
 * allowed would gain nothing by submitting it.
 *
 * WHAT IS SENT. Only the keys POST /api/platform/tenants accepts, built by
 * `toOnboardingRequestBody`. The confirmation field is never sent. The password travels in the
 * request body only: it is not logged, not put in a URL, and is cleared from the form on success.
 */

/** The success response, as the route returns it. `hostProvisioned` is always false today. */
interface CreatedTenant {
  id: string
  slug: string
  name: string
}

interface CreatedAdministrator {
  email: string
  fullName: string
  role: string
}

interface OnboardingSuccess {
  success: true
  tenant: CreatedTenant
  administrator: CreatedAdministrator
  invitation: { token: string; expiresAt: string }
  hostProvisioned: boolean
}

/** The one failure shape the route answers with. */
interface OnboardingFailure {
  success: false
  error: string
  details?: Array<{ field: string; message: string }>
}

/** What is reported when the body is neither shape: a 2xx without a success, or malformed JSON. */
const UNEXPECTED_RESPONSE: OnboardingFailure = { success: false, error: "The server returned an unexpected response." }

export interface OnboardingFormProps {
  /** The authorization decision for the current session; decides what is rendered at all. */
  access: OnboardingAccess
}

/** Loading and denied states are plain text, so they live here with the component they belong to. */
export function OnboardingForm({ access }: OnboardingFormProps) {
  switch (access) {
    case "loading":
      return <AccessLoading />
    case "sign-in":
      // The page is replacing this with the sign-in page; nothing is rendered meanwhile, and in
      // particular no form.
      return null
    case "denied":
      return <AccessDenied />
    case "allowed":
      return <TenantOnboardingForm />
  }
}

/** Announced as a status so a screen reader does not treat the pause as a dead page. */
function AccessLoading() {
  return (
    <div className="max-w-2xl" aria-busy="true">
      <h1 className="text-2xl font-semibold tracking-tight text-brand-ink">Create a tenant</h1>
      <p role="status" className="mt-4 text-sm text-muted-foreground">
        Checking your account…
      </p>
    </div>
  )
}

/** The tenantless-without-role and tenant-user cases: an explanation and a way back, no form. */
function AccessDenied() {
  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-semibold tracking-tight text-brand-ink">Create a tenant</h1>
      <Alert variant="destructive" className="mt-6">
        <AlertTitle>Access denied</AlertTitle>
        <AlertDescription>
          <p>
            Creating a tenant is reserved for the platform administrator. Your account is signed in to an
            organisation, or does not hold the platform role, so this page is not available to you.
          </p>
          <p className="mt-2">
            <Link
              href="/dashboard"
              className="rounded-sm font-medium text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Go to your dashboard
            </Link>
          </p>
        </AlertDescription>
      </Alert>
    </div>
  )
}

/** The `<h1>` lives here so the page has exactly one, in whichever state is shown. */
function TenantOnboardingForm() {
  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-semibold tracking-tight text-brand-ink">Create a tenant</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        This creates the association and sends an invitation to its first administrator, who sets their own
        password and enrols MFA before signing in.
      </p>
      <OnboardingCard />
    </div>
  )
}

/** The card holding the form in its idle, submitting, failure and success states. */
function OnboardingCard() {
  const [outcome, setOutcome] = React.useState<OnboardingSuccess | null>(null)

  if (outcome) return <OnboardingSucceeded outcome={outcome} />
  return <TenantOnboardingFormFields onSuccess={setOutcome} />
}

/** What every section needs from the form: the field-level errors and whether it is busy. */
interface FormBag {
  register: UseFormRegister<OnboardingFormValues>
  setValue: UseFormSetValue<OnboardingFormValues>
  errors: FieldErrors<OnboardingFormValues>
  busy: boolean
}

interface TenantOnboardingFormFieldsProps {
  onSuccess: (outcome: OnboardingSuccess) => void
}

function TenantOnboardingFormFields({ onSuccess }: TenantOnboardingFormFieldsProps) {
  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<OnboardingFormValues>({
    // The project's Zod and form-resolver releases do not match; this yields field errors from the
    // same schema instead of throwing (see lib/validation/form-resolver).
    resolver: formResolver(onboardingFormSchema),
    defaultValues: {
      organisationName: "", shortName: "", associationType: "", sport: "", state: "",
      slug: "", administratorFullName: "", administratorEmail: "", administratorMobileNumber: "",
      primaryColor: "", secondaryColor: "",
    },
  })

  const { serverError, submit } = useTenantCreation({ reset, setError, onSuccess })
  const slug = watch("slug")
  const busy = isSubmitting
  const form: FormBag = { register, setValue, errors, busy }

  return (
    <form onSubmit={handleSubmit(submit)} noValidate aria-busy={busy} className="mt-6 space-y-8">
      {serverError && <ServerErrorAlert title={serverError.title} message={serverError.message} />}
      <OrganisationSection form={form} slug={slug} />
      <AdministratorSection form={form} />
      <BrandingSection form={form} />
      <SubmitRow busy={busy} />
    </form>
  )
}

interface UseTenantCreationOptions {
  reset: () => void
  setError: UseFormSetError<OnboardingFormValues>
  onSuccess: (outcome: OnboardingSuccess) => void
}

/**
 * The submit path, on its own so the form component stays declarative. Sends only the API's keys,
 * clears the form (passwords first of all) on success, and turns a failure into a general message
 * plus field-level messages mapped from `details[].field`.
 */
function useTenantCreation({ reset, setError, onSuccess }: UseTenantCreationOptions) {
  const [serverError, setServerError] = React.useState<ServerError | null>(null)

  const submit = React.useCallback(
    async (values: OnboardingFormValues) => {
      setServerError(null)
      try {
        const response = await fetch("/api/platform/tenants", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(toOnboardingRequestBody(values)),
          cache: "no-store",
        })
        const result = (await response.json()) as OnboardingSuccess | OnboardingFailure
        // Narrow on the body's own discriminator, so only a well-formed success counts as one;
        // a 2xx without it, or any failure shape, is reported as a failure.
        if (response.ok && result.success === true) {
          // Clear every field, the passwords first of all, before the success panel is shown.
          reset()
          onSuccess(result)
          return
        }
        const failure = result.success === false ? result : UNEXPECTED_RESPONSE
        applyServerFailure(failure, response.status, setError, setServerError)
      } catch {
        setServerError({ title: "The tenant was not created", message: "The tenant could not be created. Check your connection and try again." })
      }
    },
    [reset, setError, onSuccess],
  )

  return { serverError, submit }
}

function OrganisationSection({ form, slug }: { form: FormBag; slug: string | undefined }) {
  return (
    <FormSection
      title="Organisation"
      description="The organisation's name and the address its staff will sign in at."
    >
      <TextField
        id="organisationName"
        label="Association name"
        error={form.errors.organisationName?.message}
        {...form.register("organisationName")}
        autoComplete="organization"
        disabled={form.busy}
        maxLength={120}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          id="shortName"
          label="Short name (optional)"
          error={form.errors.shortName?.message}
          {...form.register("shortName")}
          disabled={form.busy}
          maxLength={60}
        />
        <TextField
          id="associationType"
          label="Association type (optional)"
          error={form.errors.associationType?.message}
          {...form.register("associationType")}
          disabled={form.busy}
          maxLength={60}
        />
        <TextField
          id="sport"
          label="Sport (optional)"
          error={form.errors.sport?.message}
          {...form.register("sport")}
          disabled={form.busy}
          maxLength={60}
        />
        <TextField
          id="state"
          label="State (optional)"
          error={form.errors.state?.message}
          {...form.register("state")}
          disabled={form.busy}
          maxLength={60}
        />
      </div>
      <SlugField slug={slug} error={form.errors.slug?.message} register={form.register} disabled={form.busy} />
    </FormSection>
  )
}

function AdministratorSection({ form }: { form: FormBag }) {
  return (
    <FormSection
      title="Administrator"
      description="The organisation's first administrator. They receive an invitation and set their own password."
    >
      <TextField
        id="administratorFullName"
        label="Administrator full name"
        error={form.errors.administratorFullName?.message}
        {...form.register("administratorFullName")}
        autoComplete="name"
        disabled={form.busy}
        maxLength={150}
      />
      <TextField
        id="administratorEmail"
        label="Administrator email"
        type="email"
        inputMode="email"
        autoCapitalize="none"
        spellCheck={false}
        error={form.errors.administratorEmail?.message}
        {...form.register("administratorEmail")}
        autoComplete="username"
        disabled={form.busy}
        maxLength={254}
      />
      <TextField
        id="administratorMobileNumber"
        label="Mobile number (optional)"
        type="tel"
        inputMode="tel"
        error={form.errors.administratorMobileNumber?.message}
        {...form.register("administratorMobileNumber")}
        autoComplete="tel"
        disabled={form.busy}
        maxLength={30}
      />
    </FormSection>
  )
}

function BrandingSection({ form }: { form: FormBag }) {
  return (
    <FormSection
      title="Branding"
      description="Optional. Colours apply to the organisation's sign-in page and interface; leave empty to use the defaults."
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <ColourField id="primaryColor" label="Primary colour" register={form.register} setValue={form.setValue} error={form.errors.primaryColor?.message} disabled={form.busy} />
        <ColourField id="secondaryColor" label="Secondary colour" register={form.register} setValue={form.setValue} error={form.errors.secondaryColor?.message} disabled={form.busy} />
      </div>
    </FormSection>
  )
}

/** The notice about DNS/HTTPS and the submit button, which is disabled and shows loading while busy. */
function SubmitRow({ busy }: { busy: boolean }) {
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-muted-foreground">
        The administrator is sent an invitation to set their own password.
      </p>
      <Button type="submit" size="lg" loading={busy} disabled={busy} className="sm:w-auto">
        {busy ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
            Creating association…
          </>
        ) : (
          "Create Association & Send Invitation"
        )}
      </Button>
    </div>
  )
}

/** A general failure message, separate from any field-level one. */
interface ServerError {
  title: string
  message: string
}

/** The general failure message. `Alert` already carries `role="alert"`, so it is announced. */
function ServerErrorAlert({ title, message }: ServerError) {
  return (
    <Alert variant="destructive">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  )
}

/** A titled group of fields; the heading is an `<h2>` beneath the page's one `<h1>`. */
function FormSection({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  const headingId = React.useId()
  const descriptionId = React.useId()
  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <div>
        <h2 id={headingId} className="text-base font-semibold text-foreground">{title}</h2>
        <p id={descriptionId} className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  )
}

interface TextFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  id: OnboardingFormField
  label: string
  error?: string
  hint?: string
}

/**
 * A label, an input and its message, wired together for assistive technology: the label targets
 * the input, an invalid input is marked so and described by its error, and the error is announced.
 */
const TextField = React.forwardRef<HTMLInputElement, TextFieldProps>(
  ({ id, label, error, hint, className, ...inputProps }, ref) => {
    const hintId = `${id}-hint`
    const errorId = `${id}-error`
    const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined
    return (
      <div className="space-y-2">
        <Label htmlFor={id}>{label}</Label>
        <Input
          id={id}
          ref={ref}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={className}
          {...inputProps}
        />
        {hint && <p id={hintId} className="text-xs text-muted-foreground">{hint}</p>}
        {error && <FieldError id={errorId} message={error} />}
      </div>
    )
  },
)
TextField.displayName = "TextField"

/** The error line under a field. `role="alert"` announces it as it appears. */
function FieldError({ id, message }: { id: string; message: string }) {
  return <p id={id} role="alert" className="text-sm text-destructive">{message}</p>
}

interface SlugFieldProps {
  slug: string | undefined
  error?: string
  register: UseFormRegister<OnboardingFormValues>
  disabled: boolean
}

/** The address label with a live illustration of the address it would produce. */
function SlugField({ slug, error, register, disabled }: SlugFieldProps) {
  const hintId = "slug-hint"
  const previewId = "slug-preview"
  const errorId = "slug-error"
  const trimmed = (slug ?? "").trim()
  const describedBy = [hintId, error ? errorId : previewId].join(" ")
  return (
    <div className="space-y-2">
      <Label htmlFor="slug">Address</Label>
      <Input
        id="slug"
        type="text"
        inputMode="url"
        autoCapitalize="none"
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        maxLength={63}
        {...register("slug")}
        disabled={disabled}
      />
      <p id={hintId} className="text-xs text-muted-foreground">
        Lower-case letters and digits, separated by single hyphens. Upper case is not accepted.
      </p>
      <p id={previewId} className="text-sm text-brand-ink-secondary">
        <span className="font-medium text-foreground">{trimmed || "your-organisation"}</span>
        .{TENANT_ADDRESS_DOMAIN}
        <span> — illustration only; the address is not live until an operator configures it.</span>
      </p>
      {error && <FieldError id={errorId} message={error} />}
    </div>
  )
}

interface ColourFieldProps {
  id: "primaryColor" | "secondaryColor"
  label: string
  register: UseFormRegister<OnboardingFormValues>
  setValue: UseFormSetValue<OnboardingFormValues>
  error?: string
  disabled: boolean
}

/**
 * An optional colour: a native picker beside a text field, both editing the same value.
 *
 * The text field is the one registered with the form (and the one validation can focus). The
 * picker is a convenience for people who would rather choose than type: it writes the chosen
 * colour into the same form value, so the two can never disagree. It has its own accessible name
 * because the visible label belongs to the text field.
 */
function ColourField({ id, label, register, setValue, error, disabled }: ColourFieldProps) {
  const errorId = `${id}-error`
  const pickerId = `${id}-picker`
  const onPick = React.useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setValue(id, event.target.value, { shouldValidate: true, shouldDirty: true })
    },
    [id, setValue],
  )
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <input
          type="color"
          id={pickerId}
          onChange={onPick}
          aria-label={`${label} picker`}
          aria-describedby={error ? errorId : undefined}
          className={cn(
            "h-10 w-12 shrink-0 cursor-pointer rounded-md border border-input bg-background p-1",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            "disabled:cursor-not-allowed disabled:opacity-50",
          )}
          disabled={disabled}
        />
        <Input
          id={id}
          type="text"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="#00AEED"
          maxLength={7}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          disabled={disabled}
          {...register(id)}
        />
      </div>
      {error && <FieldError id={errorId} message={error} />}
    </div>
  )
}

/**
 * Turns the API's failure into what the form shows: a general message, and each `details[].field`
 * mapped onto the matching field so its message sits beside the input. A 409 is a conflict (an
 * existing tenant or account); it is titled as such in the general message AND shown next to the
 * field, so it is understood both at a glance and where the fix is made.
 */
function applyServerFailure(
  result: OnboardingFailure,
  status: number,
  setError: UseFormSetError<OnboardingFormValues>,
  setServerError: (error: ServerError) => void,
): void {
  const details = Array.isArray(result.details) ? result.details : []
  for (const detail of details) {
    const field = toFormField(detail.field)
    if (field) setError(field, { type: "server", message: detail.message })
  }
  const isConflict = status === 409
  const title = isConflict ? "That is already taken" : "The tenant was not created"
  const fallback = isConflict
    ? "A tenant or an account already uses one of these values. Change it and try again."
    : "The tenant could not be created."
  setServerError({ title, message: result.error || fallback })
}

/** Maps a server field name onto a form field; a name the form has no input for yields nothing. */
const FORM_FIELDS: readonly OnboardingFormField[] = [
  "organisationName", "shortName", "associationType", "sport", "state", "slug",
  "administratorFullName", "administratorEmail", "administratorMobileNumber",
  "primaryColor", "secondaryColor",
]

function toFormField(field: string): OnboardingFormField | null {
  return FORM_FIELDS.find((candidate) => candidate === field) ?? null
}

/** The success panel: what was created, and the plain statement that it is not yet reachable. */
function OnboardingSucceeded({ outcome }: { outcome: OnboardingSuccess }) {
  return (
    <div className="mt-6" aria-live="polite">
      <Alert>
        <AlertTitle>Association created</AlertTitle>
        <AlertDescription>
          <p>
            <span className="font-medium text-foreground">{outcome.tenant.name}</span> was created. An invitation has
            been issued to <span className="font-medium text-foreground">{outcome.administrator.email}</span>; they will
            set their own password when they accept it.
          </p>
        </AlertDescription>
      </Alert>

      <dl className="mt-6 grid gap-4 rounded-lg border border-border bg-card p-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-8">
        <DT>Organisation</DT>
        <DD>{outcome.tenant.name}</DD>
        <DT>Address</DT>
        <DD>{outcome.tenant.slug}.{TENANT_ADDRESS_DOMAIN}</DD>
        <DT>Administrator</DT>
        <DD>{outcome.administrator.fullName} ({outcome.administrator.email})</DD>
        <DT>Invitation</DT>
        <DD>Expires {new Date(outcome.invitation.expiresAt).toLocaleString()}</DD>
      </dl>

      <div className="mt-6 flex flex-wrap gap-3">
        <Button asChild variant="outline">
          <Link href="/dashboard" className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            Go to dashboard
          </Link>
        </Button>
      </div>
    </div>
  )
}

function DT({ children }: { children: React.ReactNode }) {
  return <dt className="text-sm text-muted-foreground">{children}</dt>
}

function DD({ children }: { children: React.ReactNode }) {
  return <dd className="text-sm font-medium break-words text-foreground">{children}</dd>
}
