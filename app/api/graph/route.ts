import { NextRequest, NextResponse } from 'next/server'
import { GraphService } from '@/lib/services/GraphService'
import { getAuthenticatedUser, unauthorized } from '@/lib/auth/require-user'

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return unauthorized()

    const graph = await GraphService.getGraph(user.id)

    return NextResponse.json(graph)
  } catch (error) {
    console.error('Get graph error:', error)
    return NextResponse.json({ error: 'Failed to get graph' }, { status: 500 })
  }
}
