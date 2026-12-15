import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import {
  SESSION_IDLE_MS,
  sessionTimeoutApplies,
} from '../lib/sessionTimeout'
import { normalizeLocale } from '../lib/i18n'
import type { Profile } from '../types/database'

interface AuthContextValue {
  session: Session | null
  user: User | null
  profile: Profile | null
  loading: boolean
  configured: boolean
  /**
   * Epoch ms when the client idle window ends.
   * Null when unsigned-in or role is not master/admin (employee/kiosk have no idle timeout).
   */
  sessionIdleDeadline: number | null
  signIn: (email: string, password: string) => Promise<{ error: string | null }>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
  /** Reset the 20-minute idle window and refresh the Supabase session if possible. */
  extendSession: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle()

  if (error) {
    console.error('[auth] profile fetch failed', error.message)
    return null
  }
  if (!data) return null
  const row = data as Profile & { locale?: string | null }
  // Pre-migration rows / missing column → treat as KR.
  return { ...row, locale: normalizeLocale(row.locale) }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [sessionIdleDeadline, setSessionIdleDeadline] = useState<number | null>(
    null,
  )

  const refreshProfile = useCallback(async () => {
    const userId = (await supabase.auth.getUser()).data.user?.id
    if (!userId) {
      setProfile(null)
      return
    }
    setProfile(await fetchProfile(userId))
  }, [])

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false)
      return
    }

    let mounted = true

    // Restore persisted session from localStorage before any route decides to
    // bounce to /login (critical for QR deep links like /app?token=…).
    void supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return
      setSession(data.session)
      if (data.session?.user) {
        setProfile(await fetchProfile(data.session.user.id))
      } else {
        setProfile(null)
      }
      if (mounted) setLoading(false)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      if (nextSession?.user) {
        void fetchProfile(nextSession.user.id).then((p) => {
          if (mounted) setProfile(p)
        })
      } else {
        setProfile(null)
      }
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [])

  // Start / clear the client idle window when the signed-in subject changes.
  // Master + admin are timed out; employee + kiosk keep their persisted sessions.
  const idleSubjectKey =
    session?.user?.id && sessionTimeoutApplies(profile?.role)
      ? `${session.user.id}:${profile!.role}`
      : null

  useEffect(() => {
    if (!idleSubjectKey) {
      setSessionIdleDeadline(null)
      return
    }
    setSessionIdleDeadline(Date.now() + SESSION_IDLE_MS)
  }, [idleSubjectKey])

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    })
    return { error: error?.message ?? null }
  }, [])

  const signOut = useCallback(async () => {
    setSessionIdleDeadline(null)
    await supabase.auth.signOut()
    setSession(null)
    setProfile(null)
  }, [])

  const extendSession = useCallback(async () => {
    if (!sessionTimeoutApplies(profile?.role)) return
    setSessionIdleDeadline(Date.now() + SESSION_IDLE_MS)
    if (!isSupabaseConfigured) return
    const { error } = await supabase.auth.refreshSession()
    if (error) {
      console.error('[auth] session refresh on extend failed', error.message)
    }
  }, [profile?.role])

  // Force sign-out when the idle deadline passes (master/admin).
  useEffect(() => {
    if (sessionIdleDeadline == null) return

    const check = () => {
      if (Date.now() >= sessionIdleDeadline) {
        void signOut()
      }
    }

    check()
    const id = window.setInterval(check, 1000)
    return () => window.clearInterval(id)
  }, [sessionIdleDeadline, signOut])

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      loading,
      configured: isSupabaseConfigured,
      sessionIdleDeadline,
      signIn,
      signOut,
      refreshProfile,
      extendSession,
    }),
    [
      session,
      profile,
      loading,
      sessionIdleDeadline,
      signIn,
      signOut,
      refreshProfile,
      extendSession,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
