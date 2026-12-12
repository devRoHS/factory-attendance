import { Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { APP_TIMEZONE, SHIFT_HOURS } from '../types/database'
import { AppShell } from '../components/AppShell'

export function EmployeeHomePage() {
  const { profile } = useAuth()

  return (
    <AppShell title="My day" roleLabel="Employee">
      <section className="panel">
        <h2>Welcome{profile ? `, ${profile.full_name}` : ''}</h2>
        <p className="muted">
          Timezone: <strong>{APP_TIMEZONE}</strong>. Day{' '}
          {SHIFT_HOURS.day.start}–{SHIFT_HOURS.day.end}, Night{' '}
          {SHIFT_HOURS.night.start}–{SHIFT_HOURS.night.end}.
        </p>
        <p>
          Today&apos;s crew and shift will appear here in a later phase. Clock-in
          via rotating QR is Phase 2.
        </p>
        <ul className="placeholder-list">
          <li>Today schedule (crew · day / night / off) — coming soon</li>
          <li>QR clock in / out — coming soon</li>
          <li>My recent attendance — coming soon</li>
        </ul>
        <p className="muted">
          <Link to="/login">Switch account</Link> is available after sign-out
          from the header.
        </p>
      </section>
    </AppShell>
  )
}
