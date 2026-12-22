import { NextRequest, NextResponse } from 'next/server'
import { QuizService } from '@/lib/services/QuizService'
import { errorResponse } from '@/lib/api/response'
import { getAuthenticatedUser, unauthorized } from '@/lib/auth/require-user'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return unauthorized()

    const { id } = await params
    const results = await QuizService.getResults(user.id, id)

    return NextResponse.json(results, { status: 200 })
  } catch (error) {
    console.error('Get results error:', error)
    // Not-found comes through as ApiError(404); anything else is a real 500 —
    // forcing 404 here hid genuine failures.
    return errorResponse(error, 'Failed to load quiz results')
  }
}
