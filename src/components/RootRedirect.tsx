import { Navigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { homePathForRole } from '../lib/roles'

/**
 * `/` entry: wait for persisted session restore, then send signed-in users to
 * their role home (employee → /app clock) and everyone else to /login.
 */
export function RootRedirect() {
  const { session, profile, loading, configured } = useAuth()

  if (loading) {
    return (
      <main className="page">
        <p className="muted">Loading…</p>
      </main>
    )
  }

  if (!configured || !session || !profile || !profile.is_active) {
    return <Navigate to="/login" replace />
  }

  return <Navigate to={homePathForRole(profile.role)} replace />
}
