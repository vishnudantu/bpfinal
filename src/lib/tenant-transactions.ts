/**
 * The open transaction of the current async work, and the one statement that may set its
 * database tenant context.
 *
 * The tenant isolation extension must know whether a statement was issued inside a
 * transaction: only then does it run on a connection that already carries the transaction-local
 * tenant context, and only then is it committed or rolled back together with the other
 * statements of that transaction. A statement outside one must be wrapped in a transaction of
 * its own.
 *
 * Neither fact is read from Prisma. The query-callback arguments carry no documented
 * transaction information, and the undocumented field that holds it is ABSENT in the position
 * the isolation extension occupies. Relying on it made every statement inside an interactive
 * transaction look standalone, so each opened a transaction of its own on another connection
 * and committed at once: a transaction that failed kept its writes.
 *
 * Instead the context extension, which owns `$transaction`, states both facts itself:
 *
 *  - `withOpenTransaction` publishes the transaction client for exactly the duration of the
 *    callback that received it, in the async context of the request.
 *  - `withContextStatement` marks the one statement that establishes the context, while it is
 *    being issued. The isolation extension lets that statement through on the strength of the
 *    mark, never of its text, so no SQL string is an authorisation boundary and no caller can
 *    have arbitrary raw SQL admitted by shaping it like the context statement.
 *
 * A batch (array) transaction needs a second form of the mark. Its elements are not awaited one
 * by one: Prisma starts them in array order when the whole array is handed over, and that order
 * is the only thing that can be relied on (measured on this Prisma version with a stock
 * client). `armBatchContextStatement` therefore admits exactly ONE raw statement: the first
 * element of the batch, which is the context statement the context extension itself put there.
 * The admission is consumed by that element, so a caller's own raw statement is refused
 * wherever it sits. Even as the first element of the caller's own array, with the same text, it
 * is still behind the context statement and finds no admission left. The value that is set
 * comes from the context extension, bound to the validated scope, never from the caller.
 *
 * The mark, the transaction and the batch admission are scoped to the request's async context,
 * so concurrent requests cannot see one another's.
 */
import { AsyncLocalStorage } from 'node:async_hooks'

interface TransactionState {
  readonly transaction: unknown
  /** Set only while the context statement itself is being issued. */
  contextStatement: boolean
  /** Set while ONE raw statement, the first element of the batch being started, may pass. */
  batchContextStatement: boolean
}

const current = new AsyncLocalStorage<TransactionState>()

/**
 * Runs `work` with `transaction` known as the open interactive transaction's client.
 * A nested transaction cannot occur (Prisma refuses it), so one level is all there is.
 */
export function withOpenTransaction<T>(transaction: unknown, work: () => T): T {
  return current.run({ transaction, contextStatement: false, batchContextStatement: false }, work)
}

/** True when `client` is the client of the interactive transaction this work runs inside. */
export function isOpenTransaction(client: unknown): boolean {
  const state = current.getStore()
  return state !== undefined && state.transaction === client
}

/** True when the current work runs inside an interactive transaction. */
export function insideTenantTransaction(): boolean {
  return current.getStore() !== undefined
}

/**
 * Runs `work` with the context statement marked as being issued; the mark is always cleared.
 *
 * It establishes its own async context if none is open, because the context statement is issued
 * BEFORE the transaction is published for the user's callback.
 */
export async function withContextStatement<T>(work: () => Promise<T>): Promise<T> {
  const outer = current.getStore()
  const state: TransactionState = outer ?? { transaction: undefined, contextStatement: false, batchContextStatement: false }
  const run = <R>(fn: () => R): R => (outer === undefined ? current.run(state, fn) : fn())
  state.contextStatement = true
  try {
    return await run(work)
  } finally {
    state.contextStatement = false
  }
}

/**
 * Runs `work` with ONE raw statement admitted: the context statement the context extension put
 * first in a batch. The admission is consumed by the first raw statement that sees it and is
 * withdrawn when `work` settles, whichever way.
 *
 * It establishes its own async context when none is open: a batch is assembled before any
 * transaction exists. An interactive transaction cannot contain one, so the two marks never
 * apply to the same statement.
 */
export async function withBatchContextStatement<T>(work: () => Promise<T>): Promise<T> {
  const outer = current.getStore()
  const state: TransactionState = outer ?? { transaction: undefined, contextStatement: false, batchContextStatement: false }
  const run = <R>(fn: () => R): R => (outer === undefined ? current.run(state, fn) : fn())
  state.batchContextStatement = true
  try {
    return await run(work)
  } finally {
    state.batchContextStatement = false
  }
}

/**
 * True, once, for the statement the context extension issued to establish a context.
 *
 * Both marks are consumed here, at the moment of admission: neither can admit a second
 * statement, however similar its text.
 */
export function admitContextStatement(): boolean {
  const state = current.getStore()
  if (state === undefined) return false
  if (state.contextStatement) {
    state.contextStatement = false
    return true
  }
  if (state.batchContextStatement) {
    state.batchContextStatement = false
    return true
  }
  return false
}
