import { Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { APP_TIMEZONE } from '../types/database'
import { AppShell } from '../components/AppShell'

export function AdminHomePage() {
  const { profile } = useAuth()

  return (
    <AppShell title="Admin" roleLabel="Admin">
      <section className="panel">
        <h2>Hello{profile ? `, ${profile.full_name}` : ''}</h2>
        <p className="muted">
          Manage crews, schedules, and attendance. Business day:{' '}
          <strong>{APP_TIMEZONE}</strong>.
        </p>
        <nav className="admin-nav">
          <Link to="/admin/qr">QR mint / kiosk (Phase 2)</Link>
        </nav>
        <ul className="placeholder-list">
          <li>Mint / rotate short-TTL QR tokens — available on the QR page</li>
          <li>Fullscreen rotating QR display — Phase 3</li>
          <li>Live status — Phase 5</li>
          <li>Schedule editor — Phase 4</li>
          <li>History / Excel export — Phase 5</li>
        </ul>
        <p className="muted">
          Provision employee accounts in the Supabase Auth dashboard (no
          self-signup). See README.
        </p>
      </section>
    </AppShell>
  )
}
