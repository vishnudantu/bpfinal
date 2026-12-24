import { createHash } from 'node:crypto'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'

/**
 * Document binary storage (lib/documents/storage).
 *
 * The brief keeps document metadata in PostgreSQL and the private bytes behind a storage
 * adapter. No object-storage provider is authorised yet, so the shipped adapter writes to a
 * local directory and is the real, working backend; the interface is exactly what an object
 * store will implement later, so swapping it touches neither the service nor the schema.
 *
 * A storage key is a server-generated path (tenant / document / version), never a filename the
 * caller supplied, and is validated against a safe alphabet so a key can never traverse out of
 * the root directory. The original filename lives only in the version's metadata.
 */

export interface DocumentStorage {
  put(key: string, bytes: Buffer): Promise<void>
  get(key: string): Promise<Buffer>
  delete(key: string): Promise<void>
}

/** A key may only name alphanumeric segments joined by '/'. No '..', no absolute paths. */
function assertSafeKey(key: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*(\/[A-Za-z0-9][A-Za-z0-9-]*)*$/.test(key)) {
    throw new Error(`Refusing unsafe storage key: ${key}`)
  }
}

/** Lower-case hex SHA-256 of the stored bytes, for the version's integrity checksum. */
export function checksumOf(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/** A filesystem-backed storage adapter rooted at `rootDir`. */
export function createFileStorage(rootDir: string): DocumentStorage {
  const root = path.resolve(rootDir)
  const resolve = (key: string): string => {
    assertSafeKey(key)
    return path.join(root, key)
  }
  return {
    async put(key, bytes) {
      const target = resolve(key)
      await fs.mkdir(path.dirname(target), { recursive: true })
      await fs.writeFile(target, bytes)
    },
    async get(key) {
      return fs.readFile(resolve(key))
    },
    async delete(key) {
      // Best effort: a failure here leaves an orphaned file, never a corrupted record.
      await fs.rm(resolve(key), { force: true }).catch(() => undefined)
    },
  }
}

/** The adapter the routes use, pointed at the configured directory (gitignored by default). */
export const defaultStorage: DocumentStorage = createFileStorage(
  process.env.DOCUMENT_STORAGE_DIR ?? path.join(process.cwd(), '.documents'),
)
