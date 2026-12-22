/**
 * @jest-environment node
 *
 * These sign real tokens with a real ES256 key and serve a real JWKS, because
 * the thing under test is a signature check — a mocked verifier would pass
 * whatever it was told to pass.
 *
 * The cases that matter are the negative ones: a bad signature must be rejected
 * outright, NOT quietly retried against Supabase, or the local check becomes
 * decorative and every forged token still gets a second opinion.
 */

import { NextRequest } from 'next/server'
import { SignJWT, generateKeyPair, exportJWK, type JWK } from 'jose'

jest.mock('server-only', () => ({}))

const mockGetUser = jest.fn()
jest.mock('@/lib/supabase/server', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser: mockGetUser } }),
}))

const SUPABASE_URL = 'https://project.supabase.co'
const ISSUER = `${SUPABASE_URL}/auth/v1`
const USER_ID = '00000000-0000-4000-8000-000000000001'

let signingKey: CryptoKey
let otherKey: CryptoKey
let publicJwk: JWK

const bearer = (token: string) =>
  new NextRequest('http://localhost/api/whatever', {
    headers: { Authorization: `Bearer ${token}` },
  })

const sign = async (
  key: CryptoKey,
  claims: Record<string, unknown> = {},
  expires = '1h'
) =>
  new SignJWT({ role: 'authenticated', email: 'me@example.com', ...claims })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
    .setIssuer(ISSUER)
    .setSubject((claims.sub as string) ?? USER_ID)
    .setIssuedAt()
    .setExpirationTime(expires)
    .sign(key)

beforeAll(async () => {
  const pair = await generateKeyPair('ES256', { extractable: true })
  const other = await generateKeyPair('ES256', { extractable: true })
  signingKey = pair.privateKey as CryptoKey
  otherKey = other.privateKey as CryptoKey
  publicJwk = {
    ...(await exportJWK(pair.publicKey)),
    kid: 'test-key',
    alg: 'ES256',
  }
})

/** Load the module fresh so its cached JWKS doesn't leak between tests. */
const loadModule = async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = SUPABASE_URL
  let mod: typeof import('../require-user')
  await jest.isolateModulesAsync(async () => {
    mod = await import('../require-user')
  })
  return mod!
}

beforeEach(() => {
  jest.clearAllMocks()
  global.fetch = jest.fn(
    async () =>
      new Response(JSON.stringify({ keys: [publicJwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
  ) as unknown as typeof fetch
})

describe('getAuthenticatedUser', () => {
  it('accepts a properly signed access token without calling Supabase', async () => {
    const { getAuthenticatedUser } = await loadModule()

    const user = await getAuthenticatedUser(bearer(await sign(signingKey)))

    expect(user).toEqual({ id: USER_ID, email: 'me@example.com' })
    expect(mockGetUser).not.toHaveBeenCalled()
  })

  it('rejects a token signed by a different key, and does not fall back', async () => {
    const { getAuthenticatedUser } = await loadModule()

    const user = await getAuthenticatedUser(bearer(await sign(otherKey)))

    expect(user).toBeNull()
    // The whole point: a forged signature must not get a second chance at the
    // network path, which would make the local check worth nothing.
    expect(mockGetUser).not.toHaveBeenCalled()
  })

  it('rejects an expired token', async () => {
    const { getAuthenticatedUser } = await loadModule()

    const expired = await sign(signingKey, {}, '-1h')
    expect(await getAuthenticatedUser(bearer(expired))).toBeNull()
    expect(mockGetUser).not.toHaveBeenCalled()
  })

  it('rejects a token issued by someone else', async () => {
    const { getAuthenticatedUser } = await loadModule()

    const foreign = await new SignJWT({ role: 'authenticated' })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
      .setIssuer('https://evil.example.com/auth/v1')
      .setSubject(USER_ID)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(signingKey)

    expect(await getAuthenticatedUser(bearer(foreign))).toBeNull()
  })

  it('rejects an API key rather than a user token', async () => {
    const { getAuthenticatedUser } = await loadModule()

    // Shape of a Supabase anon/service key: signed, but no subject and a role
    // that is not a logged-in person.
    const apiKey = await new SignJWT({ role: 'anon' })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
      .setIssuer(ISSUER)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(signingKey)

    expect(await getAuthenticatedUser(bearer(apiKey))).toBeNull()
  })

  it('falls back to Supabase for a symmetrically signed token', async () => {
    const { getAuthenticatedUser } = await loadModule()

    // Projects still on the legacy shared JWT secret sign HS256, which no
    // published JWKS can verify — those must keep working over the network.
    const hs = await new SignJWT({ role: 'authenticated' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(ISSUER)
      .setSubject(USER_ID)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('a'.repeat(40)))

    mockGetUser.mockResolvedValue({
      data: { user: { id: USER_ID, email: 'me@example.com' } },
      error: null,
    })

    expect(await getAuthenticatedUser(bearer(hs))).toEqual({
      id: USER_ID,
      email: 'me@example.com',
    })
    expect(mockGetUser).toHaveBeenCalledWith(hs)
  })

  it('returns null without any network call when the header is missing', async () => {
    const { getAuthenticatedUser } = await loadModule()

    const bare = new NextRequest('http://localhost/api/whatever')
    expect(await getAuthenticatedUser(bare)).toBeNull()
    expect(mockGetUser).not.toHaveBeenCalled()
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('returns null for a non-Bearer authorization scheme', async () => {
    const { getAuthenticatedUser } = await loadModule()

    const basic = new NextRequest('http://localhost/api/whatever', {
      headers: { Authorization: 'Basic dXNlcjpwYXNz' },
    })
    expect(await getAuthenticatedUser(basic)).toBeNull()
    expect(mockGetUser).not.toHaveBeenCalled()
  })
})
