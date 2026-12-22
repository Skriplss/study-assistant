import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabase/server'
import { getAuthenticatedUser, unauthorized } from '@/lib/auth/require-user'

// GET /api/tags - Get all unique tags for the user
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return unauthorized()

    const query = request.nextUrl.searchParams.get('q')?.trim().toLowerCase()

    const { data: materials, error: materialsError } = await getSupabaseAdmin()
      .from('study_materials')
      .select('id')
      .eq('user_id', user.id)

    if (materialsError) {
      throw new Error(materialsError.message)
    }

    const materialIds = materials?.map((m) => m.id) ?? []
    if (materialIds.length === 0) {
      return NextResponse.json({ tags: [] }, { status: 200 })
    }

    const { data: tags, error } = await getSupabaseAdmin()
      .from('material_tags')
      .select('tag, material_id')
      .in('material_id', materialIds)

    if (error) {
      throw new Error(error.message)
    }

    const tagCounts = tags?.reduce((acc: Record<string, number>, item) => {
      acc[item.tag] = (acc[item.tag] || 0) + 1
      return acc
    }, {})

    let uniqueTags = Object.entries(tagCounts || {}).map(([tag, count]) => ({
      tag,
      count,
    }))

    if (query) {
      uniqueTags = uniqueTags.filter(({ tag }) =>
        tag.toLowerCase().includes(query)
      )
    }

    return NextResponse.json({ tags: uniqueTags }, { status: 200 })
  } catch (error) {
    console.error('Get tags error:', error)
    return NextResponse.json({ error: 'Failed to get tags' }, { status: 500 })
  }
}
