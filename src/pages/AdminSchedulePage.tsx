import { useEffect, useMemo, useState } from 'react'
import { AdminShell } from '../components/AdminShell'
import { useAuth } from '../contexts/AuthContext'
import { canWriteAdmin } from '../lib/roles'
import {
  applyRotationToGrid,
  generateRotationAssignments,
  rotationPatternSummaryKo,
  type StartingPair,
} from '../lib/rotation'
import {
  listActiveCrews,
  listShiftAssignmentsInRange,
  saveShiftAssignments,
  slotLabel,
  type SlotDraft,
} from '../lib/schedule'
import {
  addDaysYmd,
  addMonthsYmd,
  chicagoTodayYmd,
  endOfMonthYmd,
  formatWeekRange,
  formatYearMonthKo,
  formatYmdKoShort,
  formatYmdShort,
  startOfMonthYmd,
  startOfWeekMonday,
  weekDatesFromMonday,
  datesInInclusiveRange,
} from '../lib/time'
import { APP_TIMEZONE, SHIFT_HOURS, type Crew, type ShiftSlot } from '../types/database'

type GridState = Record<string, SlotDraft>
type ViewMode = 'week' | 'month'

function cellKey(crewId: string, workDate: string): string {
  return `${crewId}|${workDate}`
}

const SLOT_OPTIONS: { value: '' | ShiftSlot; label: string }[] = [
  { value: '', label: '—' },
  { value: 'day', label: '주간' },
  { value: 'night', label: '야간' },
  { value: 'off', label: '휴무' },
]

export function AdminSchedulePage() {
  const { profile } = useAuth()
  const canWrite = canWriteAdmin(profile?.role)
  const [crews, setCrews] = useState<Crew[]>([])
  const [crewsReady, setCrewsReady] = useState(false)
  const [viewMode, setViewMode] = useState<ViewMode>('week')
  const [weekStart, setWeekStart] = useState(() => startOfWeekMonday(chicagoTodayYmd()))
  const [monthStart, setMonthStart] = useState(() => startOfMonthYmd(chicagoTodayYmd()))
  const [grid, setGrid] = useState<GridState>({})
  const [baseline, setBaseline] = useState<GridState>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [anchorYmd, setAnchorYmd] = useState(() => chicagoTodayYmd())
  const [startingPair, setStartingPair] = useState<StartingPair>('AB')

  const rangeStart = viewMode === 'week' ? weekStart : monthStart
  const rangeEnd =
    viewMode === 'week' ? addDaysYmd(weekStart, 6) : endOfMonthYmd(monthStart)
  const dates = useMemo(
    () => datesInInclusiveRange(rangeStart, rangeEnd),
    [rangeStart, rangeEnd],
  )
  const today = chicagoTodayYmd()

  const dirty = useMemo(() => {
    const keys = new Set([...Object.keys(grid), ...Object.keys(baseline)])
    for (const key of keys) {
      if ((grid[key] ?? null) !== (baseline[key] ?? null)) return true
    }
    return false
  }, [grid, baseline])

  useEffect(() => {
    let cancelled = false
    void listActiveCrews().then(({ data, error: crewError }) => {
      if (cancelled) return
      if (crewError) {
        setError(crewError)
        setCrews([])
        setCrewsReady(true)
        setLoading(false)
        return
      }
      setCrews(data)
      setCrewsReady(true)
      if (data.length === 0) setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!crewsReady || crews.length === 0) return
    let cancelled = false
    void listShiftAssignmentsInRange(rangeStart, rangeEnd).then(({ data, error: loadError }) => {
      if (cancelled) return
      if (loadError) {
        setError(loadError)
        setGrid({})
        setBaseline({})
        setLoading(false)
        return
      }
      const next: GridState = {}
      for (const crew of crews) {
        for (const d of datesInInclusiveRange(rangeStart, rangeEnd)) {
          next[cellKey(crew.id, d)] = null
        }
      }
      for (const row of data) {
        next[cellKey(row.crew_id, row.work_date)] = row.slot
      }
      setGrid(next)
      setBaseline({ ...next })
      setError(null)
      setStatus(null)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [crews, crewsReady, rangeStart, rangeEnd])

  function confirmDiscardIfDirty(): boolean {
    if (!dirty) return true
    return window.confirm('저장하지 않은 변경이 있습니다. 버리고 이동할까요?')
  }

  function changeViewMode(next: ViewMode) {
    if (next === viewMode) return
    if (!confirmDiscardIfDirty()) return
    setLoading(true)
    setError(null)
    setStatus(null)
    if (next === 'week') {
      setWeekStart(startOfWeekMonday(monthStart))
    } else {
      setMonthStart(startOfMonthYmd(weekStart))
    }
    setViewMode(next)
  }

  function changeWeek(nextMonday: string) {
    if (nextMonday === weekStart) return
    if (!confirmDiscardIfDirty()) return
    setLoading(true)
    setError(null)
    setStatus(null)
    setWeekStart(nextMonday)
  }

  function changeMonth(nextMonthStart: string) {
    if (nextMonthStart === monthStart) return
    if (!confirmDiscardIfDirty()) return
    setLoading(true)
    setError(null)
    setStatus(null)
    setMonthStart(nextMonthStart)
  }

  function setCell(crewId: string, workDate: string, slot: SlotDraft) {
    setGrid((prev) => ({ ...prev, [cellKey(crewId, workDate)]: slot }))
    setStatus(null)
  }

  function onApplyRotation() {
    if (!canWrite || crews.length === 0) return
    const { rows, error: genError } = generateRotationAssignments({
      crews,
      fromYmd: rangeStart,
      toYmd: rangeEnd,
      anchorYmd,
      startingPair,
    })
    if (genError) {
      setError(genError)
      setStatus(null)
      return
    }
    setGrid((prev) => applyRotationToGrid(prev, rows, cellKey))
    setError(null)
    setStatus(
      viewMode === 'week'
        ? `3일 교대 패턴을 이 주간에 채웠습니다 (${formatWeekRange(weekStart)}). 저장해야 게시됩니다.`
        : `3일 교대 패턴을 이 달에 채웠습니다 (${formatYearMonthKo(
            Number(monthStart.slice(0, 4)),
            Number(monthStart.slice(5, 7)),
          )}). 저장해야 게시됩니다.`,
    )
  }

  async function onCopyPrevWeek() {
    if (!canWrite || crews.length === 0 || viewMode !== 'week') return
    const prevMonday = addDaysYmd(weekStart, -7)
    const prevSunday = addDaysYmd(prevMonday, 6)
    setError(null)
    setStatus(null)
    const { data, error: copyError } = await listShiftAssignmentsInRange(prevMonday, prevSunday)
    if (copyError) {
      setError(copyError)
      return
    }

    setGrid((prev) => {
      const next = { ...prev }
      for (const crew of crews) {
        for (let i = 0; i < 7; i++) {
          next[cellKey(crew.id, dates[i])] = null
        }
      }
      for (const row of data) {
        const dayIndex = weekDatesFromMonday(prevMonday).indexOf(row.work_date)
        if (dayIndex < 0) continue
        next[cellKey(row.crew_id, dates[dayIndex])] = row.slot
      }
      return next
    })
    setStatus(`이전 주(${formatWeekRange(prevMonday)})에서 복사했습니다. 저장해야 게시됩니다.`)
  }

  async function onSave() {
    if (!canWrite || crews.length === 0) return
    setSaving(true)
    setError(null)
    setStatus(null)

    const rows: { crew_id: string; work_date: string; slot: SlotDraft }[] = []
    for (const crew of crews) {
      for (const d of dates) {
        const key = cellKey(crew.id, d)
        rows.push({ crew_id: crew.id, work_date: d, slot: grid[key] ?? null })
      }
    }

    const { error: saveError } = await saveShiftAssignments(rows)
    setSaving(false)
    if (saveError) {
      setError(saveError)
      return
    }
    setBaseline({ ...grid })
    setStatus(
      viewMode === 'week'
        ? '주간 스케줄을 저장·게시했습니다.'
        : '월간 스케줄을 저장·게시했습니다.',
    )
  }

  const monthY = Number(monthStart.slice(0, 4))
  const monthM = Number(monthStart.slice(5, 7))

  return (
    <AdminShell>
      <section className="panel">
        <h2>조별 스케줄 편집</h2>
        <p className="muted">
          각 조 × 날짜를 주간 ({SHIFT_HOURS.day.start}–{SHIFT_HOURS.day.end}), 야간 (
          {SHIFT_HOURS.night.start}–{SHIFT_HOURS.night.end} +1일), 또는 휴무로 지정합니다. 달력:{' '}
          <strong>{APP_TIMEZONE}</strong>. 3일 교대 패턴을 주간·월간에 채운 뒤 셀을 수동으로 조정할 수
          있습니다. 저장 시 게시됩니다.
          {!canWrite && (
            <>
              {' '}
              <strong>조회 전용</strong> (Master만 저장 가능).
            </>
          )}
        </p>

        <div className="schedule-view-toggle" role="tablist" aria-label="보기 전환">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'week'}
            className={viewMode === 'week' ? 'btn-primary' : 'btn-secondary'}
            disabled={loading || saving}
            onClick={() => changeViewMode('week')}
          >
            주간
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'month'}
            className={viewMode === 'month' ? 'btn-primary' : 'btn-secondary'}
            disabled={loading || saving}
            onClick={() => changeViewMode('month')}
          >
            월간
          </button>
        </div>

        <div className="schedule-toolbar">
          <div className="btn-row">
            {viewMode === 'week' ? (
              <>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={loading || saving}
                  onClick={() => changeWeek(addDaysYmd(weekStart, -7))}
                >
                  ← 이전 주
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={loading || saving}
                  onClick={() => changeWeek(startOfWeekMonday(chicagoTodayYmd()))}
                >
                  이번 주
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={loading || saving}
                  onClick={() => changeWeek(addDaysYmd(weekStart, 7))}
                >
                  다음 주 →
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={loading || saving}
                  onClick={() => changeMonth(addMonthsYmd(monthStart, -1))}
                >
                  ← 이전 달
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={loading || saving}
                  onClick={() => changeMonth(startOfMonthYmd(chicagoTodayYmd()))}
                >
                  이번 달
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={loading || saving}
                  onClick={() => changeMonth(addMonthsYmd(monthStart, 1))}
                >
                  다음 달 →
                </button>
              </>
            )}
          </div>
          <p className="schedule-week-label">
            <strong>
              {viewMode === 'week'
                ? formatWeekRange(weekStart)
                : `${formatYearMonthKo(monthY, monthM)} (CT)`}
            </strong>
            {dirty ? <span className="pill pill-warn">미저장</span> : null}
          </p>
          {canWrite && (
            <div className="btn-row">
              {viewMode === 'week' && (
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={loading || saving || crews.length === 0}
                  onClick={() => void onCopyPrevWeek()}
                >
                  이전 주 복사
                </button>
              )}
              <button
                type="button"
                className="btn-primary"
                disabled={loading || saving || !dirty || crews.length === 0}
                onClick={() => void onSave()}
              >
                {saving ? '저장 중…' : '저장 · 게시'}
              </button>
            </div>
          )}
        </div>

        {canWrite && (
          <div className="rotation-panel">
            <h3>3일 교대 패턴 적용</h3>
            <p className="muted rotation-rule">
              {rotationPatternSummaryKo(startingPair)}. 기준일부터 6일 주기로 반복됩니다. 적용 후
              셀을 개별 수정할 수 있습니다.
            </p>
            <div className="rotation-controls">
              <label className="field">
                <span>기준일 (1일차)</span>
                <input
                  type="date"
                  value={anchorYmd}
                  onChange={(e) => setAnchorYmd(e.target.value)}
                  disabled={loading || saving}
                />
              </label>
              <label className="field">
                <span>시작 조쌍</span>
                <select
                  value={startingPair}
                  onChange={(e) => setStartingPair(e.target.value as StartingPair)}
                  disabled={loading || saving}
                >
                  <option value="AB">A·B 먼저 (A 주간 / B 야간)</option>
                  <option value="CD">C·D 먼저 (C 주간 / D 야간)</option>
                </select>
              </label>
              <button
                type="button"
                className="btn-secondary"
                disabled={loading || saving || crews.length === 0 || !anchorYmd}
                onClick={onApplyRotation}
              >
                {viewMode === 'week' ? '이 주간에 채우기' : '이 달에 채우기'}
              </button>
            </div>
          </div>
        )}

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
        {!loading && crews.length === 0 && (
          <p className="banner banner-warn">
            활성 조가 없습니다. SQL Editor에서 <code>supabase/seed.sql</code> (Crew A–D)를
            실행하세요.
          </p>
        )}

        {!loading && crews.length > 0 && (
          <div className={`schedule-scroll${viewMode === 'month' ? ' schedule-scroll-month' : ''}`}>
            <table
              className={`schedule-grid${viewMode === 'month' ? ' schedule-grid-month' : ''}`}
            >
              <thead>
                <tr>
                  <th scope="col">조</th>
                  {dates.map((d) => (
                    <th key={d} scope="col" className={d === today ? 'is-today' : undefined}>
                      <span className="schedule-day-name">
                        {viewMode === 'month' ? formatYmdKoShort(d) : formatYmdShort(d)}
                      </span>
                      {viewMode === 'week' && (
                        <span className="muted schedule-day-ymd">{d}</span>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {crews.map((crew) => (
                  <tr key={crew.id}>
                    <th scope="row">{crew.name}</th>
                    {dates.map((d) => {
                      const key = cellKey(crew.id, d)
                      const value = grid[key] ?? null
                      return (
                        <td key={key} className={d === today ? 'is-today' : undefined}>
                          <select
                            aria-label={`${crew.name} ${d}`}
                            className={`slot-select slot-${value ?? 'empty'}`}
                            value={value ?? ''}
                            onChange={(e) => {
                              const v = e.target.value as '' | ShiftSlot
                              setCell(crew.id, d, v === '' ? null : v)
                            }}
                            disabled={saving || !canWrite}
                          >
                            {SLOT_OPTIONS.map((opt) => (
                              <option key={opt.value || 'empty'} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          {viewMode === 'week' && (
                            <span className="slot-hint muted">{slotLabel(value)}</span>
                          )}
                        </td>
                      )
                    })}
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
