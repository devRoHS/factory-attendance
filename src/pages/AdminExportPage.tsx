import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useAuth } from '../contexts/AuthContext'
import {
  buildExportFromFilters,
  downloadTextFile,
  listActiveEmployees,
  type HoursPairRow,
  type HoursSummaryRow,
} from '../lib/attendance'
import { listActiveCrews } from '../lib/schedule'
import { listActiveSites } from '../lib/clock'
import { roleLabelKo } from '../lib/roles'
import { addDaysYmd, chicagoTodayYmd, formatChicagoDateTime } from '../lib/time'
import { APP_TIMEZONE, type Crew, type Site } from '../types/database'

export function AdminExportPage() {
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

  const [pairs, setPairs] = useState<HoursPairRow[]>([])
  const [summary, setSummary] = useState<HoursSummaryRow[]>([])
  const [csv, setCsv] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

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

  async function onPreview(e?: FormEvent) {
    e?.preventDefault()
    if (fromYmd > toYmd) {
      setError('From date must be on or before To date.')
      return
    }
    setLoading(true)
    setError(null)
    setStatus(null)
    const result = await buildExportFromFilters({
      fromYmd,
      toYmd,
      employeeId: employeeId || undefined,
      crewId: crewId || undefined,
      siteId: siteId || undefined,
    })
    setLoading(false)
    if (result.error) {
      setError(result.error)
      setPairs([])
      setSummary([])
      setCsv(null)
      return
    }
    setPairs(result.pairs)
    setSummary(result.summary)
    setCsv(result.csv)
    setStatus(
      result.pairs.length === 0
        ? 'No punches in this range — CSV would be headers only.'
        : `Ready: ${result.summary.length} employee(s), ${result.pairs.length} in/out row(s).`,
    )
  }

  function onDownload() {
    if (!csv) {
      setError('Preview first, then download.')
      return
    }
    const filename = `attendance_${fromYmd}_${toYmd}.csv`
    downloadTextFile(filename, csv)
    setStatus(`Downloaded ${filename} (UTF-8 CSV — opens in Excel).`)
  }

  return (
    <AppShell title="내보내기" roleLabel={roleLabelKo(profile?.role)}>
      <p className="back-link">
        <Link to="/admin">← 관리자 홈</Link>
      </p>

      <section className="panel">
        <h2>엑셀 / CSV 내보내기</h2>
        <p className="muted">
          기간별 직원 출퇴근 쌍·시간 요약. UTF-8 CSV(엑셀 호환)로 다운로드합니다.
          시간대 <strong>{APP_TIMEZONE}</strong>. 퇴근 없는 출근은 시간 칸이 비어
          있습니다.
        </p>

        <form className="filter-grid" onSubmit={(e) => void onPreview(e)}>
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
          <div className="filter-actions btn-row">
            <button type="submit" className="btn-secondary" disabled={loading}>
              {loading ? 'Building…' : 'Preview'}
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={loading || !csv}
              onClick={onDownload}
            >
              Download CSV
            </button>
          </div>
        </form>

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

        {summary.length > 0 && (
          <>
            <h3>Hours summary</h3>
            <div className="data-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Employee</th>
                    <th scope="col">Crew</th>
                    <th scope="col">Paired shifts</th>
                    <th scope="col">Total hours</th>
                    <th scope="col">Open punches</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.map((s) => (
                    <tr key={s.employeeId}>
                      <td>{s.employeeName}</td>
                      <td>{s.crewName ?? <span className="muted">—</span>}</td>
                      <td>{s.pairCount}</td>
                      <td>{s.totalHours}</td>
                      <td>{s.openPunches}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {pairs.length > 0 && (
          <>
            <h3>In/out detail</h3>
            <div className="data-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Employee</th>
                    <th scope="col">Work date</th>
                    <th scope="col">In (CT)</th>
                    <th scope="col">Out (CT)</th>
                    <th scope="col">Hours</th>
                    <th scope="col">Open</th>
                  </tr>
                </thead>
                <tbody>
                  {pairs.map((p, idx) => (
                    <tr key={`${p.employeeId}-${p.clockInIso}-${idx}`}>
                      <td>{p.employeeName}</td>
                      <td>{p.workDateCt}</td>
                      <td>{formatChicagoDateTime(p.clockInIso)}</td>
                      <td>
                        {p.clockOutIso ? (
                          formatChicagoDateTime(p.clockOutIso)
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>{p.hours == null ? <span className="muted">—</span> : p.hours}</td>
                      <td>{p.open ? 'yes' : 'no'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </AppShell>
  )
}
