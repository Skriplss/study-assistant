import { NextRequest, NextResponse } from 'next/server'
import { ReviewService } from '@/lib/services/ReviewService'
import { errorResponse } from '@/lib/api/response'
import { getAuthenticatedUser, unauthorized } from '@/lib/auth/require-user'

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return unauthorized()

    const body = await request.json()
    const { questionId, userAnswer } = body

    if (!questionId || typeof userAnswer !== 'string') {
      return NextResponse.json(
        { error: 'questionId and userAnswer are required' },
        { status: 400 }
      )
    }

    const result = await ReviewService.grade(user.id, questionId, userAnswer)

    return NextResponse.json(result, { status: 200 })
  } catch (error) {
    console.error('Grade review error:', error)
    return errorResponse(error, 'Failed to grade review')
  }
}
