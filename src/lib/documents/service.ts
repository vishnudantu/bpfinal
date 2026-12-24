import { randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError } from '../api-core'
import { ownedByTenant, requireTenantId } from '../tenant-context'
import { checksumOf, type DocumentStorage } from './storage'

/**
 * Documents (lib/documents/service): the record is a stable Document; every upload is an
 * immutable DocumentVersion. A correction is a NEW version — earlier versions stay exactly as
 * they were, so a decision taken on version 1 still shows the evidence its author saw.
 *
 * `documentId` and `ownerId` are caller-supplied ids (a tenant user can own a document), but
 * the tenant itself is always taken from the session scope, never from the caller. The storage
 * key is generated here, so a caller can never choose where bytes land.
 */

export class DocumentError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'DocumentError'
  }
}

export const DOCUMENT_CLASSIFICATIONS = ['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED'] as const
export const DOCUMENT_LIFECYCLES = ['DRAFT', 'ACTIVE', 'SUPERSEDED', 'WITHDRAWN'] as const

export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024 // 25 MB

/** Metadata + bytes of a single upload. `bytes` is required for a first version, optional for a new one. */
export const uploadDocumentSchema = z.object({
  documentId: z.string().trim().min(1).max(120).optional(),
  number: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(200),
  classification: z.enum(DOCUMENT_CLASSIFICATIONS).default('INTERNAL'),
  category: z.string().trim().max(80).optional(),
  subjectType: z.string().trim().max(60).optional(),
  subjectId: z.string().trim().max(120).optional(),
  filename: z.string().trim().min(1).max(255),
  contentType: z.string().trim().min(1).max(120),
  reason: z.string().trim().max(1000).optional(),
})

export type DocumentTx = Pick<
  Prisma.TransactionClient,
  'document' | 'documentVersion'
>

type Actor = { userId: string }

/** The list of a document's versions, newest first, without any bytes. */
async function listVersions(tx: DocumentTx, documentId: string) {
  return tx.documentVersion.findMany({
    where: { documentId },
    orderBy: { versionNumber: 'desc' },
    select: {
      id: true, versionNumber: true, filename: true, contentType: true, sizeBytes: true,
      checksum: true, reviewStatus: true, scanStatus: true, reason: true, createdAt: true,
    },
  })
}

/**
 * Stores a first version (or, when `documentId` names an existing document, a new version).
 * The bytes are written to the storage adapter inside the same transaction as the row, so a
 * committed version never points at bytes that were never written.
 */
export async function uploadDocument(
  tx: DocumentTx,
  storage: DocumentStorage,
  session: Actor,
  input: unknown,
  bytes: Buffer,
) {
  const data = uploadDocumentSchema.parse(input)
  if (bytes.length === 0 || bytes.length > MAX_DOCUMENT_BYTES) {
    throw new DocumentError(400, `A document must be between 1 byte and ${MAX_DOCUMENT_BYTES} bytes`)
  }
  const tenantId = requireTenantId()

  const existing = data.documentId
    ? await tx.document.findFirst({ where: { id: data.documentId }, select: { id: true, number: true, title: true, classification: true } })
    : null
  if (data.documentId && !existing) throw new DocumentError(404, 'Document not found')

  // A document number is unique per tenant. When starting fresh, refuse a collision rather
  // than silently renumbering; when adding a version, the existing number is reused.
  if (!existing) {
    const clash = await tx.document.findFirst({ where: { number: data.number }, select: { id: true } })
    if (clash) throw new DocumentError(409, 'A document with this number already exists')
  }

  const document = existing ?? (await tx.document.create({
    data: ownedByTenant({
      number: data.number,
      title: data.title,
      classification: data.classification,
      category: data.category ?? null,
      subjectType: data.subjectType ?? null,
      subjectId: data.subjectId ?? null,
      ownerId: session.userId,
      lifecycle: 'ACTIVE',
    }),
    select: { id: true, number: true, title: true, classification: true },
  }))

  const nextNumber = await nextVersionNumber(tx, document.id)
  const storageKey = `${tenantId}/${document.id}/${nextNumber}`
  await storage.put(storageKey, bytes)

  const version = await tx.documentVersion.create({
    data: ownedByTenant({
      documentId: document.id,
      versionNumber: nextNumber,
      filename: data.filename,
      contentType: data.contentType,
      sizeBytes: bytes.length,
      checksum: checksumOf(bytes),
      storageKey,
      uploadedById: session.userId,
      reason: data.reason ?? null,
      reviewStatus: 'PENDING_REVIEW',
      scanStatus: 'SKIPPED',
    }),
  })

  await tx.document.update({
    where: { id: document.id },
    data: { currentVersionId: version.id },
  })

  return { document, version, versions: await listVersions(tx, document.id) }
}

async function nextVersionNumber(tx: DocumentTx, documentId: string): Promise<number> {
  const last = await tx.documentVersion.findFirst({
    where: { documentId },
    orderBy: { versionNumber: 'desc' },
    select: { versionNumber: true },
  })
  return (last?.versionNumber ?? 0) + 1
}

/**
 * Reads one version's metadata AND its bytes from storage, after re-checking the permission
 * of the caller on the document's classification. Returns the bytes and the content metadata so
 * the route can serve them with the right headers.
 */
export async function readDocumentVersion(
  tx: DocumentTx,
  storage: DocumentStorage,
  session: { userId: string; permissions: string[] },
  versionId: string,
) {
  const version = await tx.documentVersion.findFirst({
    where: { id: versionId },
    select: {
      id: true, documentId: true, filename: true, contentType: true, sizeBytes: true, storageKey: true,
      document: { select: { classification: true } },
    },
  })
  if (!version) throw new DocumentError(404, 'Document version not found')

  // The permission to read a document is re-checked here, on every download, against the
  // classification actually stored — never only at listing time. A confidential or restricted
  // document requires `documents:read_confidential`.
  if (!canReadClassification(session.permissions, version.document.classification)) {
    throw new DocumentError(403, 'You do not have permission to read this document')
  }

  const bytes = await storage.get(version.storageKey)
  return {
    version,
    bytes,
    contentType: version.contentType,
    filename: version.filename,
    disposition: inlineDisposition(version.contentType),
  }
}

/** Whether a content type is safe to render inline rather than force-download. */
function inlineDisposition(contentType: string): 'inline' | 'attachment' {
  if (contentType.startsWith('image/') || contentType === 'application/pdf') return 'inline'
  return 'attachment'
}

/** The public projection of one document with its version list. Bytes are never included. */
export async function documentDetails(tx: DocumentTx, documentId: string) {
  const document = await tx.document.findFirst({
    where: { id: documentId },
    select: {
      id: true, number: true, title: true, classification: true, category: true,
      subjectType: true, subjectId: true, lifecycle: true, createdAt: true, updatedAt: true,
    },
  })
  if (!document) throw new DocumentError(404, 'Document not found')
  return { ...document, versions: await listVersions(tx, documentId) }
}

/** A new id for a document that is being created for the first time. */
export function newDocumentId(): string {
  return `doc-${randomUUID()}`
}

/**
 * Whether a session may read a document of `classification`.
 *
 * PUBLIC and INTERNAL need `documents:read`; CONFIDENTIAL and RESTRICTED need the separate
 * `documents:read_confidential`, so an operator with ordinary read rights cannot open the
 * protected classes. Pure, and re-checked on every download, never only at listing time.
 */
export function canReadClassification(permissions: string[], classification: string): boolean {
  if (classification === 'CONFIDENTIAL' || classification === 'RESTRICTED') {
    return permissions.includes('documents:read_confidential')
  }
  return permissions.includes('documents:read')
}
