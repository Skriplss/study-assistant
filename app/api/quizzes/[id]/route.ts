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
    const quiz = await QuizService.getQuiz(id)

    if (quiz.userId !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    return NextResponse.json({ quiz }, { status: 200 })
  } catch (error) {
    console.error('Get quiz error:', error)
    return errorResponse(error, 'Quiz not found', 404)
  }
}
