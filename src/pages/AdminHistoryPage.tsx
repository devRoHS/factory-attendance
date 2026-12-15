import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AdminShell } from '../components/AdminShell'
import {
  listActiveEmployees,
  listAdminHistory,
  type AdminAttendanceEvent,
} from '../lib/attendance'
import { listActiveCrews } from '../lib/schedule'
import { listActiveSites } from '../lib/clock'
import { addDaysYmd, chicagoTodayYmd, formatChicagoDateTime } from '../lib/time'
import { APP_TIMEZONE, type Crew, type Site } from '../types/database'

export function AdminHistoryPage() {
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
      setError('시작일은 종료일 이전이어야 합니다.')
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
    <AdminShell>
      <section className="panel">
        <h2>출결 이력</h2>
        <p className="muted">
          직원·조·현장·CT 날짜 범위로 필터합니다. 시각은{' '}
          <strong>{APP_TIMEZONE}</strong>. CSV는{' '}
          <Link to="/admin/export">엑셀 내보내기</Link>에서.
        </p>

        <form className="filter-grid" onSubmit={(e) => void onSearch(e)}>
          <label>
            시작 (CT)
            <input type="date" value={fromYmd} onChange={(e) => setFromYmd(e.target.value)} required />
          </label>
          <label>
            종료 (CT)
            <input type="date" value={toYmd} onChange={(e) => setToYmd(e.target.value)} required />
          </label>
          <label>
            직원
            <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">전체 직원</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.full_name}
                </option>
              ))}
            </select>
          </label>
          <label>
            조
            <select value={crewId} onChange={(e) => setCrewId(e.target.value)}>
              <option value="">전체 조</option>
              {crews.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            현장
            <select value={siteId} onChange={(e) => setSiteId(e.target.value)}>
              <option value="">전체 현장</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <div className="filter-actions">
            <button type="submit" className="btn-primary" disabled={loading}>
              {loading ? '불러오는 중…' : '검색'}
            </button>
          </div>
        </form>

        {error && (
          <p className="banner banner-error" role="alert">
            {error}
          </p>
        )}

        {!loading && rows.length === 0 && !error && (
          <p className="muted">이 기간에 기록이 없습니다.</p>
        )}

        {rows.length > 0 && (
          <div className="data-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">시각 (CT)</th>
                  <th scope="col">구분</th>
                  <th scope="col">직원</th>
                  <th scope="col">조</th>
                  <th scope="col">현장</th>
                  <th scope="col">방법</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{formatChicagoDateTime(row.recorded_at)}</td>
                    <td>
                      <span className={`event-type event-${row.event_type}`}>
                        {row.event_type === 'in' ? '출근' : '퇴근'}
                      </span>
                    </td>
                    <td>{row.employee_name}</td>
                    <td>{row.crew_name ?? <span className="muted">—</span>}</td>
                    <td>{row.site_name ?? <span className="muted">—</span>}</td>
                    <td>{row.method === 'qr' ? 'QR' : '수동'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AdminShell>
  )
}
