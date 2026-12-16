import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { homePathForRole } from '../lib/roles'
import type { UserRole } from '../types/database'

interface ProtectedRouteProps {
  children: ReactNode
  /** Single role or any of several (e.g. master | kiosk for `/admin/qr`). */
  role?: UserRole | UserRole[]
}

function loginPathWithReturn(pathname: string, search: string): string {
  const next = `${pathname}${search}`
  if (!next || next === '/' || next.startsWith('/login')) return '/login'
  return `/login?next=${encodeURIComponent(next)}`
}

function roleAllowed(
  profileRole: UserRole,
  required: UserRole | UserRole[] | undefined,
): boolean {
  if (!required) return true
  if (Array.isArray(required)) return required.includes(profileRole)
  return profileRole === required
}

export function ProtectedRoute({ children, role }: ProtectedRouteProps) {
  const { session, profile, loading, configured } = useAuth()
  const location = useLocation()

  // Wait for localStorage session restore before any login redirect so QR
  // deep links (/app?token=…) do not bounce signed-in employees to /login.
  if (loading) {
    return (
      <main className="page">
        <p className="muted">Loading…</p>
      </main>
    )
  }

  if (!configured) {
    return <Navigate to="/login" replace />
  }

  if (!session) {
    return (
      <Navigate
        to={loginPathWithReturn(location.pathname, location.search)}
        replace
      />
    )
  }

  if (!profile) {
    return (
      <main className="page">
        <p className="banner banner-error" role="alert">
          Signed in, but no profile row was found. Ask an admin to ensure your
          Auth user has a matching <code>profiles</code> record and is active.
        </p>
      </main>
    )
  }

  if (!profile.is_active) {
    return (
      <main className="page">
        <p className="banner banner-error" role="alert">
          This account is inactive. Contact an admin.
        </p>
      </main>
    )
  }

  if (!roleAllowed(profile.role, role)) {
    return <Navigate to={homePathForRole(profile.role)} replace />
  }

  return children
}
