import { NextRequest, NextResponse } from 'next/server'
import { ConversationService } from '@/lib/services/ConversationService'
import { errorResponse } from '@/lib/api/response'
import { getAuthenticatedUser, unauthorized } from '@/lib/auth/require-user'

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return unauthorized()

    const conversations = await ConversationService.list(user.id)

    return NextResponse.json({ conversations }, { status: 200 })
  } catch (error) {
    console.error('List conversations error:', error)
    return errorResponse(error, 'Failed to load conversations')
  }
}
