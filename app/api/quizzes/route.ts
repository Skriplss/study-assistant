import { NextRequest, NextResponse } from 'next/server'
import { QuizService } from '@/lib/services/QuizService'
import { errorResponse } from '@/lib/api/response'
import { getAuthenticatedUser, unauthorized } from '@/lib/auth/require-user'

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return unauthorized()

    const quizzes = await QuizService.listQuizzes(user.id)

    return NextResponse.json({ quizzes }, { status: 200 })
  } catch (error) {
    console.error('List quizzes error:', error)
    return errorResponse(error, 'Failed to load quizzes')
  }
}
