import { NextRequest, NextResponse } from 'next/server'
import { ReviewService } from '@/lib/services/ReviewService'
import { errorResponse } from '@/lib/api/response'
import { getAuthenticatedUser, unauthorized } from '@/lib/auth/require-user'

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return unauthorized()

    const { searchParams } = new URL(request.url)
    // Number(null) and Number('') are 0, not NaN — a missing param must fall
    // through to the default, not clamp to 1.
    const requested = Number(searchParams.get('limit'))
    const limit =
      Number.isFinite(requested) && requested >= 1
        ? Math.min(requested, 50)
        : 20

    // countDue is the whole backlog; cards are just the slice for this session.
    const [cards, dueCount] = await Promise.all([
      ReviewService.getDue(user.id, limit),
      ReviewService.countDue(user.id),
    ])

    return NextResponse.json({ cards, dueCount }, { status: 200 })
  } catch (error) {
    console.error('Load due reviews error:', error)
    return errorResponse(error, 'Failed to load reviews')
  }
}
