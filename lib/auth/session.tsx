'use client'

import {
  createContext,
  useContext,
  useEffect,
  useState,
  ReactNode,
} from 'react'
import { supabase } from '@/lib/supabase/client'
import type { User, Session } from '@supabase/supabase-js'

interface AuthContextType {
  user: User | null
  session: Session | null
  loading: boolean
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

/**
 * Single source of auth state for the whole app. Runs one `getSession()` and
 * one `onAuthStateChange` subscription — previously every `useAuth()` call site
 * (including each MaterialCard) ran its own, fanning out session resolutions.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // Supabase reports one sign-in several times — getSession, SIGNED_IN,
    // INITIAL_SESSION, and SIGNED_IN again on every tab refocus — each time as a
    // fresh object carrying the same token. Every data fetch in the app is an
    // effect keyed on `session`, so each fresh object meant refetching the page
    // (measured: /api/quizzes requested 5 times per visit). Keep the object we
    // already have until the token actually changes.
    const update = (next: Session | null) => {
      // USER_UPDATED can keep the token, so the user's own timestamp counts too.
      setSession((prev) =>
        prev?.access_token === next?.access_token &&
        prev?.user?.updated_at === next?.user?.updated_at
          ? prev
          : next
      )
      setLoading(false)
    }

    supabase.auth.getSession().then(({ data: { session } }) => update(session))

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => update(session))

    return () => subscription.unsubscribe()
  }, [])

  return (
    <AuthContext.Provider
      value={{ user: session?.user ?? null, session, loading }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = (): AuthContextType => {
  const ctx = useContext(AuthContext)
  if (ctx === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return ctx
}

export const signOut = async () => {
  await supabase.auth.signOut()
}
