import { NextResponse, type NextRequest } from 'next/server'

import { getSupabaseAdmin } from '@/lib/supabase/server'

/**
 * For route tests that aren't about authentication (`jest.mock('@/lib/auth/require-user')`).
 *
 * Their fake tokens ("Bearer token") aren't JWTs, so the real helper's local
 * signature check turns every request into a 401 before the code under test
 * runs. This resolves the caller through the admin client's `auth.getUser`,
 * which those suites already mock per test — including the null user they use
 * to assert a 401. The real verification has its own suite: require-user.test.ts.
 */
export async function getAuthenticatedUser(request: NextRequest) {
  const header = request.headers.get('authorization')
  if (!header?.startsWith('Bearer ')) return null

  const {
    data: { user },
    error,
  } = await getSupabaseAdmin().auth.getUser(header.slice(7).trim())
  return error || !user ? null : { id: user.id, email: user.email }
}

export function unauthorized(): NextResponse {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
}
