import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabase/server'
import { getAuthenticatedUser, unauthorized } from '@/lib/auth/require-user'

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return unauthorized()

    const { data: materials, error } = await getSupabaseAdmin()
      .from('study_materials')
      .select('category')
      .eq('user_id', user.id)
      .not('category', 'is', null)

    if (error) {
      throw new Error(error.message)
    }

    const categoryCounts = (materials as { category: string | null }[]).reduce(
      (acc: Record<string, number>, item) => {
        if (item.category) {
          acc[item.category] = (acc[item.category] || 0) + 1
        }
        return acc
      },
      {}
    )

    const categories = Object.entries(categoryCounts).map(
      ([category, count]) => ({
        category,
        count,
      })
    )

    return NextResponse.json({ categories }, { status: 200 })
  } catch (error) {
    console.error('Get categories error:', error)
    return NextResponse.json(
      { error: 'Failed to get categories' },
      { status: 500 }
    )
  }
}
