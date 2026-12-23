import type { FieldErrors, FieldValues, Resolver, ResolverError } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import type { z } from "zod"

/** The shape of the error a Zod schema raises for input that does not satisfy it. */
interface ValidationIssues {
  readonly issues: ReadonlyArray<{ readonly path: ReadonlyArray<PropertyKey>; readonly code: string; readonly message: string }>
}

/**
 * Connects a Zod schema to react-hook-form so that an invalid form shows its field errors.
 *
 * Why this exists: the project uses Zod 4, while the installed `@hookform/resolvers` is built
 * for Zod 3 (`zod: ^3.23.8`). With the two together, `zodResolver` does not hand a failed
 * validation back as form errors; it throws the `ZodError` out of the submit handler instead.
 * The result was a form that did nothing when submitted with invalid values: no message, and
 * the error never reaching `formState.errors`.
 *
 * This calls the same `zodResolver` and passes its result through unchanged. Only when it throws
 * a validation error does this convert that error into the `errors` object react-hook-form
 * expects. Validation itself is unchanged: the same schema, the same rules, the same messages.
 * Anything that is not a validation error is re-thrown, so no other failure is hidden.
 *
 * When the resolver is updated to a release that supports Zod 4, this can be removed and the
 * forms can call `zodResolver` directly again.
 */
export function formResolver<Values extends FieldValues>(schema: z.ZodType<Values>): Resolver<Values> {
  const inner = zodResolver(schema) as Resolver<Values>
  return async (values, context, options) => {
    try {
      return await inner(values, context, options)
    } catch (error: unknown) {
      if (!isValidationError(error)) throw error
      const errors: Record<string, { type: string; message: string }> = {}
      for (const issue of error.issues) {
        const path = issue.path.map(String).join(".")
        // The first problem on a field is the one shown, as react-hook-form expects.
        if (errors[path] === undefined) errors[path] = { type: issue.code, message: issue.message }
      }
      // The result react-hook-form expects for an invalid form: no values, and the errors by field.
      const failed: ResolverError<Values> = { values: {}, errors: errors as FieldErrors<Values> }
      return failed
    }
  }
}

/** True for a validation error and nothing else, so no other failure is mistaken for one. */
function isValidationError(error: unknown): error is ValidationIssues {
  if (typeof error !== "object" || error === null) return false
  const issues = (error as { issues?: unknown }).issues
  if (!Array.isArray(issues) || issues.length === 0) return false
  return issues.every(
    (issue) => typeof issue === "object" && issue !== null
      && Array.isArray((issue as { path?: unknown }).path)
      && typeof (issue as { message?: unknown }).message === "string",
  )
}
