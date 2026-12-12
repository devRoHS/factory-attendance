import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'

/** Phase 1 stub — rotating QR display lands in Phase 3. */
export function QrKioskStubPage() {
  return (
    <AppShell title="QR kiosk" roleLabel="Admin · kiosk">
      <section className="panel panel-kiosk">
        <h2>Entrance phone kiosk</h2>
        <p>
          This route will show a short-TTL rotating QR fullscreen for the old
          phone at the entrance.
        </p>
        <div className="kiosk-placeholder" aria-hidden="true">
          QR
        </div>
        <p className="muted">
          Not implemented in Phase 1. Return to{' '}
          <Link to="/admin">admin home</Link>.
        </p>
      </section>
    </AppShell>
  )
}
