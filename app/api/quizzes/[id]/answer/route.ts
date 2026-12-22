import { NextRequest, NextResponse } from 'next/server'
import { QuizService } from '@/lib/services/QuizService'
import { errorResponse } from '@/lib/api/response'
import { getAuthenticatedUser, unauthorized } from '@/lib/auth/require-user'
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return unauthorized()

    const { id } = await params
    const body = await request.json()
    const { questionId, answer } = body

    if (!questionId || !answer) {
      return NextResponse.json({ error: 'Missing fields' }, { status: 400 })
    }

    const result = await QuizService.submitAnswer(
      user.id,
      id,
      questionId,
      answer
    )

    return NextResponse.json({ answer: result }, { status: 200 })
  } catch (error) {
    console.error('Submit answer error:', error)
    return errorResponse(error, 'Failed to submit answer')
  }
}
