/**
 * Prisma's query builder is lazy: `() => prisma.model.findMany()` returns a promise whose work
 * only starts when it is consumed, which can be after the scope has ended. So a scope helper
 * must be given a callback that awaits inside itself:
 *
 *   await runWithTenantScope(scope, async () => { await prisma.venue.findMany() })   // right
 *   await runWithTenantScope(scope, () => prisma.venue.findMany())                  // WRONG
 *
 * Every production call site does it the right way. This test keeps it that way: a new call
 * site that hands a scope helper a bare Prisma query fails here, instead of silently running
 * without a tenant.
 */
import fs from 'node:fs'
import path from 'node:path'

const SOURCE_ROOT = path.join(process.cwd(), 'src')

/** Every function that establishes a scope around a callback. */
const SCOPE_HELPERS = ['runWithTenantScope', 'runInSessionScope', 'runAsVerifiedUser'] as const

/** A scope helper whose callback is a NON-async arrow that calls Prisma and returns its promise. */
const BARE_PRISMA_PROMISE = new RegExp(
  `\\b(?:${SCOPE_HELPERS.join('|')})\\([^;]*?,\\s*\\(\\)\\s*=>\\s*(?!async)`,
)
/** ...and that arrow goes on to call a Prisma delegate. */
const CALLS_PRISMA = /\b(?:prisma|tx|db|client)\.[a-z][A-Za-z]*\.[a-zA-Z]+\(/g

function sourceFiles(dir: string, found: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) { sourceFiles(file, found); continue }
    if (/\.tsx?$/.test(file) && !/\.test\.|\.spec\./.test(file)) found.push(file)
  }
  return found
}

describe('every production call site awaits inside the scope callback', () => {
  it('never passes a non-async arrow that returns a Prisma query promise', () => {
    const offenders: string[] = []
    for (const file of sourceFiles(SOURCE_ROOT)) {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/)
      lines.forEach((line, index) => {
        const opened = BARE_PRISMA_PROMISE.exec(line)
        if (!opened) return
        // Look at the rest of the statement: this line and, if it continues, the next few.
        const rest = lines.slice(index, index + 4).join(' ').slice(opened.index + opened[0].length)
        CALLS_PRISMA.lastIndex = 0
        if (CALLS_PRISMA.test(rest)) {
          offenders.push(`${path.relative(process.cwd(), file)}:${index + 1}  ${line.trim().slice(0, 100)}`)
        }
      })
    }
    // Lists every offending line, so a failure says exactly what to change.
    expect(offenders).toEqual([])
  })

  it('is looking at the right files', () => {
    // Guard against the audit silently scanning nothing.
    const files = sourceFiles(SOURCE_ROOT)
    expect(files.length).toBeGreaterThan(50)
    expect(files.some((file) => file.endsWith(`${path.sep}lib${path.sep}auth-server.ts`))).toBe(true)
  })
})

describe('the audit itself catches the unsafe shape', () => {
  it('matches a bare query promise and not an awaited one', () => {
    const unsafe = "return runWithTenantScope(scope, () => prisma.venue.findMany())"
    const safe = "return runWithTenantScope(scope, async () => { await prisma.venue.findMany() })"
    const safeDelegate = "await runWithTenantScope(scope, () => resolveSession())"
    const check = (source: string): boolean => {
      const opened = BARE_PRISMA_PROMISE.exec(source)
      if (!opened) return false
      CALLS_PRISMA.lastIndex = 0
      return CALLS_PRISMA.test(source.slice(opened.index + opened[0].length))
    }
    expect(check(unsafe)).toBe(true)
    expect(check(safe)).toBe(false)
    expect(check(safeDelegate)).toBe(false)
  })
})
