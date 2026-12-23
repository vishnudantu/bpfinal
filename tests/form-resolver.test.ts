import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import type { FieldValues, Resolver, ResolverResult } from 'react-hook-form'
import { formResolver } from '../src/lib/validation/form-resolver'

// The project's Zod is version 4 while @hookform/resolvers is built for version 3. These tests
// pin the behaviour the sign-in and second-factor forms rely on: an invalid form yields field
// errors with the schema's own messages, a valid one passes through, and nothing else is altered.

const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
})

type LoginValues = z.infer<typeof loginSchema>
type LoginResolver = Resolver<LoginValues>
type LoginResult = ResolverResult<LoginValues>
type Options<Values extends FieldValues> = Parameters<Resolver<Values>>[2]

/** The options react-hook-form passes a resolver. The library's types ask for more than this. */
function optionsFor<Values extends FieldValues>(names: string[]): Options<Values> {
  const fields = Object.fromEntries(names.map((name) => [name, {}]))
  return { names, criteriaMode: 'firstError', fields, shouldUseNativeValidation: false } as Options<Values>
}

const LOGIN_OPTIONS = optionsFor<LoginValues>(['email', 'password'])

async function resolveLogin(values: LoginValues): Promise<LoginResult> {
  return formResolver(loginSchema)(values, undefined, LOGIN_OPTIONS)
}

describe('formResolver', () => {
  it('returns the field errors for invalid values, using the schema’s own messages', async () => {
    const result = await resolveLogin({ email: 'not-an-email', password: '' })

    expect(result.errors).toEqual({
      email: { type: 'invalid_format', message: 'Invalid email address' },
      password: { type: 'too_small', message: 'Password is required' },
    })
    expect(result.values).toEqual({})
  })

  it('reports only the field that is invalid', async () => {
    const result = await resolveLogin({ email: 'a@b.test', password: '' })

    expect(Object.keys(result.errors)).toEqual(['password'])
  })

  it('passes a valid form through with its values and no errors', async () => {
    const valid: LoginValues = { email: 'secretary@example.test', password: 'correct horse' }

    const result = await resolveLogin(valid)

    expect(result.errors).toEqual({})
    expect(result.values).toEqual(valid)
  })

  it('agrees with the raw resolver wherever the raw one returns', async () => {
    const valid: LoginValues = { email: 'a@b.test', password: 'x' }
    const raw = zodResolver(loginSchema) as unknown as LoginResolver

    const rawResult = await raw(valid, undefined, LOGIN_OPTIONS)
    const wrappedResult = await resolveLogin(valid)

    expect(wrappedResult).toEqual(rawResult)
  })

  it('reports a short second-factor code with the enrolment form’s own message', async () => {
    const codeSchema = z.object({ code: z.string().length(6, 'Verification code must be 6 digits') })
    const result = await formResolver(codeSchema)({ code: '123' }, undefined, optionsFor<{ code: string }>(['code']))

    expect(result.errors).toEqual({ code: { type: 'too_small', message: 'Verification code must be 6 digits' } })
  })

  it('shows one problem for a field even when the schema raises several', async () => {
    const bounded = z.object({ name: z.string().min(3, 'At least 3 characters').max(8, 'At most 8 characters') })
    const result = await formResolver(bounded)({ name: 'a' }, undefined, optionsFor<{ name: string }>(['name']))

    expect(Object.keys(result.errors)).toEqual(['name'])
    expect(result.errors.name?.message).toBe('At least 3 characters')
  })
})
