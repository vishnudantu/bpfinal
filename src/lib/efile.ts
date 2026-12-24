import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError } from './api-core'
import { ownedByTenant } from './tenant-context'

/**
 * eFile module (Release 4, D10-D12): official numbered case files for correspondence,
 * decisions, and movements between desks. Every eFile has a sequential number, a custodian,
 * and immutable movement history.
 */

export class EFileError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'EFileError'
  }
}

export const EFILE_CATEGORIES = ['CORRESPONDENCE', 'GRANT', 'APPOINTMENT', 'DISCIPLINE', 'SELECTION', 'FINANCE', 'GENERAL'] as const
export const EFILE_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const
export const EFILE_STATUSES = ['OPEN', 'PENDING', 'DECIDED', 'CLOSED', 'ARCHIVED'] as const
export const EFILE_NOTE_TYPES = ['COMMENT', 'NOTE', 'SANCTION'] as const
export const EFILE_CLASSIFICATIONS = ['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED'] as const

export const createEFileSchema = z.object({
  subject: z.string().trim().min(2).max(200),
  category: z.enum(EFILE_CATEGORIES),
  priority: z.enum(EFILE_PRIORITIES).default('NORMAL'),
  custodianId: z.string().optional(),
  currentDesk: z.string().trim().max(100).optional(),
  dueOn: z.coerce.date().optional(),
  classification: z.enum(EFILE_CLASSIFICATIONS).default('INTERNAL'),
  subjectType: z.string().trim().max(50).optional(),
  subjectId: z.string().optional(),
})

export const addEFileNoteSchema = z.object({
  efileId: z.string().min(1),
  noteType: z.enum(EFILE_NOTE_TYPES).default('NOTE'),
  content: z.string().trim().min(1).max(5000),
  correctsNoteId: z.string().optional(),
})

export const moveEFileSchema = z.object({
  efileId: z.string().min(1),
  toDesk: z.string().trim().max(100).optional(),
  toCustodianId: z.string().optional(),
  reason: z.string().trim().max(500).optional(),
  statusChange: z.enum(EFILE_STATUSES).optional(),
})

export const decideEFileSchema = z.object({
  efileId: z.string().min(1),
  decision: z.string().trim().min(1).max(2000),
  status: z.enum(['DECIDED', 'CLOSED']).default('DECIDED'),
})

export type EFileTx = Pick<
  Prisma.TransactionClient,
  'eFile' | 'eFileNote' | 'eFileMovement' | 'user'
>

type Actor = { userId: string }

/**
 * Creates a new eFile with a sequential number scoped to the tenant.
 * The number format is EF/YYYY/NNNN where NNNN is zero-padded.
 */
export async function createEFile(tx: EFileTx, session: Actor, input: unknown) {
  const data = createEFileSchema.parse(input)

  // Count existing eFiles for this tenant to generate the next sequential number
  const count = await tx.eFile.count({ where: {} })
  const year = new Date().getFullYear()
  const sequence = String(count + 1).padStart(4, '0')
  const number = `EF/${year}/${sequence}`

  // Verify custodian exists if provided
  if (data.custodianId) {
    const custodian = await tx.user.findFirst({ where: { id: data.custodianId }, select: { id: true } })
    if (!custodian) throw new EFileError(404, 'Custodian not found')
  }

  return tx.eFile.create({
    data: ownedByTenant({
      number,
      subject: data.subject,
      category: data.category,
      priority: data.priority,
      custodianId: data.custodianId ?? null,
      currentDesk: data.currentDesk ?? null,
      dueOn: data.dueOn ?? null,
      classification: data.classification,
      subjectType: data.subjectType ?? null,
      subjectId: data.subjectId ?? null,
      status: 'OPEN',
    }),
  })
}

/**
 * Adds a numbered note to an eFile. Notes are immutable; corrections are appended as new notes.
 */
export async function addEFileNote(tx: EFileTx, session: Actor, input: unknown) {
  const data = addEFileNoteSchema.parse(input)

  const efile = await tx.eFile.findFirst({ where: { id: data.efileId }, select: { id: true } })
  if (!efile) throw new EFileError(404, 'eFile not found')

  // Count existing notes for this eFile to generate the next note number
  const noteCount = await tx.eFileNote.count({ where: { efileId: data.efileId } })
  const noteNumber = `NOTE/${noteCount + 1}`

  // If correcting a previous note, verify it exists and belongs to this eFile
  if (data.correctsNoteId) {
    const originalNote = await tx.eFileNote.findFirst({
      where: { id: data.correctsNoteId, efileId: data.efileId },
      select: { id: true },
    })
    if (!originalNote) throw new EFileError(404, 'Note to correct not found in this eFile')
  }

  return tx.eFileNote.create({
    data: ownedByTenant({
      efileId: data.efileId,
      number: noteNumber,
      noteType: data.noteType,
      content: data.content,
      authorId: session.userId,
      correctsNoteId: data.correctsNoteId ?? null,
    }),
  })
}

/**
 * Moves an eFile to a new desk or custodian, recording an immutable movement.
 * Optionally changes the status.
 */
export async function moveEFile(tx: EFileTx, session: Actor, input: unknown) {
  const data = moveEFileSchema.parse(input)

  const efile = await tx.eFile.findFirst({
    where: { id: data.efileId },
    select: { id: true, currentDesk: true, custodianId: true, status: true },
  })
  if (!efile) throw new EFileError(404, 'eFile not found')

  // Verify new custodian exists if provided
  if (data.toCustodianId) {
    const custodian = await tx.user.findFirst({ where: { id: data.toCustodianId }, select: { id: true } })
    if (!custodian) throw new EFileError(404, 'New custodian not found')
  }

  // Record the movement
  const movement = await tx.eFileMovement.create({
    data: ownedByTenant({
      efileId: data.efileId,
      fromDesk: efile.currentDesk,
      fromCustodianId: efile.custodianId,
      toDesk: data.toDesk ?? null,
      toCustodianId: data.toCustodianId ?? null,
      movedById: session.userId,
      reason: data.reason ?? null,
      statusChange: data.statusChange ?? null,
    }),
  })

  // Update the eFile
  const updateData: Record<string, unknown> = {}
  if (data.toDesk !== undefined) updateData.currentDesk = data.toDesk
  if (data.toCustodianId !== undefined) updateData.custodianId = data.toCustodianId
  if (data.statusChange) updateData.status = data.statusChange

  const updated = await tx.eFile.update({
    where: { id: data.efileId },
    data: updateData,
  })

  return { efile: updated, movement }
}

/**
 * Records a decision on an eFile and optionally closes it.
 */
export async function decideEFile(tx: EFileTx, session: Actor, input: unknown) {
  const data = decideEFileSchema.parse(input)

  const efile = await tx.eFile.findFirst({ where: { id: data.efileId }, select: { id: true } })
  if (!efile) throw new EFileError(404, 'eFile not found')

  return tx.eFile.update({
    where: { id: data.efileId },
    data: {
      decision: data.decision,
      decidedOn: new Date(),
      status: data.status,
    },
  })
}

/**
 * Lists eFiles for a tenant, optionally filtered by status, category, or custodian.
 */
export async function listEFiles(
  tx: EFileTx,
  filters?: { status?: string; category?: string; custodianId?: string },
) {
  const where: Record<string, unknown> = {}
  if (filters?.status) where.status = filters.status
  if (filters?.category) where.category = filters.category
  if (filters?.custodianId) where.custodianId = filters.custodianId

  return tx.eFile.findMany({
    where,
    include: {
      custodian: { select: { id: true, fullName: true } },
      notes: { orderBy: { createdAt: 'desc' }, take: 5 },
      movements: { orderBy: { movedOn: 'desc' }, take: 3 },
    },
    orderBy: [{ receivedOn: 'desc' }],
    take: 100,
  })
}
