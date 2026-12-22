import { NextRequest, NextResponse } from 'next/server'
import { SearchService } from '@/lib/services/SearchService'
import { getAuthenticatedUser, unauthorized } from '@/lib/auth/require-user'

export async function GET(request: NextRequest) {
  try {
    // Verify Bearer token (consistent with other API routes)
    const user = await getAuthenticatedUser(request)
    if (!user) return unauthorized()

    const { searchParams } = new URL(request.url)

    const query = searchParams.get('q') || ''
    const fileTypes = searchParams.get('types')?.split(',') as
      | ('pdf' | 'txt' | 'md')[]
      | undefined
    const tags = searchParams.get('tags')?.split(',')
    const categories = searchParams.get('categories')?.split(',')

    const results = await SearchService.search(user.id, query, {
      fileTypes,
      tags,
      categories,
    })

    // No stripping needed any more: SearchService stopped selecting
    // parsed_content at all, and the chat path loads the text itself for the few
    // materials it keeps.
    return NextResponse.json(results)
  } catch (error) {
    console.error('Search error:', error)
    return NextResponse.json({ error: 'Search failed' }, { status: 500 })
  }
}
