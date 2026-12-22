/**
 * @jest-environment jsdom
 */
import { act, renderHook, waitFor } from '@testing-library/react'
import { useAuth, signOut, AuthProvider } from '../session'
import { supabase } from '@/lib/supabase/client'

// Mock Supabase client
jest.mock('@/lib/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: jest.fn(),
      onAuthStateChange: jest.fn(),
      signOut: jest.fn(),
    },
  },
}))

describe('useAuth', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('should return null user when not authenticated', async () => {
    ;(supabase.auth.getSession as jest.Mock).mockResolvedValue({
      data: { session: null },
    })
    ;(supabase.auth.onAuthStateChange as jest.Mock).mockReturnValue({
      data: { subscription: { unsubscribe: jest.fn() } },
    })

    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider })

    await waitFor(() => {
      expect(result.current.loading).toBe(false)
    })

    expect(result.current.user).toBeNull()
    expect(result.current.session).toBeNull()
  })

  it('should return user when authenticated', async () => {
    const mockUser = {
      id: 'user-123',
      email: 'test@example.com',
      created_at: new Date().toISOString(),
    }
    const mockSession = {
      user: mockUser,
      access_token: 'token',
      refresh_token: 'refresh',
    }

    ;(supabase.auth.getSession as jest.Mock).mockResolvedValue({
      data: { session: mockSession },
    })
    ;(supabase.auth.onAuthStateChange as jest.Mock).mockReturnValue({
      data: { subscription: { unsubscribe: jest.fn() } },
    })

    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider })

    await waitFor(() => {
      expect(result.current.loading).toBe(false)
    })

    expect(result.current.user).toEqual(mockUser)
    expect(result.current.session).toEqual(mockSession)
  })

  it('keeps the same session object while the token is unchanged', async () => {
    // Supabase reports one sign-in several times on load — getSession,
    // SIGNED_IN, INITIAL_SESSION, and SIGNED_IN again on every tab refocus —
    // each a fresh object with the same token. Every data fetch in the app is
    // an effect keyed on `session`, so each fresh object was a refetch.
    const make = (token: string) => ({
      user: { id: 'user-123' },
      access_token: token,
    })
    let emit: (event: string, session: unknown) => void = () => {}
    ;(supabase.auth.getSession as jest.Mock).mockResolvedValue({
      data: { session: make('token-a') },
    })
    ;(supabase.auth.onAuthStateChange as jest.Mock).mockImplementation((cb) => {
      emit = cb
      return { data: { subscription: { unsubscribe: jest.fn() } } }
    })

    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider })
    await waitFor(() => expect(result.current.session).not.toBeNull())
    const first = result.current.session

    act(() => emit('SIGNED_IN', make('token-a')))
    act(() => emit('INITIAL_SESSION', make('token-a')))
    expect(result.current.session).toBe(first)

    act(() => emit('TOKEN_REFRESHED', make('token-b')))
    expect(result.current.session?.access_token).toBe('token-b')

    act(() => emit('SIGNED_OUT', null))
    expect(result.current.session).toBeNull()
    expect(result.current.user).toBeNull()
  })
})

describe('signOut', () => {
  it('should call supabase signOut', async () => {
    ;(supabase.auth.signOut as jest.Mock).mockResolvedValue({ error: null })

    await signOut()

    expect(supabase.auth.signOut).toHaveBeenCalledTimes(1)
  })
})
