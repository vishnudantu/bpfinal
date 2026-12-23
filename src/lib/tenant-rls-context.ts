/**
 * Transaction-local database context for row-level security.
 *
 * Migration 20261223010002_tenant_rls gives every tenant-owned table a policy:
 *
 *   USING ("tenantId" = current_setting('app.tenant_id', true) OR app.is_platform = 'true')
 *
 * With no setting, `current_setting(.., true)` is NULL, every comparison is false, and the
 * connection sees no rows and may write none. This module is what SETS the context, always as
 * the first statement of a transaction and always transaction-local (`set_config(.., true)`),
 * so it dies with the transaction and can never leak to the next request on a pooled
 * connection. A persistent (session-level) setting is never used: it is not reliable on a
 * pooled connection and would be a cross-request leak.
 *
 * Three shapes of database work exist in this application, and each gets its context set
 * BEFORE any tenant-owned statement runs on that connection:
 *
 *   interactive $transaction(async tx => ...)   the client extension below pre-sets on `tx`
 *                                               before the user's callback runs
 *   batch       $transaction([a, b])            the client extension prepends a raw
 *                                               set_config statement to the array
 *   pool        a bare query                    the query extension (lib/tenant-prisma) wraps
 *                                               it in its own short transaction
 *
 * The value comes from the request's validated tenant scope (lib/tenant-context), never from
 * request input, and is bound as a SQL parameter. `app.is_platform` is set ONLY in the
 * platform scope; a tenant session never sets it.
 *
 * Why a separate client-level extension: Prisma offers no handle to an open transaction inside a
 * query extension, and `$transaction` cannot be overridden on the same extension the query
 * component lives on without recursion. Stacking this extension OUTSIDE the query extension
 * (base.$extends(tenantIsolation).$extends(this)) gives it the transaction entry point while
 * every statement the user issues on `tx` still passes through the query extension's
 * where-rewriting. `this.$parent` is therefore the client WITH tenant isolation applied.
 */
import { Prisma } from '@prisma/client'
import { currentTenantScope, type TenantScope } from './tenant-context'
import { withBatchContextStatement, withContextStatement, withOpenTransaction } from './tenant-transactions'

/** Transaction-local setting names. Shared with the RLS policies; the policy text is the contract. */
export const TENANT_SETTING = 'app.tenant_id'
export const PLATFORM_SETTING = 'app.is_platform'

/** Parameterised: the tenant id is never interpolated into SQL text. */
const SET_TENANT_SQL = `SELECT set_config('${TENANT_SETTING}', $1, true)`
const SET_PLATFORM_SQL = `SELECT set_config('${PLATFORM_SETTING}', 'true', true)`

/**
 * The two statements the isolation extension may admit, and no others.
 *
 * They pass through the tenant isolation extension, which sees a raw statement as "no model"
 * and refuses it by default. What admits one is the MARK in lib/tenant-transactions, held only
 * by the context extension while it issues the statement and consumed by that one statement.
 * These two functions are the second lock, applied after the mark: an exact match on the text,
 * never a prefix or a pattern, so the statement admitted is certainly one of these two.
 * Without the mark, identical text is refused. Neither can widen anyone's access: each only
 * sets a transaction-local setting, to the tenant or the platform flag that the CURRENT scope
 * already is, and a tenant scope never sets the flag.
 */
/** True for the statement that sets the tenant (as opposed to the platform flag). */
export function setsTenantContext(args: unknown): boolean {
  return Array.isArray(args) && args[0] === SET_TENANT_SQL
}

/** True for the statement that sets the platform flag (as opposed to the tenant). */
export function isPlatformContextStatement(args: unknown): boolean {
  return Array.isArray(args) && args[0] === SET_PLATFORM_SQL && args.length === 1
}
const READ_TENANT_SQL = `SELECT current_setting('${TENANT_SETTING}', true) AS "tenantId"`
const READ_PLATFORM_SQL = `SELECT current_setting('${PLATFORM_SETTING}', true) AS "isPlatform"`


/** The part of a Prisma client these helpers need: raw statements only. */
type RawClient = Pick<Prisma.TransactionClient, '$executeRawUnsafe' | '$queryRawUnsafe'>

/**
 * Sets the tenant context on `db`, which MUST be a transaction client (or a client whose
 * statement is the first of a batch): `is_local = true` means the setting lives only as long
 * as the transaction. A tenant session gets its tenant and never the platform flag. The
 * platform scope gets only the flag; it has no tenant.
 */
export async function setTenantContext(db: RawClient, scope: TenantScope): Promise<void> {
  if (scope.kind === 'tenant') {
    await db.$executeRawUnsafe(SET_TENANT_SQL, scope.tenantId)
    return
  }
  if (scope.kind === 'platform') {
    await db.$executeRawUnsafe(SET_PLATFORM_SQL)
  }
}

/** Reads back the context a connection carries. Used by tests to prove what the database sees. */
export async function readTenantContext(db: RawClient): Promise<{ readonly tenantId: string | null; readonly isPlatform: string | null }> {
  const tenant = await db.$queryRawUnsafe<Array<{ tenantId: string | null }>>(READ_TENANT_SQL)
  const platform = await db.$queryRawUnsafe<Array<{ isPlatform: string | null }>>(READ_PLATFORM_SQL)
  return { tenantId: tenant[0]?.tenantId ?? null, isPlatform: platform[0]?.isPlatform ?? null }
}

/**
 * The context-setting statement as a Prisma promise, for placing first in a batch transaction.
 * `db` must be the same client layer as the caller's elements, or the batch never starts.
 */
export function tenantContextStatement(db: RawClient, scope: TenantScope): Prisma.PrismaPromise<number> | null {
  if (scope.kind === 'tenant') return db.$executeRawUnsafe(SET_TENANT_SQL, scope.tenantId)
  if (scope.kind === 'platform') return db.$executeRawUnsafe(SET_PLATFORM_SQL)
  return null
}

/**
 * Installs the transaction entry point. Applied ONCE, stacked outside the query extension:
 *
 *   base.$extends(tenantIsolationExtension(base)).$extends(tenantTransactionContextExtension())
 *
 * Interactive transactions: the user's callback runs on a transaction whose first statement
 * set the context for the scope active at `$transaction` entry. The scope is read at entry, so
 * a `tx` can never be used under a different scope than the one it was opened in. Nested
 * interactive transactions do not exist in Prisma; `tx.$transaction` is denied on the client.
 *
 * Batch transactions: the array is sent as one statement batch on one connection, so the
 * setting statement is prepended to it. Its result is dropped from the returned tuple.
 *
 * When the scope is `none` or `user`, nothing is set: `none` must see nothing, and the `user`
 * path touches only account tables (User own row, SessionToken), which carry no tenant column
 * and have no RLS. Both pass through unchanged and fail closed at the database for tenant data.
 */
/**
 * What the client extension may call on `$parent`: transactions and raw statements. Narrowed
 * to the surface actually used, so the extension is typed by what it needs rather than by the
 * whole client.
 */
interface TransactionHost extends RawClient {
  $transaction<R>(fn: (tx: Prisma.TransactionClient) => Promise<R>, options?: TransactionOptions): Promise<R>
  $transaction<P extends Prisma.PrismaPromise<unknown>[]>(arg: [...P], options?: TransactionOptions): Promise<{ [K in keyof P]: Awaited<P[K]> }>
}

interface TransactionOptions {
  readonly maxWait?: number
  readonly timeout?: number
  readonly isolationLevel?: Prisma.TransactionIsolationLevel
}

type InteractiveTransaction = (tx: Prisma.TransactionClient) => Promise<unknown>

/** The two overloads of `$transaction` as one tuple, so one method can serve both. */
type TransactionArgs = readonly [first: InteractiveTransaction | Prisma.PrismaPromise<unknown>[], options?: TransactionOptions]

/** Both overloads of `$transaction`, so callers keep the return type of the form they use. */
interface TransactionOverride {
  <R>(fn: (tx: Prisma.TransactionClient) => Promise<R>, options?: TransactionOptions): Promise<R>
  <P extends Prisma.PrismaPromise<unknown>[]>(arg: [...P], options?: TransactionOptions): Promise<{ [K in keyof P]: Awaited<P[K]> }>
}

/** Discriminates the interactive (callback) form from the batch (array) form. */
function isInteractive(first: TransactionArgs[0]): first is InteractiveTransaction {
  return typeof first === 'function'
}

/** The least-specific client type getExtensionContext accepts. */
type PrismaClientForContext = Parameters<typeof Prisma.getExtensionContext>[0]

/**
 * The client one layer below this extension: the one with tenant isolation applied, so that
 * every statement issued on a transaction it opens passes through the where-rewriting.
 * `ctx.$parent` is the documented way a client extension reaches it.
 */
function parentClient(that: unknown): TransactionHost {
  const ctx = Prisma.getExtensionContext(that as PrismaClientForContext) as { $parent?: unknown }
  if (!ctx || typeof ctx !== 'object' || ctx.$parent === undefined) {
    throw new Error('tenant-transaction-context must be stacked on top of another extension (tenant isolation)')
  }
  return ctx.$parent as TransactionHost
}

export function tenantTransactionContextExtension() {
  return Prisma.defineExtension({
    name: 'tenant-transaction-context',
    client: {
      // A regular function, so `this` is the extension client; typed with both overloads so
      // callers keep the return type of the form they use.
      $transaction: async function $transaction(this: unknown, ...args: TransactionArgs): Promise<unknown> {
        const [first, options] = args
        const scope = currentTenantScope()
        const parent = parentClient(this)
        if (isInteractive(first)) {
          return parent.$transaction((tx) => transactionWork(tx, scope, first), options)
        }
        const context = tenantContextStatement(parent, scope)
        if (context === null) return parent.$transaction(first, options)
        // The context statement is created on `parent`, the same client layer as the caller's
        // elements. An element from another layer never starts in the batch, which then waits
        // forever for a transaction that is never begun. It is placed FIRST, and the admission
        // below is consumed by the first raw statement that sees it: this one.
        const results = await withBatchContextStatement(() => parent.$transaction([context, ...first], options))
        return results.slice(1)
      } as TransactionOverride,
    },
  })
}

/** Opens an interactive transaction: its context first, then the caller's callback on it. */
async function transactionWork(tx: Prisma.TransactionClient, scope: TenantScope, callback: InteractiveTransaction): Promise<unknown> {
  // The context is set first, marked as the context statement while it is issued.
  await withContextStatement(() => setTenantContext(tx, scope))
  // From here on the callback's statements run on THIS transaction, and the isolation
  // extension knows it because the transaction is published for the callback's duration.
  return withOpenTransaction(tx, () => callback(tx))
}
