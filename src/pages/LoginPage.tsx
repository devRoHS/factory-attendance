import { useState, type FormEvent } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { homePathForRole } from '../lib/roles'
import type { UserRole } from '../types/database'

/** Only allow same-origin relative paths; clamp by role. */
function safeNextPath(raw: string | null, role: UserRole): string {
  const fallback = homePathForRole(role)
  if (!raw) return fallback
  let decoded = raw
  try {
    decoded = decodeURIComponent(raw)
  } catch {
    return fallback
  }
  if (!decoded.startsWith('/') || decoded.startsWith('//') || decoded.startsWith('/login')) {
    return fallback
  }

  if (role === 'kiosk') {
    if (decoded === '/admin/qr' || decoded.startsWith('/admin/qr?')) return decoded
    return '/admin/qr'
  }

  if (role === 'employee') {
    if (decoded.startsWith('/admin')) return '/app'
    return decoded
  }

  // admin
  if (decoded.startsWith('/app')) return '/admin'
  return decoded
}

export function LoginPage() {
  const { signIn, session, profile, loading, configured } = useAuth()
  const [searchParams] = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // After session restore (or successful sign-in), skip the form and honor ?next=
  // so QR deep links return to /app?token=… without asking for credentials again.
  if (loading) {
    return (
      <main className="page page-login">
        <div className="login-panel">
          <p className="muted">Loading…</p>
        </div>
      </main>
    )
  }

  if (session && profile) {
    return (
      <Navigate
        to={safeNextPath(searchParams.get('next'), profile.role)}
        replace
      />
    )
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    const { error: signInError } = await signIn(email.trim(), password)
    setSubmitting(false)
    if (signInError) setError(signInError)
  }

  return (
    <main className="page page-login">
      <div className="login-panel">
        <p className="brand">Factory Attendance</p>
        <h1>Sign in</h1>
        <p className="muted">
          Accounts are created by an admin. There is no self-signup. Sign in
          with the email your admin gave you.
        </p>

        {!configured && (
          <p className="banner banner-warn" role="status">
            Supabase env vars are missing. Locally: add{' '}
            <code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_ANON_KEY</code> to <code>.env.local</code>. On
            Cloudflare Pages: set them as encrypted Secrets (see README), then
            retry the deployment.
          </p>
        )}

        <form onSubmit={onSubmit} className="stack">
          <label>
            Email
            <input
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={!configured || submitting}
              placeholder="you@example.com"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={!configured || submitting}
            />
          </label>
          {error && (
            <p className="banner banner-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" disabled={!configured || submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </main>
  )
}
