import { PrismaClient } from '@prisma/client'
import { tenantIsolationExtension } from './tenant-prisma'
import { tenantTransactionContextExtension } from './tenant-rls-context'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

// The base client is what gets cached across development reloads; the extensions are applied
// on every import so they are never stacked twice on the same instance.
const base = globalForPrisma.prisma ?? new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
})

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = base

/**
 * The application's Prisma client, with tenant isolation enforced (see lib/tenant-prisma).
 *
 * Every access to a tenant-owned model goes through it: reads are restricted to the current
 * request's tenant and writes are stamped with it, or the operation is refused when no
 * authenticated tenant scope exists. Code must therefore run inside `withSessionScope`.
 *
 * The database adds a second, independent layer: row-level security with a transaction-local
 * tenant context (lib/tenant-rls-context). The context extension is stacked OUTSIDE the
 * query extension so that it owns the transaction entry point while every statement on a
 * `tx` still passes through the where-rewriting above.
 *
 * Typed as PrismaClient so call sites are unaffected; the extensions add no surface.
 */
export const prisma: PrismaClient = base
  .$extends(tenantIsolationExtension(base))
  .$extends(tenantTransactionContextExtension()) as unknown as PrismaClient

export default prisma
