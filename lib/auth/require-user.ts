import 'server-only'

import { NextResponse, type NextRequest } from 'next/server'
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } from 'jose'

import { getSupabaseAdmin } from '@/lib/supabase/server'

/**
 * Who is calling, established once per request.
 *
 * Every API route used to open with the same twelve lines: pull the Bearer
 * token, hand it to `supabase.auth.getUser`, 401 on failure. That is a network
 * round trip to Supabase — measured at 55-70ms warm from this machine — paid by
 * every single request before any work starts, thirty copies of it.
 *
 * The token is a JWT signed by the project's ES256 key, and Supabase publishes
 * the public half at `/auth/v1/.well-known/jwks.json`. Checking the signature
 * here costs no network call at all after the first request on an instance.
 *
 * What this gives up, stated plainly: `getUser` reads the user row, so it would
 * notice an account deleted or banned mid-token. A signature check only knows
 * the token was issued and hasn't expired — up to an hour of grace. This app has
 * no delete-account or ban path, so today that difference is theoretical; if one
 * is ever added, this is the note that says why it matters.
 *
 * Projects on the legacy shared HS256 secret publish no usable JWKS, so those
 * tokens fall through to the network path and keep working unchanged.
 */
export interface AuthenticatedUser {
  id: string
  email?: string
}

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null
let jwksIssuer: string | null = null

/** Cached across requests — the point of the whole exercise is not fetching it. */
function getJwks(): {
  keys: ReturnType<typeof createRemoteJWKSet>
  issuer: string
} | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  if (!url) return null

  const issuer = `${url.replace(/\/+$/, '')}/auth/v1`
  if (!jwks || jwksIssuer !== issuer) {
    jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`))
    jwksIssuer = issuer
  }
  return { keys: jwks, issuer }
}

function bearerToken(request: NextRequest): string | null {
  const header = request.headers.get('authorization')
  if (!header?.startsWith('Bearer ')) return null
  const token = header.slice(7).trim()
  return token || null
}

/**
 * Verify the token against Supabase itself. The fallback for symmetric tokens,
 * and for the case where the JWKS can't be reached at all.
 */
async function verifyRemotely(
  token: string
): Promise<AuthenticatedUser | null> {
  const {
    data: { user },
    error,
  } = await getSupabaseAdmin().auth.getUser(token)

  if (error || !user) return null
  return { id: user.id, email: user.email }
}

/**
 * The authenticated caller, or null when the request carries no usable token.
 *
 * Routes are expected to answer `unauthorized()` on null — kept as a return
 * value rather than a thrown error so each route's control flow stays visible
 * and nothing depends on a catch block being wired up correctly.
 */
export async function getAuthenticatedUser(
  request: NextRequest
): Promise<AuthenticatedUser | null> {
  const token = bearerToken(request)
  if (!token) return null

  const remote = getJwks()
  if (!remote) return verifyRemotely(token)

  let alg: string | undefined
  try {
    alg = decodeProtectedHeader(token).alg
  } catch {
    // Not a JWT at all — nothing to verify locally, and nothing worth a round
    // trip either.
    return null
  }

  // Symmetric algorithms are signed with a secret the JWKS does not contain
  // (legacy Supabase projects); only the network path can judge those.
  if (!alg || alg.startsWith('HS')) return verifyRemotely(token)

  try {
    const { payload } = await jwtVerify(token, remote.keys, {
      issuer: remote.issuer,
      algorithms: [alg],
    })

    // An API key is signed by the same project but is not a person: it carries
    // no subject and a role of `anon`/`service_role`. Requiring both closes the
    // door on one being used as a session.
    if (typeof payload.sub !== 'string' || payload.role !== 'authenticated') {
      return null
    }

    const email = typeof payload.email === 'string' ? payload.email : undefined
    return { id: payload.sub, email }
  } catch (error) {
    // A bad signature, an expired token or a wrong issuer is a decision, not a
    // hiccup — falling back to the network there would hand every forged token a
    // second opinion and make this check decorative. Only an inability to
    // *reach* a verdict (JWKS unreachable, no matching key) defers.
    const code = (error as { code?: string })?.code
    const deferrable =
      code === 'ERR_JWKS_NO_MATCHING_KEY' ||
      code === 'ERR_JWKS_MULTIPLE_MATCHING_KEYS' ||
      code === 'ERR_JWKS_INVALID' ||
      code === 'ERR_JWKS_TIMEOUT'

    if (!deferrable) return null

    console.warn('Local token verification unavailable, asking Supabase:', code)
    return verifyRemotely(token)
  }
}

/** The one 401 every route returns. */
export function unauthorized(): NextResponse {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
}
