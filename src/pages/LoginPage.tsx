import { useState, type FormEvent } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { BrandMark } from '../components/BrandMark'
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

  // master | admin desk — land on live status, not a link list
  if (decoded.startsWith('/app')) return '/admin/live'
  if (decoded === '/admin') return '/admin/live'
  // Admin cannot open the QR kiosk or 기록관리; bounce ?next= to the desk home.
  if (
    role === 'admin' &&
    (decoded === '/admin/qr' ||
      decoded.startsWith('/admin/qr?') ||
      decoded === '/admin/records' ||
      decoded.startsWith('/admin/records?'))
  ) {
    return '/admin/live'
  }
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
          <p className="muted">불러오는 중…</p>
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
        <BrandMark variant="wordmark" className="login-wordmark" />
        <p className="brand">한국타이어 TP2 CS 근무이력관리</p>
        <h1>로그인</h1>
        <p className="muted">지급받은 계정으로 로그인하세요.</p>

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
            이메일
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
            비밀번호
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
            {submitting ? '로그인 중…' : '로그인'}
          </button>
        </form>
      </div>
    </main>
  )
}
