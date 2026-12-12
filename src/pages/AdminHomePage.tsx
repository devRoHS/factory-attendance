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
          <Link to="/admin/live">Live status</Link>
          <Link to="/admin/history">History</Link>
          <Link to="/admin/export">Excel / CSV export</Link>
          <Link to="/admin/schedule">Schedule editor</Link>
          <Link to="/admin/crews">Crew membership</Link>
          <Link to="/admin/qr">QR kiosk / mint</Link>
        </nav>
        <ul className="placeholder-list">
          <li>Live status — today (CT) by crew / day·night</li>
          <li>History — filter employee, crew, site, date range</li>
          <li>Export — period in/out + hours summary CSV</li>
          <li>Schedule editor — 4 crews × week day/night/off</li>
          <li>Crew membership — assign / move people between crews</li>
          <li>Fullscreen rotating QR for entrance phone</li>
        </ul>
        <p className="muted">
          Provision employee accounts in the Supabase Auth dashboard (no
          self-signup). See README.
        </p>
      </section>
    </AppShell>
  )
}
