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
    const results = await QuizService.completeQuiz(user.id, id)

    return NextResponse.json({ results }, { status: 200 })
  } catch (error) {
    console.error('Complete quiz error:', error)
    return errorResponse(error, 'Failed to complete quiz')
  }
}
