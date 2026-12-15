import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useAuth } from '../contexts/AuthContext'
import {
  listActiveEmployees,
  listAdminHistory,
  type AdminAttendanceEvent,
} from '../lib/attendance'
import { listActiveCrews } from '../lib/schedule'
import { listActiveSites } from '../lib/clock'
import { roleLabelKo } from '../lib/roles'
import { addDaysYmd, chicagoTodayYmd, formatChicagoDateTime } from '../lib/time'
import { APP_TIMEZONE, type Crew, type Site } from '../types/database'

export function AdminHistoryPage() {
  const { profile } = useAuth()
  const today = chicagoTodayYmd()
  const [fromYmd, setFromYmd] = useState(() => addDaysYmd(today, -6))
  const [toYmd, setToYmd] = useState(today)
  const [employeeId, setEmployeeId] = useState('')
  const [crewId, setCrewId] = useState('')
  const [siteId, setSiteId] = useState('')

  const [employees, setEmployees] = useState<{ id: string; full_name: string }[]>([])
  const [crews, setCrews] = useState<Crew[]>([])
  const [sites, setSites] = useState<Site[]>([])

  const [rows, setRows] = useState<AdminAttendanceEvent[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all([listActiveEmployees(), listActiveCrews(), listActiveSites()]).then(
      ([emp, crew, site]) => {
        if (cancelled) return
        if (emp.error || crew.error || site.error) {
          setError(emp.error || crew.error || site.error)
          return
        }
        setEmployees(emp.data.map((e) => ({ id: e.id, full_name: e.full_name })))
        setCrews(crew.data)
        setSites(site.data)
      },
    )
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const initialFrom = addDaysYmd(chicagoTodayYmd(), -6)
    const initialTo = chicagoTodayYmd()
    void listAdminHistory({
      fromYmd: initialFrom,
      toYmd: initialTo,
    }).then(({ data, error: loadError }) => {
      if (cancelled) return
      setLoading(false)
      if (loadError) {
        setError(loadError)
        setRows([])
        return
      }
      setRows(data)
    })
    return () => {
      cancelled = true
    }
  }, [])

  async function onSearch(e?: FormEvent) {
    e?.preventDefault()
    if (fromYmd > toYmd) {
      setError('From date must be on or before To date.')
      return
    }
    setLoading(true)
    setError(null)
    const { data, error: loadError } = await listAdminHistory({
      fromYmd,
      toYmd,
      employeeId: employeeId || undefined,
      crewId: crewId || undefined,
      siteId: siteId || undefined,
    })
    setLoading(false)
    if (loadError) {
      setError(loadError)
      setRows([])
      return
    }
    setRows(data)
  }

  return (
    <AppShell title="이력" roleLabel={roleLabelKo(profile?.role)}>
      <p className="back-link">
        <Link to="/admin">← 관리자 홈</Link>
      </p>

      <section className="panel">
        <h2>출결 이력</h2>
        <p className="muted">
          직원·조·현장·CT 날짜 범위로 필터합니다. 시각은{' '}
          <strong>{APP_TIMEZONE}</strong>. CSV는{' '}
          <Link to="/admin/export">엑셀 내보내기</Link>에서.
        </p>

        <form className="filter-grid" onSubmit={(e) => void onSearch(e)}>
          <label>
            From (CT)
            <input type="date" value={fromYmd} onChange={(e) => setFromYmd(e.target.value)} required />
          </label>
          <label>
            To (CT)
            <input type="date" value={toYmd} onChange={(e) => setToYmd(e.target.value)} required />
          </label>
          <label>
            Employee
            <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">All employees</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.full_name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Crew
            <select value={crewId} onChange={(e) => setCrewId(e.target.value)}>
              <option value="">All crews</option>
              {crews.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Site
            <select value={siteId} onChange={(e) => setSiteId(e.target.value)}>
              <option value="">All sites</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <div className="filter-actions">
            <button type="submit" className="btn-primary" disabled={loading}>
              {loading ? 'Loading…' : 'Search'}
            </button>
          </div>
        </form>

        {error && (
          <p className="banner banner-error" role="alert">
            {error}
          </p>
        )}

        {!loading && rows.length === 0 && !error && (
          <p className="muted">No events in this range.</p>
        )}

        {rows.length > 0 && (
          <div className="data-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">When (CT)</th>
                  <th scope="col">Type</th>
                  <th scope="col">Employee</th>
                  <th scope="col">Crew</th>
                  <th scope="col">Site</th>
                  <th scope="col">Method</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{formatChicagoDateTime(row.recorded_at)}</td>
                    <td>
                      <span className={`event-type event-${row.event_type}`}>{row.event_type}</span>
                    </td>
                    <td>{row.employee_name}</td>
                    <td>{row.crew_name ?? <span className="muted">—</span>}</td>
                    <td>{row.site_name ?? <span className="muted">—</span>}</td>
                    <td>{row.method}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppShell>
  )
}
