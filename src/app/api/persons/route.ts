import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'

/**
 * GET /api/persons — people available to be picked in a form.
 *
 * Every form that records a membership, an action or an attendance needs to choose a human, and
 * until now it asked for a `personId` typed by hand. Nobody who administers a association knows
 * what a cuid looks like, so the field was unusable and the error it returned ("Person not found")
 * was true but useless.
 *
 * This returns the id alongside a name a person can actually recognise: full name, and the date of
 * birth where known, because associations routinely hold two people called R. Kumar.
 *
 * `q` filters on name and on known name variants — a player's earlier spelling is how a secretary
 * often knows them — so the list narrows as the user types rather than requiring an exact match.
 */
export const GET = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'person:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const query = request.nextUrl.searchParams.get('q')?.trim() ?? ''

  const people = await prisma.$transaction((tx) =>
    tx.person.findMany({
      where: query
        ? {
            OR: [
              { fullName: { contains: query, mode: 'insensitive' } },
              { nameVariants: { has: query } },
            ],
          }
        : {},
      select: {
        id: true,
        fullName: true,
        dateOfBirth: true,
        verificationStatus: true,
      },
      orderBy: { fullName: 'asc' },
      take: 50,
    }),
  )

  return NextResponse.json({
    success: true,
    people: people.map((person) => ({
      id: person.id,
      fullName: person.fullName,
      dateOfBirth: person.dateOfBirth,
      verificationStatus: person.verificationStatus,
    })),
  })
})