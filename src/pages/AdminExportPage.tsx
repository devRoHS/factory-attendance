import { useEffect, useState, type FormEvent } from 'react'
import { AdminShell } from '../components/AdminShell'
import {
  buildExportFromFilters,
  listActiveEmployees,
  type HoursPairRow,
  type HoursSummaryRow,
} from '../lib/attendance'
import { buildAttendanceXlsx, downloadBlob } from '../lib/exportWorkbook'
import { listActiveCrews } from '../lib/schedule'
import { listActiveSites } from '../lib/clock'
import {
  addDaysYmd,
  addMonthsYmd,
  chicagoTodayYmd,
  endOfMonthYmd,
  formatChicagoDateTime,
  startOfMonthYmd,
} from '../lib/time'
import { type Crew, type Site } from '../types/database'

type MonthPreset = 'prev' | 'current' | 'next'

function chicagoMonthRange(offsetMonths: number): { fromYmd: string; toYmd: string } {
  const monthStart = addMonthsYmd(startOfMonthYmd(chicagoTodayYmd()), offsetMonths)
  return { fromYmd: monthStart, toYmd: endOfMonthYmd(monthStart) }
}

export function AdminExportPage() {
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
  const [previewReady, setPreviewReady] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  const activeMonthPreset: MonthPreset | null = (() => {
    const prev = chicagoMonthRange(-1)
    const current = chicagoMonthRange(0)
    const next = chicagoMonthRange(1)
    if (fromYmd === prev.fromYmd && toYmd === prev.toYmd) return 'prev'
    if (fromYmd === current.fromYmd && toYmd === current.toYmd) return 'current'
    if (fromYmd === next.fromYmd && toYmd === next.toYmd) return 'next'
    return null
  })()

  function applyMonthPreset(preset: MonthPreset) {
    const offset = preset === 'prev' ? -1 : preset === 'next' ? 1 : 0
    const range = chicagoMonthRange(offset)
    setFromYmd(range.fromYmd)
    setToYmd(range.toYmd)
    setError(null)
    setStatus(null)
  }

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
      setError('시작일은 종료일 이전이어야 합니다.')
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
      setPreviewReady(false)
      return
    }
    setPairs(result.pairs)
    setSummary(result.summary)
    setPreviewReady(true)
    setStatus(
      result.pairs.length === 0
        ? '선택한 기간에 출퇴근 기록이 없습니다.'
        : `미리보기 준비됨: 직원 ${result.summary.length}명 · 출퇴근 ${result.pairs.length}건`,
    )
  }

  async function onDownloadExcel() {
    if (!previewReady) {
      setError('먼저 미리보기를 실행하세요.')
      return
    }
    setLoading(true)
    setError(null)
    try {
      const blob = await buildAttendanceXlsx({
        fromYmd,
        toYmd,
        pairs,
        summary,
      })
      const filename = `attendance_${fromYmd}_${toYmd}.xlsx`
      downloadBlob(filename, blob)
      setStatus(`${filename} 다운로드 완료 (HYUNDAI MOVEX 스타일 엑셀).`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '엑셀 파일 생성에 실패했습니다.')
    } finally {
      setLoading(false)
    }
  }

  const hasPreviewTables = summary.length > 0 || pairs.length > 0

  return (
    <AdminShell>
      <section className="panel">
        <div className="export-toolbar">
          <div className="export-toolbar-copy">
            <h2>이력관리</h2>
            <p className="muted export-toolbar-hint">
              출퇴근 페어 미리보기 · 엑셀(.xlsx) 다운로드 (America/Chicago).
            </p>
          </div>
          <div className="export-toolbar-actions btn-row">
            <button
              type="button"
              className="btn-primary"
              disabled={loading || !previewReady}
              onClick={() => void onDownloadExcel()}
            >
              엑셀 다운로드
            </button>
          </div>
        </div>

        <form className="filter-grid" onSubmit={(e) => void onPreview(e)}>
          <div className="filter-month-presets">
            <span className="filter-month-presets-label">월 빠른 선택</span>
            <div className="btn-row" role="group" aria-label="월 빠른 선택">
              <button
                type="button"
                className={
                  activeMonthPreset === 'prev' ? 'btn-primary' : 'btn-secondary'
                }
                onClick={() => applyMonthPreset('prev')}
              >
                이전달
              </button>
              <button
                type="button"
                className={
                  activeMonthPreset === 'current' ? 'btn-primary' : 'btn-secondary'
                }
                onClick={() => applyMonthPreset('current')}
              >
                이번달
              </button>
              <button
                type="button"
                className={
                  activeMonthPreset === 'next' ? 'btn-primary' : 'btn-secondary'
                }
                onClick={() => applyMonthPreset('next')}
              >
                다음달
              </button>
            </div>
          </div>
          <label>
            시작 (CT)
            <input
              type="date"
              value={fromYmd}
              onChange={(e) => setFromYmd(e.target.value)}
              required
            />
          </label>
          <label>
            종료 (CT)
            <input
              type="date"
              value={toYmd}
              onChange={(e) => setToYmd(e.target.value)}
              required
            />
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
          <div className="filter-actions btn-row">
            <button type="submit" className="btn-secondary" disabled={loading}>
              {loading ? '작성 중…' : '미리보기'}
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

        {previewReady && (
          <div className="export-preview">
            <div className="export-preview-head">
              <h3>미리보기</h3>
              <p className="muted export-preview-meta">
                {fromYmd} → {toYmd} (CT)
                {hasPreviewTables
                  ? ` · 직원 ${summary.length}명 · 출퇴근 ${pairs.length}건`
                  : ' · 기록 없음'}
              </p>
            </div>

            {summary.length > 0 && (
              <div className="export-preview-block">
                <h4>시간 요약</h4>
                <div className="data-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">직원</th>
                        <th scope="col">조</th>
                        <th scope="col">완료 근무</th>
                        <th scope="col">총 시간</th>
                        <th scope="col">지각횟수</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.map((s) => (
                        <tr key={s.employeeId}>
                          <td>{s.employeeName}</td>
                          <td>{s.crewName ?? <span className="muted">—</span>}</td>
                          <td>{s.pairCount}</td>
                          <td>{s.totalHours}</td>
                          <td>{s.lateCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {pairs.length > 0 && (
              <div className="export-preview-block">
                <h4>출퇴근 상세</h4>
                <div className="data-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">직원</th>
                        <th scope="col">근무일</th>
                        <th scope="col">출근 (CT)</th>
                        <th scope="col">퇴근 (CT)</th>
                        <th scope="col">시간</th>
                        <th scope="col">지각</th>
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
                          <td>
                            {p.hours == null ? <span className="muted">—</span> : p.hours}
                          </td>
                          <td>{p.late ? '예' : '아니오'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </AdminShell>
  )
}
