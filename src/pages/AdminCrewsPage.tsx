import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import {
  assignEmployeeToCrew,
  loadCrewMembershipBoard,
  unassignEmployee,
  type ActiveMembership,
  type CrewMembershipBoard,
} from '../lib/crews'
import { chicagoTodayYmd } from '../lib/time'
import { APP_TIMEZONE, type Crew } from '../types/database'

export function AdminCrewsPage() {
  const [asOf] = useState(() => chicagoTodayYmd())
  const [board, setBoard] = useState<CrewMembershipBoard | null>(null)
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  async function reload() {
    setLoading(true)
    setError(null)
    const { data, error: loadError } = await loadCrewMembershipBoard(asOf)
    setLoading(false)
    if (loadError) {
      setError(loadError)
      setBoard(null)
      return
    }
    setBoard(data)
  }

  useEffect(() => {
    let cancelled = false
    void loadCrewMembershipBoard(asOf).then(({ data, error: loadError }) => {
      if (cancelled) return
      setLoading(false)
      if (loadError) {
        setError(loadError)
        setBoard(null)
        return
      }
      setBoard(data)
    })
    return () => {
      cancelled = true
    }
  }, [asOf])

  async function onMove(employeeId: string, fullName: string, crewId: string) {
    if (!crewId) return
    setBusyId(employeeId)
    setError(null)
    setStatus(null)
    const { error: moveError } = await assignEmployeeToCrew(employeeId, crewId, asOf)
    setBusyId(null)
    if (moveError) {
      setError(moveError)
      return
    }
    const crewName = board?.crews.find((c) => c.id === crewId)?.name ?? 'crew'
    setStatus(`Moved ${fullName} → ${crewName} (effective ${asOf}).`)
    await reload()
  }

  async function onUnassign(employeeId: string, fullName: string) {
    const ok = window.confirm(
      `Remove ${fullName} from their crew effective today (${asOf})? They will show as unassigned until reassigned.`,
    )
    if (!ok) return
    setBusyId(employeeId)
    setError(null)
    setStatus(null)
    const { error: unassignError } = await unassignEmployee(employeeId, asOf)
    setBusyId(null)
    if (unassignError) {
      setError(unassignError)
      return
    }
    setStatus(`Unassigned ${fullName} (effective ${asOf}).`)
    await reload()
  }

  const crews = board?.crews ?? []
  const unassigned = board?.unassigned ?? []
  const memberCount = crews.reduce((n, c) => n + (board?.byCrew[c.id]?.length ?? 0), 0)

  return (
    <AppShell title="Crews" roleLabel="Admin">
      <p className="back-link">
        <Link to="/admin">← Admin home</Link>
      </p>

      <section className="panel">
        <h2>Crew membership</h2>
        <p className="muted">
          Move people between crews. Changes are effective <strong>{asOf}</strong> (
          {APP_TIMEZONE}): prior membership ends yesterday CT; new row starts today. This is
          separate from the schedule editor (crew × date day/night/off).
        </p>

        <div className="schedule-toolbar">
          <div className="btn-row">
            <button
              type="button"
              className="btn-secondary"
              disabled={loading || busyId !== null}
              onClick={() => void reload()}
            >
              {loading ? 'Loading…' : 'Refresh'}
            </button>
          </div>
          <p className="muted" style={{ margin: 0 }}>
            {!loading && board
              ? `${memberCount} assigned · ${unassigned.length} unassigned · ${crews.length} crews`
              : null}
          </p>
        </div>

        {error && (
          <p className="banner banner-error" role="alert">
            {error}
          </p>
        )}
        {status && (
          <p className="banner banner-success" role="status">
            {status}
          </p>
        )}
        {loading && <p className="muted">Loading memberships…</p>}
        {!loading && crews.length === 0 && (
          <p className="banner banner-warn">
            No active crews. Run <code>supabase/seed.sql</code> (Crew A–D) in the SQL Editor.
          </p>
        )}

        {!loading &&
          crews.map((crew) => (
            <CrewBlock
              key={crew.id}
              crew={crew}
              members={board?.byCrew[crew.id] ?? []}
              crews={crews}
              busyId={busyId}
              onMove={onMove}
              onUnassign={onUnassign}
            />
          ))}

        {!loading && (
          <div className="live-crew-block">
            <div className="live-crew-head">
              <h3>Unassigned</h3>
              <span className="pill">{unassigned.length}</span>
            </div>
            {unassigned.length === 0 ? (
              <p className="muted">All active employees are on a crew.</p>
            ) : (
              <ul className="crew-member-list">
                {unassigned.map((emp) => (
                  <li key={emp.id} className="crew-member-row">
                    <span className="crew-member-name">{emp.full_name}</span>
                    <label className="crew-member-action">
                      <span className="visually-hidden">Assign {emp.full_name} to crew</span>
                      <select
                        className="slot-select"
                        value=""
                        disabled={busyId === emp.id}
                        onChange={(e) => {
                          const crewId = e.target.value
                          if (!crewId) return
                          void onMove(emp.id, emp.full_name, crewId)
                        }}
                      >
                        <option value="">Assign to…</option>
                        {crews.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    </AppShell>
  )
}

function CrewBlock({
  crew,
  members,
  crews,
  busyId,
  onMove,
  onUnassign,
}: {
  crew: Crew
  members: ActiveMembership[]
  crews: Crew[]
  busyId: string | null
  onMove: (employeeId: string, fullName: string, crewId: string) => void
  onUnassign: (employeeId: string, fullName: string) => void
}) {
  const otherCrews = crews.filter((c) => c.id !== crew.id)

  return (
    <div className="live-crew-block">
      <div className="live-crew-head">
        <h3>{crew.name}</h3>
        <span className="pill">{members.length}</span>
      </div>
      {members.length === 0 ? (
        <p className="muted">No members.</p>
      ) : (
        <ul className="crew-member-list">
          {members.map((m) => (
            <li key={m.id} className="crew-member-row">
              <span className="crew-member-name">{m.full_name}</span>
              <div className="crew-member-actions">
                <label className="crew-member-action">
                  <span className="visually-hidden">Move {m.full_name}</span>
                  <select
                    className="slot-select"
                    value=""
                    disabled={busyId === m.employee_id}
                    onChange={(e) => {
                      const crewId = e.target.value
                      if (!crewId) return
                      void onMove(m.employee_id, m.full_name, crewId)
                    }}
                  >
                    <option value="">Move to…</option>
                    {otherCrews.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="btn-secondary btn-compact"
                  disabled={busyId === m.employee_id}
                  onClick={() => void onUnassign(m.employee_id, m.full_name)}
                >
                  Unassign
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
