import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError, parseQueryParams, withApiHandler } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { prisma } from '@/lib/prisma'
import { recordAudit } from '@/lib/audit'
import { uploadDocument } from '@/lib/documents/service'
import { defaultStorage } from '@/lib/documents/storage'

const listQuerySchema = z.object({
  classification: z.string().trim().max(40).optional(),
  subjectType: z.string().trim().max(60).optional(),
  subjectId: z.string().trim().max(120).optional(),
  search: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
})

const createSchema = z.object({
  documentId: z.string().trim().min(1).max(120).optional(),
  number: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(200),
  classification: z.enum(['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED']).default('INTERNAL'),
  category: z.string().trim().max(80).optional(),
  subjectType: z.string().trim().max(60).optional(),
  subjectId: z.string().trim().max(120).optional(),
  reason: z.string().trim().max(1000).optional(),
})

export const GET = withApiHandler(async (request, session) => {
  if (!hasPermission(session.permissions, 'documents:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const query = listQuerySchema.parse(parseQueryParams(request))
  const where = {
    ...(query.classification ? { classification: query.classification } : {}),
    ...(query.subjectType ? { subjectType: query.subjectType } : {}),
    ...(query.subjectId ? { subjectId: query.subjectId } : {}),
    ...(query.search ? { OR: [{ title: { contains: query.search, mode: 'insensitive' as const } }, { number: { contains: query.search, mode: 'insensitive' as const } }] } : {}),
  }
  const [documents, total] = await prisma.$transaction([
    prisma.document.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      take: query.limit,
      skip: query.offset,
      select: {
        id: true, number: true, title: true, classification: true, category: true,
        subjectType: true, subjectId: true, lifecycle: true, createdAt: true, updatedAt: true,
      },
    }),
    prisma.document.count({ where }),
  ])
  return NextResponse.json({ success: true, documents, total })
})

export const POST = withApiHandler(async (request, session) => {
  if (!hasPermission(session.permissions, 'documents:write')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  let form: FormData
  try { form = await request.formData() } catch { throw new ApiError(400, 'A multipart form with a file and metadata is required') }
  const raw = form.get('metadata')
  if (typeof raw !== 'string') throw new ApiError(400, 'A metadata field is required')
  let metadata: unknown
  try { metadata = JSON.parse(raw) } catch { throw new ApiError(400, 'The metadata field must be valid JSON') }
  const data = createSchema.parse(metadata)

  const file = form.get('file')
  if (!(file instanceof File)) throw new ApiError(400, 'Select a file to upload')
  const bytes = Buffer.from(await file.arrayBuffer())

  const result = await prisma.$transaction(async (tx) => {
    const created = await uploadDocument(tx, defaultStorage, session, {
      documentId: data.documentId,
      number: data.number,
      title: data.title,
      classification: data.classification,
      category: data.category,
      subjectType: data.subjectType,
      subjectId: data.subjectId,
      filename: file.name,
      contentType: file.type || 'application/octet-stream',
      reason: data.reason,
    }, bytes)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'DOCUMENT',
      entityId: created.document.id,
      action: 'CREATE',
      newValues: JSON.stringify({ number: created.document.number, title: created.document.title, classification: created.document.classification, versionNumber: created.version.versionNumber }),
      changedFields: ['number', 'title', 'classification', 'versionNumber'],
    })
    return created
  })
  return NextResponse.json({ success: true, document: result.document, version: result.version }, { status: 201 })
})
