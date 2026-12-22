import { NextRequest, NextResponse } from 'next/server'
import { AnalyticsService } from '@/lib/services/AnalyticsService'
import { getAuthenticatedUser, unauthorized } from '@/lib/auth/require-user'

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return unauthorized()

    const { searchParams } = new URL(request.url)
    const timeRange = (searchParams.get('range') as any) || '30d'

    const data = await AnalyticsService.getProgressData(user.id, timeRange)

    return NextResponse.json(data)
  } catch (error) {
    console.error('Get progress error:', error)
    return NextResponse.json(
      { error: 'Failed to get progress' },
      { status: 500 }
    )
  }
}
