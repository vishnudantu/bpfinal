/**
 * Tenant enforcement for Prisma.
 *
 * Every query against a tenant-owned model is restricted to the tenant scope of the current
 * request (see lib/tenant-context), and every row a tenant creates is stamped with that
 * tenant. The scope comes from the validated server identity; no caller can choose a tenant.
 *
 *   platform   the platform administrator: no tenant filter (needed to administer tenants).
 *   tenant     tenant-owned and account tables restricted to the tenant; platform tables refused.
 *   user <id>  one account only: the user whose identity is already proven (sign-in, MFA).
 *   none       refused. Nothing is reachable without a proven identity.
 *
 * There is no fallback tenant. Rows whose tenantId is NULL are never visible to a tenant.
 *
 * The database adds a second, independent layer (NOT NULL, foreign key, row-level security)
 * for the paths this extension cannot see: nested writes such as `items: { create: ... }`
 * do not invoke the extension for the child rows.
 */
import { Prisma, type PrismaClient } from '@prisma/client'
import { currentTenantScope, type TenantScope } from './tenant-context'
import { isTenantOwnedModel, type TenantOwnedModel } from './tenant-models'
import { isPlatformContextStatement, setTenantContext, setsTenantContext } from './tenant-rls-context'
import { admitContextStatement, insideTenantTransaction } from './tenant-transactions'

/** Operations that read rows and therefore need a tenant filter. */
const READ_OPERATIONS = new Set(['findMany', 'findFirst', 'findUnique', 'findFirstOrThrow', 'findUniqueOrThrow'])
/** Aggregate operations: also reads, with the same filter shape. */
const AGGREGATE_OPERATIONS = new Set(['count', 'aggregate', 'groupBy'])
/** Bulk operations: both a read filter (which rows) and a write stamp (what they become). */
const BULK_WRITE_OPERATIONS = new Set(['updateMany', 'updateManyAndReturn', 'deleteMany'])

/**
 * Every operation this extension knows how to scope. A tenant-owned model reached with any
 * other operation is refused rather than passed through unscoped.
 */
const SCOPED_OPERATIONS = new Set<string>([
  ...READ_OPERATIONS,
  ...AGGREGATE_OPERATIONS,
  'create',
  'createMany',
  'upsert',
  ...BULK_WRITE_OPERATIONS,
  'update',
  'delete',
])

/**
 * Tables that define the platform itself: role and permission definitions, vendor secrets and
 * the list of tenants. They are shared by every tenant, so changing one changes every tenant.
 * Only the platform administrator may touch them.
 */
const PLATFORM_ONLY_MODELS = new Set(['Role', 'Permission', 'RolePermission', 'PlatformSetting', 'Tenant'])

/** Account tables: one identity per email address, shared by all tenants. */
type AccountModel = 'User' | 'RoleAssignment'

/** Raised when a query cannot be scoped to the current identity. Never caught by callers. */
export class TenantAccessError extends Prisma.PrismaClientKnownRequestError {
  constructor(message: string) {
    super(message, { code: 'P2010', clientVersion: Prisma.prismaVersion.client })
  }
}

type QueryArgs = Record<string, unknown>

/** What the extension does with an operation. */
export type TenantQueryDecision =
  /** Rewrite the arguments so only the session tenant's rows are visible or writable. */
  | { readonly action: 'scoped' }
  /** Account table: restrict to the session tenant's users. */
  | { readonly action: 'scoped-through-user' }
  /** Proven identity without a session: restrict to that one account. */
  | { readonly action: 'own-account'; readonly userId: string }
  /** Pass through untouched. Platform administrator, or an account's own session tokens. */
  | { readonly action: 'unrestricted' }

function isRecord(value: unknown): value is QueryArgs {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isWriteOperation(operation: string): boolean {
  return !READ_OPERATIONS.has(operation) && !AGGREGATE_OPERATIONS.has(operation)
}

/** ANDs a filter into a where clause, keeping every condition the caller supplied. */
function andWhere(where: unknown, filter: QueryArgs, what: string): QueryArgs {
  if (where === undefined || where === null) return filter
  if (!isRecord(where)) throw new TenantAccessError(`Malformed where clause on ${what}`)
  return { AND: [filter, where] }
}

/** Extracts the tenantId named by a row payload, if any. */
function tenantIdNamedBy(row: unknown): unknown {
  return isRecord(row) ? row.tenantId : undefined
}

function namesOtherTenant(value: unknown, tenantId: string): boolean {
  const named = tenantIdNamedBy(value)
  return named !== undefined && named !== null && named !== tenantId
}

/**
 * Operations whose `where` must select at most one row: Prisma validates it as a
 * `WhereUniqueInput`, which rejects a bare `AND` and requires one unique selector at the top level.
 */
const UNIQUE_WHERE_OPERATIONS = new Set(['findUnique', 'findUniqueOrThrow', 'update', 'delete', 'upsert'])

/**
 * Restricts a unique `where` to the session tenant without disturbing its unique selector.
 *
 * The caller's where clause is kept as it is, so whichever unique selector it names (`id`,
 * `tenantId_name`, `quotaPoolId_ticketCategoryId`, ...) still selects the row; the tenant is
 * added beside it, and Prisma ANDs a non-unique field with the selector. A row of another
 * tenant that happens to share the selector is therefore never found, which to the caller is
 * the same "not found" as any wrong id. A where that already names the session tenant is left
 * as it is; one that names another tenant has already been refused.
 */
function andWhereUnique(where: unknown, tenantId: string, what: string): QueryArgs {
  if (where === undefined || where === null) throw new TenantAccessError(`Missing where clause on ${what}`)
  if (!isRecord(where)) throw new TenantAccessError(`Malformed where clause on ${what}`)
  if (tenantIdNamedBy(where) === tenantId) return where
  return { ...where, tenantId }
}

/**
 * Restricts a unique `where` to the one account `userId`. Same principle as `andWhereUnique`:
 * the caller's selector (`email`, ...) stays and the account id is written beside it, last, so
 * the clause remains a valid unique where and an id of someone else is replaced by the proven
 * account's own.
 */
function andWhereUniqueAccount(where: unknown, userId: string): QueryArgs {
  if (where === undefined || where === null) throw new TenantAccessError('Missing where clause on an account')
  if (!isRecord(where)) throw new TenantAccessError('Malformed where clause on an account')
  const { id: _namedId, ...selector } = where
  return { ...selector, id: userId }
}

/** Nesting a client can express is bounded; beyond this a payload is refused rather than walked. */
const MAX_WRITE_DEPTH = 32

/**
 * Returns true when a payload names a tenant other than the session tenant anywhere inside it.
 *
 * The search is deliberately blind to Prisma's operators. A tenant can be named on a created
 * row, inside a composite unique selector such as `{ tenantId_name: { tenantId, name } }`, or in
 * a nested write within a nested write; reasoning about each operator's shape is how shapes get
 * missed. Instead every object and array in the payload is visited and one question is asked of
 * each: does it carry a `tenantId`, and is that tenant not the session's?
 *
 * No value in a payload is stored as structured data except `Tenant.branding`, which is a
 * platform table and never reaches here, so a `tenantId` key can only ever mean a tenant.
 */
function namesForeignTenantIn(value: unknown, tenantId: string, depth = 0): boolean {
  if (depth > MAX_WRITE_DEPTH) throw new TenantAccessError('A tenant-owned write is nested too deeply to be checked')
  if (Array.isArray(value)) return value.some((entry) => namesForeignTenantIn(entry, tenantId, depth + 1))
  if (!isRecord(value)) return false
  if (namesOtherTenant(value, tenantId)) return true
  return Object.values(value).some((entry) => namesForeignTenantIn(entry, tenantId, depth + 1))
}

/** Row payloads a write operation carries, at the place Prisma puts them for that operation. */
function payloadsOf(operation: string, args: QueryArgs): unknown[] {
  // A create's argument is the row; an upsert carries two row payloads of the same shape.
  if (operation === 'create') return [args]
  if (operation === 'upsert') return [args.create, args.update]
  const { data } = args
  if (Array.isArray(data)) return data
  if (isRecord(data) && Array.isArray(data.rows)) return data.rows
  return [data]
}

/**
 * Returns true when a write names a tenant other than the session tenant, at the top level or
 * in a nested write. A client cannot move a row into or out of a tenant by supplying its own
 * tenantId, nor name another tenant's row in a nested selector.
 *
 * A create carries its nested writes on the argument itself, at the same level as its fields;
 * an update puts them under `data`. The payload is therefore located by operation, so that
 * neither shape is missed.
 */
function namesForeignTenant(operation: string, args: QueryArgs, tenantId: string): boolean {
  return payloadsOf(operation, args).some((payload) => namesForeignTenantIn(payload, tenantId))
}

/** Sets tenantId on every row payload in `data`, leaving all other fields untouched. */
function stampData(args: QueryArgs, tenantId: string): QueryArgs {
  const { data } = args
  if (Array.isArray(data)) return { ...args, data: data.map((row) => ({ tenantId, ...row })) }
  if (isRecord(data) && Array.isArray(data.rows)) {
    return { ...args, data: { ...data, rows: data.rows.map((row) => ({ tenantId, ...row })) } }
  }
  if (!isRecord(data)) throw new TenantAccessError('Missing data for a tenant-owned write')
  // The session tenant wins over anything a payload might carry: it is written last.
  return { ...args, data: { ...data, tenantId } }
}

/** Sets tenantId on an upsert's create and update branches. */
function stampUpsert(args: QueryArgs, tenantId: string): QueryArgs {
  const create = isRecord(args.create) ? { ...args.create, tenantId } : args.create
  const update = isRecord(args.update) ? { ...args.update, tenantId } : args.update
  return { ...args, create, update }
}

/**
 * Decides how an operation on `model` must be handled for `scope`. Pure.
 *
 * Throws `TenantAccessError` when the operation must not run at all: no proven identity, an
 * operation this extension cannot scope, a platform table reached from a tenant, or a write
 * that names another tenant. The last line refuses by default, so a table added to the schema
 * later is closed until it is classified here.
 */
export function decideTenantQuery(
  scope: TenantScope,
  model: string,
  operation: string,
  args: unknown,
): TenantQueryDecision {
  if (scope.kind === 'platform') return { action: 'unrestricted' }

  if (scope.kind === 'user') {
    // Sign-in and MFA act on one account before any session exists. They may touch that
    // account's own row and session tokens; nothing else.
    if (model === 'SessionToken') return { action: 'unrestricted' }
    if (model === 'User') return { action: 'own-account', userId: scope.userId }
    throw new TenantAccessError(`Refused ${operation} on ${model}: an unproven identity may only access its own account`)
  }

  if (scope.kind === 'none') {
    throw new TenantAccessError(`Refused ${operation} on ${model}: no authenticated tenant scope`)
  }

  // Tenant session.
  if (PLATFORM_ONLY_MODELS.has(model)) {
    throw new TenantAccessError(`Refused ${operation} on ${model}: this table belongs to the platform administrator`)
  }
  if (isTenantOwnedModel(model)) {
    if (!SCOPED_OPERATIONS.has(operation)) {
      throw new TenantAccessError(`Unsupported operation "${operation}" on a tenant-owned model`)
    }
    if (args !== undefined && args !== null && !isRecord(args)) {
      throw new TenantAccessError('Malformed arguments on a tenant-owned model')
    }
    if (isWriteOperation(operation) && namesForeignTenant(operation, (args ?? {}) as QueryArgs, scope.tenantId)) {
      throw new TenantAccessError('A write cannot name a tenant other than the session tenant')
    }
    return { action: 'scoped' }
  }
  if (model === 'User' || model === 'RoleAssignment') {
    if (!SCOPED_OPERATIONS.has(operation)) {
      throw new TenantAccessError(`Unsupported operation "${operation}" on an account table`)
    }
    return { action: 'scoped-through-user' }
  }
  // Anything else, which includes every raw statement: it has no model to scope by.
  throw new TenantAccessError(`Refused ${operation} on ${model}: this table is not reachable from a tenant session`)
}

/**
 * Restricts an operation to the one account `userId`, wherever a where clause selects rows.
 *
 * Pure: returns a new object and never mutates `args`.
 */
export function scopeOwnAccountQuery(operation: string, args: unknown, userId: string): unknown {
  const queryArgs = (args ?? {}) as QueryArgs
  if (!isRecord(queryArgs)) throw new TenantAccessError('Malformed arguments on an account')
  // Creating accounts is administration, which an unproven identity never performs.
  if (operation === 'create' || operation === 'createMany' || operation === 'upsert') {
    throw new TenantAccessError(`Refused ${operation} on User: an unproven identity cannot create accounts`)
  }
  if (UNIQUE_WHERE_OPERATIONS.has(operation)) {
    return { ...queryArgs, where: andWhereUniqueAccount(queryArgs.where, userId) }
  }
  return { ...queryArgs, where: andWhere(queryArgs.where, { id: userId }, 'an account') }
}

/**
 * Restricts an operation on an account table to the session tenant's users. `User` carries the
 * tenant itself; `RoleAssignment` belongs to a tenant through the user it is granted to.
 *
 * Creating a role grant is left to the user-management route, which verifies that the user is
 * in the caller's tenant and that the role is not a platform role (lib/role-assignment).
 *
 * Pure: returns a new object and never mutates `args`.
 */
export function scopeAccountQuery(operation: string, args: unknown, model: AccountModel, tenantId: string): unknown {
  const what = model === 'User' ? 'an account' : 'a role grant'
  if (!SCOPED_OPERATIONS.has(operation)) throw new TenantAccessError(`Unsupported operation "${operation}" on ${what}`)
  const queryArgs = (args ?? {}) as QueryArgs
  if (!isRecord(queryArgs)) throw new TenantAccessError(`Malformed arguments on ${what}`)
  if (model === 'User') return scopeTenantQuery(operation, queryArgs, tenantId)
  // RoleAssignment: a new grant names the user it is for; that user is verified by the route.
  if (operation === 'create' || operation === 'createMany') return queryArgs
  return { ...queryArgs, where: andWhere(queryArgs.where, { user: { tenantId } }, what) }
}

/**
 * Rewrites the arguments of an operation on a tenant-owned model so it can only affect the
 * session tenant's rows. Throws for anything it cannot scope.
 *
 * Pure: returns a new object and never mutates `args`.
 */
export function scopeTenantQuery(operation: string, args: unknown, tenantId: string): unknown {
  if (!SCOPED_OPERATIONS.has(operation)) {
    throw new TenantAccessError(`Unsupported operation "${operation}" on a tenant-owned model`)
  }
  // A bare call such as `count()` arrives with no arguments object at all.
  if (args === undefined || args === null) args = {}
  if (!isRecord(args)) throw new TenantAccessError('Malformed arguments on a tenant-owned model')
  if (isWriteOperation(operation) && namesForeignTenant(operation, args, tenantId)) {
    throw new TenantAccessError('A write cannot name a tenant other than the session tenant')
  }

  // Operations that select one row: the caller's unique selector is kept and the tenant is
  // added beside it, because a bare AND is not a valid unique where clause.
  if (UNIQUE_WHERE_OPERATIONS.has(operation)) {
    const unique = { ...args, where: andWhereUnique(args.where, tenantId, 'a tenant-owned model') }
    return operation === 'upsert' ? stampUpsert(unique, tenantId) : unique
  }

  // Reads and aggregates: only this tenant's rows.
  if (READ_OPERATIONS.has(operation) || AGGREGATE_OPERATIONS.has(operation)) {
    return { ...args, where: andWhere(args.where, { tenantId }, 'a tenant-owned model') }
  }

  if (operation === 'create' || operation === 'createMany') {
    return stampData(args, tenantId)
  }

  // updateMany / updateManyAndReturn / deleteMany
  const restricted = { ...args, where: andWhere(args.where, { tenantId }, 'a tenant-owned model') }
  if (operation === 'deleteMany' || !('data' in args)) return restricted
  return stampData(restricted, tenantId)
}

/**
 * The un-extended client, used by this extension to open its own short transactions.
 *
 * A bare query issued on the pool runs on a connection that carries no tenant context, and
 * row-level security would make it see nothing. Such a query is therefore wrapped in a
 * transaction whose first statement sets the context. The wrapper MUST run on the un-extended
 * client: opened on the extended client it would re-enter this extension for its own inner
 * query and never return.
 */
type BaseClient = Pick<PrismaClient, '$transaction'> | undefined

/** One model delegate, indexed by operation name: the shape `tx[model][operation](args)` needs. */
type ModelDelegate = Record<string, (args: never) => Promise<unknown>>

/** The transaction client's key for a tenant-owned model: Prisma lower-cases the first letter only. */
type DelegateKey = Uncapitalize<TenantOwnedModel>

/**
 * The property a model's delegate is reached by on a Prisma client: the model name with its
 * first letter lower-cased and the rest left alone (`TicketCategory` -> `ticketCategory`).
 */
function delegateKey(model: TenantOwnedModel): DelegateKey {
  return (model.charAt(0).toLowerCase() + model.slice(1)) as DelegateKey
}

/**
 * Re-issues one already-rewritten operation on a transaction client, by model and operation.
 *
 * Used for exactly one purpose: running a standalone statement inside the short transaction
 * that establishes its tenant context. Each possible failure is reported by name, so a wrong
 * model or operation is a diagnosis rather than an unexplained crash. The delegate is found by
 * its documented property and called as a method of that delegate, which keeps its receiver.
 */
function issueOn(transaction: Prisma.TransactionClient, model: TenantOwnedModel, operation: string, args: unknown): Promise<unknown> {
  const key = delegateKey(model)
  const delegate = transaction[key] as unknown as ModelDelegate | undefined
  if (delegate === undefined || typeof delegate !== 'object') {
    throw new TenantAccessError(`No delegate named "${key}" for model ${model} on the transaction client`)
  }
  const run = delegate[operation]
  if (typeof run !== 'function') {
    throw new TenantAccessError(`Operation "${operation}" is not available on model ${model}`)
  }
  return run.call(delegate, args as never)
}

/**
 * Installs tenant enforcement on a Prisma client. Applied once, in lib/prisma.
 *
 * Every operation on every model goes through `decideTenantQuery`; there is no branch that
 * passes a tenant-owned query through unscoped.
 *
 * `base` is the client this extension is applied to. With it, a tenant-scoped statement issued
 * outside any transaction is run inside a short transaction that first sets the database's
 * transaction-local tenant context (row-level security, lib/tenant-rls-context). A statement
 * issued inside a transaction is left exactly where it is: that transaction already carries
 * its context, and the statement must run on the SAME connection so that it commits or rolls
 * back with it.
 *
 * Whether a statement is inside a transaction is NOT read from Prisma's callback arguments: the
 * relevant field there is undocumented and is absent in this position of the stack, which made
 * every statement inside a transaction look standalone, so each committed on its own and the
 * transaction's rollback was silently lost. It is asked of `insideTenantTransaction`, which the
 * context extension answers from the transactions it itself opens.
 *
 * Without `base` no context can be set; such a client must never be pointed at a row-level
 * secured database.
 */
export function tenantIsolationExtension(base: BaseClient = undefined) {
  return Prisma.defineExtension({
    name: 'tenant-isolation',
    query: {
      $allOperations(params) {
        const { model, operation, args, query } = params
        const scope = currentTenantScope()
        const name = String(model)
        // The one statement the rules below never see: the context extension establishing the
        // transaction-local tenant context. It is recognised by a mark that is consumed here,
        // at the moment of admission, never by its text alone: without the mark, identical text
        // is refused. The text and the value are then checked as a second lock, so a tenant
        // session can only set its own tenant id, and the platform flag is not a tenant
        // session's to set. Neither mark is ever set by anything a caller can reach.
        if (model === undefined && admitContextStatement()) {
          if (scope.kind === 'tenant' && setsTenantContext(args) && (args as unknown[])[1] === scope.tenantId) return query(args)
          if (scope.kind === 'platform' && isPlatformContextStatement(args)) return query(args)
          throw new TenantAccessError('The database tenant context can only be set to the current scope')
        }
        const decision = decideTenantQuery(scope, name, operation, args)
        switch (decision.action) {
          case 'unrestricted':
            // The platform administrator: no tenant filter, but the database still confines
            // rows unless the connection says it is the platform. A tenant-owned model read
            // or written outside a transaction therefore runs with the platform flag set.
            // Account and session tables (SessionToken, User) carry no policy and pass through.
            if (scope.kind !== 'platform' || insideTenantTransaction() || !isTenantOwnedModel(name) || base === undefined) return query(args)
            return runWithDatabaseTenantScope(base, name, operation, args, scope)
          case 'own-account':
            return query(scopeOwnAccountQuery(operation, args, decision.userId))
          case 'scoped-through-user': {
            const tenantId = scope.kind === 'tenant' ? scope.tenantId : refuseScoped()
            return query(scopeAccountQuery(operation, args, name === 'RoleAssignment' ? 'RoleAssignment' : 'User', tenantId))
          }
          case 'scoped': {
            const tenantId = scope.kind === 'tenant' ? scope.tenantId : refuseScoped()
            const scoped = scopeTenantQuery(operation, args, tenantId)
            // Inside a transaction: its context was set when it opened, and this statement runs
            // on that same connection, so it commits or rolls back with everything else in it.
            if (insideTenantTransaction() || !isTenantOwnedModel(name) || base === undefined) return query(scoped)
            return runWithDatabaseTenantScope(base, name, operation, scoped, scope)
          }
        }
      },
    },
  })
}

/**
 * Runs one already-rewritten operation inside a transaction that sets the tenant context
 * first. The operation is re-issued on the transaction client of the un-extended base, so it
 * does not pass through this extension again, which is what keeps this from recursing.
 */
function runWithDatabaseTenantScope(
  base: NonNullable<BaseClient>,
  model: TenantOwnedModel,
  operation: string,
  args: unknown,
  scope: TenantScope,
): Promise<unknown> {
  return base.$transaction(async (tx) => {
    await setTenantContext(tx, scope)
    return issueOn(tx, model, operation, args)
  })
}

/** Unreachable when `decideTenantQuery` is honoured; makes that invariant explicit. */
function refuseScoped(): never {
  throw new TenantAccessError('A scoped query requires a tenant scope')
}
