import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { AdminShell } from '../components/AdminShell'
import { buildAttendanceXlsx, downloadBlob } from '../lib/exportWorkbook'
import { buildExportFromFilters } from '../lib/attendance'
import { listActiveSites } from '../lib/clock'
import {
  addUnscheduledPunch,
  crewJoLabel,
  defaultCorrectionLocal,
  issueLabel,
  loadRecordsMonth,
  monthCellLabel,
  recordsActionBanner,
  rowHasIssue,
  rowNeedsPunchCorrection,
  saveMissingPunch,
  type MonthCellKind,
  type RecordsMonth,
  type RecordsRow,
} from '../lib/records'
import { attendanceMethodLabel } from '../lib/faceMatch'
import {
  addMonthsYmd,
  chicagoDatetimeLocalToIso,
  chicagoTodayYmd,
  formatChicagoDateTime,
  formatYearMonthKo,
  formatYmdKoShort,
  parseYmd,
  startOfMonthYmd,
} from '../lib/time'
import type { Site } from '../types/database'

type RecordsView = 'action' | 'all' | 'month' | 'history'

const BASIS_OPTIONS = ['본인 확인', '업체 담당자 확인', '기타'] as const

function cellClass(cell: MonthCellKind): string {
  return `rec-cell rec-cell-${cell}`
}

function monthSubtitle(data: RecordsMonth): string {
  const { m, d } = parseYmd(data.asOfYmd)
  return `${formatYearMonthKo(data.year, data.month)} · ${m}/${d} 기준`
}

export function AdminRecordsPage() {
  const [monthStart, setMonthStart] = useState(() => startOfMonthYmd(chicagoTodayYmd()))
  const [data, setData] = useState<RecordsMonth | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [view, setView] = useState<RecordsView>('action')
  const [crewId, setCrewId] = useState('')
  const [sites, setSites] = useState<Site[]>([])
  const [siteId, setSiteId] = useState('')

  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [editLocal, setEditLocal] = useState('')
  const [editBasis, setEditBasis] = useState<(typeof BASIS_OPTIONS)[number]>('본인 확인')
  const [editReason, setEditReason] = useState('')
  const [saving, setSaving] = useState(false)

  const [adding, setAdding] = useState(false)
  const [addEmployeeId, setAddEmployeeId] = useState('')
  const [addInLocal, setAddInLocal] = useState('')
  const [addOutLocal, setAddOutLocal] = useState('')
  const [addReason, setAddReason] = useState('')

  async function reload(nextMonth = monthStart) {
    setLoading(true)
    setError(null)
    const result = await loadRecordsMonth(nextMonth)
    setLoading(false)
    if (result.error || !result.data) {
      setData(null)
      setError(result.error ?? '기록을 불러오지 못했습니다.')
      return
    }
    setData(result.data)
  }

  useEffect(() => {
    let cancelled = false
    void listActiveSites().then((res) => {
      if (cancelled) return
      if (res.error) {
        setError(res.error)
        return
      }
      setSites(res.data)
      setSiteId((prev) => prev || res.data[0]?.id || '')
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void loadRecordsMonth(monthStart).then((result) => {
      if (cancelled) return
      setLoading(false)
      if (result.error || !result.data) {
        setData(null)
        setError(result.error ?? '기록을 불러오지 못했습니다.')
        return
      }
      setError(null)
      setData(result.data)
    })
    return () => {
      cancelled = true
    }
  }, [monthStart])

  const visibleRows = useMemo(() => {
    if (!data) return []
    const source = view === 'action' ? data.actionRows : data.rows
    if (!crewId) return source
    return source.filter((row) => row.crewId === crewId)
  }, [data, view, crewId])

  const actionCount = data?.actionRows.length ?? 0
  const actionBanner = data ? recordsActionBanner(data.month, actionCount) : null

  function openEdit(row: RecordsRow) {
    if (!rowNeedsPunchCorrection(row)) return
    setEditingKey(row.key)
    setEditLocal(
      defaultCorrectionLocal(row, rowHasIssue(row, 'missing_in') ? 'in' : 'out'),
    )
    setEditBasis('본인 확인')
    setEditReason('')
    setStatus(null)
  }

  async function onSaveEdit(row: RecordsRow) {
    if (!siteId) {
      setError('현장이 없습니다.')
      return
    }
    if (!editReason.trim()) {
      setError('사유를 입력하세요.')
      return
    }
    setSaving(true)
    setError(null)
    let recordedAtIso: string
    try {
      recordedAtIso = chicagoDatetimeLocalToIso(editLocal)
    } catch {
      setSaving(false)
      setError('시각을 확인하세요.')
      return
    }
    const saveError = await saveMissingPunch({
      row,
      siteId,
      recordedAtIso,
      basis: editBasis,
      reason: editReason,
    })
    setSaving(false)
    if (saveError) {
      setError(saveError)
      return
    }
    setEditingKey(null)
    setStatus('수정을 저장했습니다.')
    await reload()
  }

  async function onAddUnscheduled(e: FormEvent) {
    e.preventDefault()
    if (!siteId || !addEmployeeId || !addInLocal) {
      setError('직원과 출근 시각을 입력하세요.')
      return
    }
    if (!addReason.trim()) {
      setError('사유를 입력하세요.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const clockInIso = chicagoDatetimeLocalToIso(addInLocal)
      const clockOutIso = addOutLocal ? chicagoDatetimeLocalToIso(addOutLocal) : null
      const saveError = await addUnscheduledPunch({
        employeeId: addEmployeeId,
        siteId,
        clockInIso,
        clockOutIso,
        reason: addReason,
      })
      setSaving(false)
      if (saveError) {
        setError(saveError)
        return
      }
      setAdding(false)
      setAddReason('')
      setStatus('계획 외 출근을 추가했습니다.')
      await reload()
    } catch {
      setSaving(false)
      setError('시각을 확인하세요.')
    }
  }

  async function onDownloadExcel() {
    if (!data) return
    setSaving(true)
    setError(null)
    const result = await buildExportFromFilters({
      fromYmd: data.monthStartYmd,
      toYmd: data.monthEndYmd,
    })
    if (result.error) {
      setSaving(false)
      setError(result.error)
      return
    }
    try {
      const blob = await buildAttendanceXlsx({
        fromYmd: data.monthStartYmd,
        toYmd: data.monthEndYmd,
        pairs: result.pairs,
        summary: result.summary,
      })
      const filename = `attendance_${data.monthStartYmd}_${data.monthEndYmd}.xlsx`
      downloadBlob(filename, blob)
      setStatus(`${filename} 다운로드 완료`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '엑셀 파일 생성에 실패했습니다.')
    } finally {
      setSaving(false)
    }
  }

  const heading = view === 'month' ? '월간 출결 한눈에 보기' : '기록 관리'
  return (
    <AdminShell>
      <div className="adm-page rec-page">
        <div className="adm-page-head">
          <div>
            <h1>{heading}</h1>
            <p className="muted">
              {data ? monthSubtitle(data) : 'America/Chicago'}
            </p>
          </div>
          <div className="adm-page-actions">
            <div className="settle-month-nav" role="group" aria-label="월 선택">
              <button
                type="button"
                className="btn-secondary"
                disabled={loading}
                onClick={() => setMonthStart((prev) => addMonthsYmd(prev, -1))}
              >
                이전달
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={loading}
                onClick={() => setMonthStart(startOfMonthYmd(chicagoTodayYmd()))}
              >
                이번달
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={loading}
                onClick={() => setMonthStart((prev) => addMonthsYmd(prev, 1))}
              >
                다음달
              </button>
            </div>
            <button
              type="button"
              className="btn-secondary"
              disabled={!data || saving}
              onClick={() => void onDownloadExcel()}
            >
              Excel 다운로드
            </button>
            {view !== 'month' && (
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  setAdding((v) => !v)
                  setStatus(null)
                }}
              >
                + 계획 외 출근 추가
              </button>
            )}
          </div>
        </div>

        {view !== 'month' && actionBanner && (
          <div className="rec-banner" role="status">
            {actionBanner}
          </div>
        )}

        {adding && data && (
          <form className="rec-add" onSubmit={(e) => void onAddUnscheduled(e)}>
            <label>
              직원
              <select
                value={addEmployeeId}
                onChange={(e) => setAddEmployeeId(e.target.value)}
                required
              >
                <option value="">직원 선택</option>
                {data.employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.fullName}
                  </option>
                ))}
              </select>
            </label>
            <label>
              출근 시각
              <input
                type="datetime-local"
                value={addInLocal}
                onChange={(e) => setAddInLocal(e.target.value)}
                required
              />
            </label>
            <label>
              퇴근 시각
              <input
                type="datetime-local"
                value={addOutLocal}
                onChange={(e) => setAddOutLocal(e.target.value)}
              />
            </label>
            <label>
              현장
              <select value={siteId} onChange={(e) => setSiteId(e.target.value)}>
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="rec-add-reason">
              사유 (필수)
              <input
                type="text"
                value={addReason}
                onChange={(e) => setAddReason(e.target.value)}
                required
              />
            </label>
            <div className="rec-add-actions">
              <button type="button" className="btn-secondary" onClick={() => setAdding(false)}>
                취소
              </button>
              <button type="submit" className="btn-primary" disabled={saving}>
                저장
              </button>
            </div>
          </form>
        )}

        <div className="rec-toolbar">
          <div className="rec-views" role="tablist" aria-label="기록관리 보기">
            <button
              type="button"
              className={view === 'action' ? 'rec-view rec-view-active' : 'rec-view'}
              onClick={() => setView('action')}
            >
              처리 필요 {actionCount}
            </button>
            <button
              type="button"
              className={view === 'all' ? 'rec-view rec-view-active' : 'rec-view'}
              onClick={() => setView('all')}
            >
              전체 기록
            </button>
            <button
              type="button"
              className={view === 'month' ? 'rec-view rec-view-active' : 'rec-view'}
              onClick={() => setView('month')}
            >
              월간 한눈에
            </button>
            <button
              type="button"
              className={view === 'history' ? 'rec-view rec-view-active' : 'rec-view'}
              onClick={() => setView('history')}
            >
              수정 이력
            </button>
          </div>
          {view !== 'month' && view !== 'history' && data && (
            <div className="rec-crews">
              <button
                type="button"
                className={crewId === '' ? 'rec-chip rec-chip-active' : 'rec-chip'}
                onClick={() => setCrewId('')}
              >
                전체
              </button>
              {data.crews.map((crew) => (
                <button
                  key={crew.id}
                  type="button"
                  className={crewId === crew.id ? 'rec-chip rec-chip-active' : 'rec-chip'}
                  onClick={() => setCrewId(crew.id)}
                >
                  {crewJoLabel(crew.name)}
                </button>
              ))}
            </div>
          )}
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
        {loading && <p className="muted">불러오는 중…</p>}

        {!loading && data && (view === 'action' || view === 'all') && (
          <div className="rec-table">
            <div className="rec-table-inner">
              <div className="rec-row rec-head">
                <span>날짜</span>
                <span>직원</span>
                <span>조</span>
                <span>예정</span>
                <span>출근</span>
                <span>퇴근</span>
                <span>문제</span>
                <span>처리</span>
              </div>
              {visibleRows.length === 0 && (
                <p className="rec-empty muted">
                  {view === 'action' ? '처리할 기록이 없습니다.' : '이 달에 기록이 없습니다.'}
                </p>
              )}
              {visibleRows.map((row) => (
                <div key={row.key}>
                  <div className={editingKey === row.key ? 'rec-row rec-row-edit' : 'rec-row'}>
                    <span>{formatYmdKoShort(row.workDate)}</span>
                    <span>{row.employeeName}</span>
                    <span>
                      {row.crewName}
                      {row.slot === 'day' || row.slot === 'night'
                        ? ` · ${row.slot === 'day' ? '주간' : '야간'}`
                        : ''}
                    </span>
                    <span>{row.plannedLabel}</span>
                    <span className={!row.clockInHm && rowHasIssue(row, 'missing_in') ? 'rec-missing' : ''}>
                      {row.clockInHm ?? (rowHasIssue(row, 'missing_in') ? '누락' : '—')}
                    </span>
                    <span className={!row.clockOutHm && rowHasIssue(row, 'missing_out') ? 'rec-missing' : ''}>
                      {row.clockOutHm ?? (rowHasIssue(row, 'missing_out') ? '누락' : '—')}
                    </span>
                    <span>
                      {row.issues.length > 0 ? (
                        <span className="rec-pills">
                          {row.issues.map((issue) => (
                            <span
                              key={issue}
                              className={
                                issue === 'unscheduled' ? 'rec-pill rec-pill-extra' : 'rec-pill'
                              }
                            >
                              {issueLabel(issue)}
                            </span>
                          ))}
                        </span>
                      ) : row.cell === 'absent' ? (
                        <span className="muted">결근</span>
                      ) : row.cell === 'early' ? (
                        <span className="muted">조퇴</span>
                      ) : row.cell === 'late' ? (
                        <span className="muted">지각</span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </span>
                    <span>
                      {rowNeedsPunchCorrection(row) ? (
                        <button
                          type="button"
                          className={editingKey === row.key ? 'btn-primary rec-mini' : 'btn-secondary rec-mini'}
                          onClick={() =>
                            editingKey === row.key ? setEditingKey(null) : openEdit(row)
                          }
                        >
                          {editingKey === row.key ? '수정 중' : '수정'}
                        </button>
                      ) : rowHasIssue(row, 'unscheduled') ? (
                        <span className="muted">배정 없음</span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </span>
                  </div>
                  {editingKey === row.key && (
                    <div className="rec-edit">
                      <label>
                        {rowHasIssue(row, 'missing_in') ? '출근 시각' : '퇴근 시각'}
                        <input
                          className="rec-input"
                          type="datetime-local"
                          value={editLocal}
                          onChange={(e) => setEditLocal(e.target.value)}
                        />
                      </label>
                      <label>
                        확인 근거
                        <select
                          className="rec-input"
                          value={editBasis}
                          onChange={(e) =>
                            setEditBasis(e.target.value as (typeof BASIS_OPTIONS)[number])
                          }
                        >
                          {BASIS_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        사유 (필수)
                        <input
                          className="rec-input"
                          type="text"
                          value={editReason}
                          onChange={(e) => setEditReason(e.target.value)}
                        />
                      </label>
                      <div className="rec-edit-actions">
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => setEditingKey(null)}
                        >
                          취소
                        </button>
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={saving}
                          onClick={() => void onSaveEdit(row)}
                        >
                          저장
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {!loading && data && view === 'month' && (
          <div className="rec-month">
            <div className="rec-month-inner" style={{ ['--rec-days' as string]: String(data.dates.length) }}>
              <div className="rec-grid rec-grid-head">
                <span>직원</span>
                {data.dates.map((ymd) => {
                  const { d } = parseYmd(ymd)
                  const label = formatYmdKoShort(ymd).split(' ')[1]
                  return (
                    <span key={ymd} className="rec-day">
                      {d}
                      <small>{label}</small>
                    </span>
                  )
                })}
                <span className="rec-sum">출근 / 예정</span>
              </div>
              {data.groups.map((group) => (
                <div key={group.crewId}>
                  <div className="rec-group">
                    {group.crewName} · {group.slotLabel}
                  </div>
                  {group.people.map((person) => (
                    <div key={person.employeeId} className="rec-grid">
                      <span className="rec-name">
                        {person.employeeName}
                        {person.support ? ' (계획 외)' : ''}
                      </span>
                      {person.cells.map((cell) => (
                        <span
                          key={cell.workDate}
                          className={cellClass(cell.cell)}
                          title={`${person.employeeName} ${cell.workDate} ${monthCellLabel(cell.cell) || '—'}`}
                        >
                          {cell.label}
                        </span>
                      ))}
                      <span className="rec-sum">
                        {person.support && person.plannedDays === 0
                          ? `계획 외 ${person.cells.filter((c) => c.cell === 'extra').length}일`
                          : `${person.presentDays} / ${person.plannedDays}일`}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
              <div className="rec-group">조별 일일 인원</div>
              <div className="rec-grid">
                <span className="rec-name rec-name-strong">주간 인원</span>
                {data.headcount.map((day) => (
                  <span
                    key={`d-${day.workDate}`}
                    className={
                      day.dayCount == null
                        ? 'rec-cell rec-cell-planned'
                        : day.dayShort
                          ? 'rec-cell rec-cell-late'
                          : 'rec-cell rec-cell-count'
                    }
                  >
                    {day.dayCount == null ? '-' : day.dayCount}
                  </span>
                ))}
                <span className="rec-sum">정원 4명</span>
              </div>
              <div className="rec-grid">
                <span className="rec-name rec-name-strong">야간 인원</span>
                {data.headcount.map((day) => (
                  <span
                    key={`n-${day.workDate}`}
                    className={
                      day.nightCount == null
                        ? 'rec-cell rec-cell-planned'
                        : day.nightShort
                          ? 'rec-cell rec-cell-late'
                          : 'rec-cell rec-cell-count'
                    }
                  >
                    {day.nightCount == null ? '-' : day.nightCount}
                  </span>
                ))}
                <span className="rec-sum">정원 4명</span>
              </div>
            </div>
            <div className="rec-legend">
              <span><i className="rec-cell rec-cell-present">출</i>정상</span>
              <span><i className="rec-cell rec-cell-late">지</i>지각</span>
              <span><i className="rec-cell rec-cell-absent">결</i>결근</span>
              <span><i className="rec-cell rec-cell-missing">누</i>QR 누락</span>
              <span><i className="rec-cell rec-cell-early">조</i>조퇴</span>
              <span><i className="rec-cell rec-cell-extra">추</i>계획 외 출근</span>
              <span><i className="rec-cell rec-cell-planned">예</i>예정</span>
            </div>
            <p className="muted rec-foot">
              주간·야간 인원이 4명 미만인 날은 노란색으로 표시됩니다.
            </p>
          </div>
        )}

        {!loading && data && view === 'history' && (
          <div className="rec-table">
            <div className="rec-history">
              <div className="rec-history-row rec-head">
                <span>시각 (CT)</span>
                <span>직원</span>
                <span>구분</span>
                <span>방법</span>
                <span>메모</span>
              </div>
              {data.history.length === 0 && (
                <p className="rec-empty muted">이 달에 수동 수정 기록이 없습니다.</p>
              )}
              {data.history.map((row) => (
                <div key={row.id} className="rec-history-row">
                  <span>{formatChicagoDateTime(row.recordedAt)}</span>
                  <span>{row.employeeName}</span>
                  <span>{row.eventType === 'in' ? '출근' : '퇴근'}</span>
                  <span>{attendanceMethodLabel(row.method)}</span>
                  <span>{row.note ?? '—'}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {view !== 'month' && (
          <p className="muted rec-foot">
            수동으로 고친 기록은 메모와 함께 수정 이력에 남습니다.
          </p>
        )}
      </div>
    </AdminShell>
  )
}
