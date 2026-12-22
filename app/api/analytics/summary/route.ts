import { NextRequest, NextResponse } from 'next/server'
import { AnalyticsService } from '@/lib/services/AnalyticsService'
import { getAuthenticatedUser, unauthorized } from '@/lib/auth/require-user'

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return unauthorized()

    const { searchParams } = new URL(request.url)
    const timeRange =
      (searchParams.get('range') as '7d' | '30d' | '90d' | '1y') || '30d'

    const summary = await AnalyticsService.getSummary(user.id, timeRange)

    return NextResponse.json(summary)
  } catch (error) {
    console.error('Get summary error:', error)
    return NextResponse.json(
      { error: 'Failed to get summary' },
      { status: 500 }
    )
  }
}
