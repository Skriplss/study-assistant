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

    const data = await AnalyticsService.getProgressData(user.id, timeRange)

    return NextResponse.json({
      performanceByTag: data.performanceByTag,
      performanceByCategory: data.performanceByCategory,
      averageScore: data.averageScore,
    })
  } catch (error) {
    console.error('Get performance error:', error)
    return NextResponse.json(
      { error: 'Failed to get performance' },
      { status: 500 }
    )
  }
}
