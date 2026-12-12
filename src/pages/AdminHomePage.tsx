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
          <Link to="/admin/qr">QR kiosk / mint</Link>
          <Link to="/admin/schedule">Schedule editor</Link>
        </nav>
        <ul className="placeholder-list">
          <li>Fullscreen rotating QR for entrance phone — open QR kiosk</li>
          <li>Schedule editor — 4 crews × week day/night/off</li>
          <li>Live status — Phase 5</li>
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
