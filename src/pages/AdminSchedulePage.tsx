import { useEffect, useMemo, useState } from 'react'
import { AdminShell } from '../components/AdminShell'
import { useAuth } from '../contexts/AuthContext'
import { canEditScheduleAndCrews } from '../lib/roles'
import {
  applyRotationToGrid,
  generateRotationAssignments,
  rotationPatternSummaryKo,
  type StartingPair,
} from '../lib/rotation'
import {
  applyFactoryClosedToGrid,
  clearAssignmentsInView,
  FACTORY_CLOSED_SLOT,
  isFactoryClosedSlot,
  listActiveCrews,
  listShiftAssignmentsInRange,
  pushAssignmentsInView,
  saveShiftAssignments,
  slotLabel,
  type SlotDraft,
} from '../lib/schedule'
import {
  addDaysYmd,
  addMonthsYmd,
  calendarWeeksMonday,
  chicagoTodayYmd,
  endOfMonthYmd,
  formatWeekRange,
  formatYearMonthKo,
  formatYmdKoShort,
  formatYmdShort,
  startOfMonthYmd,
  startOfWeekMonday,
  weekDatesFromMonday,
  weekdayShortKoFromMonday,
  datesInInclusiveRange,
} from '../lib/time'
import { type Crew, type ShiftSlot } from '../types/database'

type GridState = Record<string, SlotDraft>
type ViewMode = 'week' | 'month'
type MonthLayout = 'columns' | 'calendar'

function cellKey(crewId: string, workDate: string): string {
  return `${crewId}|${workDate}`
}

const SLOT_OPTIONS: { value: '' | ShiftSlot; label: string }[] = [
  { value: '', label: '—' },
  { value: 'day', label: '주간' },
  { value: 'night', label: '야간' },
  { value: 'off', label: '휴일' },
  { value: 'closed', label: '공장휴무' },
]

export function AdminSchedulePage() {
  const { profile } = useAuth()
  const canWrite = canEditScheduleAndCrews(profile?.role)
  const [crews, setCrews] = useState<Crew[]>([])
  const [crewsReady, setCrewsReady] = useState(false)
  const [viewMode, setViewMode] = useState<ViewMode>('week')
  const [monthLayout, setMonthLayout] = useState<MonthLayout>('columns')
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
  const [pushFromYmd, setPushFromYmd] = useState(() => chicagoTodayYmd())
  const [pushDays, setPushDays] = useState(1)

  const rangeStart = viewMode === 'week' ? weekStart : monthStart
  const rangeEnd =
    viewMode === 'week' ? addDaysYmd(weekStart, 6) : endOfMonthYmd(monthStart)
  const dates = useMemo(
    () => datesInInclusiveRange(rangeStart, rangeEnd),
    [rangeStart, rangeEnd],
  )
  const calendarWeeks = useMemo(
    () => (viewMode === 'month' ? calendarWeeksMonday(monthStart) : []),
    [viewMode, monthStart],
  )
  const weekdayHeaders = useMemo(() => weekdayShortKoFromMonday(), [])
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
      const normalized = applyFactoryClosedToGrid({
        grid: next,
        crewIds: crews.map((c) => c.id),
        dates: datesInInclusiveRange(rangeStart, rangeEnd),
        cellKey,
      })
      setGrid(normalized)
      setBaseline({ ...normalized })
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
    setGrid((prev) => {
      const next = { ...prev }
      const dateWasClosed = crews.some((crew) =>
        isFactoryClosedSlot(prev[cellKey(crew.id, workDate)]),
      )
      if (slot === FACTORY_CLOSED_SLOT) {
        for (const crew of crews) {
          next[cellKey(crew.id, workDate)] = FACTORY_CLOSED_SLOT
        }
      } else if (dateWasClosed) {
        for (const crew of crews) {
          next[cellKey(crew.id, workDate)] =
            crew.id === crewId ? slot : null
        }
      } else {
        next[cellKey(crewId, workDate)] = slot
      }
      return next
    })
    setStatus(null)
  }

  /** Clicking a date header / day cell sets the push-delay base date. */
  function selectPushFromDate(ymd: string) {
    if (ymd < rangeStart || ymd > rangeEnd) return
    setPushFromYmd(ymd)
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

  function onClearRange() {
    if (!canWrite || crews.length === 0) return
    const rangeLabel =
      viewMode === 'week'
        ? `이 주간(${formatWeekRange(weekStart)})`
        : `이 달(${formatYearMonthKo(
            Number(monthStart.slice(0, 4)),
            Number(monthStart.slice(5, 7)),
          )})`
    if (
      !window.confirm(
        `${rangeLabel}에 채워진 조별 배정을 모두 지울까요?\n저장해야 반영됩니다.`,
      )
    ) {
      return
    }
    setGrid((prev) =>
      clearAssignmentsInView({
        grid: prev,
        crewIds: crews.map((c) => c.id),
        dates,
        cellKey,
      }),
    )
    setError(null)
    setStatus(`${rangeLabel} 배정을 비웠습니다. 저장해야 게시됩니다.`)
  }

  function onPushDelay() {
    if (!canWrite || crews.length === 0) return
    const days = Math.floor(Number(pushDays))
    if (!pushFromYmd || !Number.isFinite(days) || days < 1) {
      setError('밀기 시작일과 1일 이상의 일수를 입력하세요.')
      setStatus(null)
      return
    }
    if (pushFromYmd > rangeEnd) {
      setError('시작일이 현재 보기 범위보다 뒤입니다.')
      setStatus(null)
      return
    }
    const clampedFrom = pushFromYmd < rangeStart ? rangeStart : pushFromYmd
    const rangeLabel =
      viewMode === 'week' ? formatWeekRange(weekStart) : formatYearMonthKo(
        Number(monthStart.slice(0, 4)),
        Number(monthStart.slice(5, 7)),
      )
    if (
      !window.confirm(
        `${clampedFrom}부터 ${days}일 뒤로 밀까요?\n현재 보기(${rangeLabel}) 안에서만 적용됩니다.\n범위 밖으로 나가는 배정은 삭제됩니다.\n저장해야 게시됩니다.`,
      )
    ) {
      return
    }

    const { grid: next, truncated } = pushAssignmentsInView({
      grid,
      crewIds: crews.map((c) => c.id),
      dates,
      fromYmd: clampedFrom,
      pushDays: days,
      cellKey,
    })
    setGrid(next)
    setError(null)
    setStatus(
      truncated > 0
        ? `${clampedFrom}부터 ${days}일 밀었습니다 (보기 밖 ${truncated}칸 삭제). 저장해야 게시됩니다.`
        : `${clampedFrom}부터 ${days}일 밀었습니다. 저장해야 게시됩니다.`,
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
      return applyFactoryClosedToGrid({
        grid: next,
        crewIds: crews.map((c) => c.id),
        dates,
        cellKey,
      })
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
    const published = applyFactoryClosedToGrid({
      grid,
      crewIds: crews.map((c) => c.id),
      dates,
      cellKey,
    })
    setGrid(published)
    setBaseline({ ...published })
    setStatus(
      viewMode === 'week'
        ? '주간 스케줄을 저장·게시했습니다.'
        : '월간 스케줄을 저장·게시했습니다.',
    )
  }

  function renderSlotSelect(crew: Crew, d: string, compact = false) {
    const key = cellKey(crew.id, d)
    const value = grid[key] ?? null
    return (
      <select
        aria-label={`${crew.name} ${d}`}
        className={`slot-select slot-${value ?? 'empty'}${compact ? ' slot-select-compact' : ''}`}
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
    )
  }

  const monthY = Number(monthStart.slice(0, 4))
  const monthM = Number(monthStart.slice(5, 7))
  const busy = loading || saving

  return (
    <AdminShell>
      <section className="panel">
        <h2>조별 스케줄 편집</h2>
        <p className="muted">
          근무 스케줄을 편집할 수 있습니다. 저장 시 게시됩니다.
        </p>

        <div className="schedule-view-toggle" role="tablist" aria-label="보기 전환">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'week'}
            className={viewMode === 'week' ? 'btn-primary' : 'btn-secondary'}
            disabled={busy}
            onClick={() => changeViewMode('week')}
          >
            주간
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'month'}
            className={viewMode === 'month' ? 'btn-primary' : 'btn-secondary'}
            disabled={busy}
            onClick={() => changeViewMode('month')}
          >
            월간
          </button>
        </div>

        {viewMode === 'month' && (
          <div className="schedule-view-toggle" role="tablist" aria-label="월간 레이아웃">
            <button
              type="button"
              role="tab"
              aria-selected={monthLayout === 'columns'}
              className={monthLayout === 'columns' ? 'btn-primary' : 'btn-secondary'}
              disabled={busy}
              onClick={() => setMonthLayout('columns')}
            >
              조×날짜 표
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={monthLayout === 'calendar'}
              className={monthLayout === 'calendar' ? 'btn-primary' : 'btn-secondary'}
              disabled={busy}
              onClick={() => setMonthLayout('calendar')}
            >
              달력(7일)
            </button>
          </div>
        )}

        <div className="schedule-toolbar">
          <div className="btn-row">
            {viewMode === 'week' ? (
              <>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busy}
                  onClick={() => changeWeek(addDaysYmd(weekStart, -7))}
                >
                  ← 이전 주
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busy}
                  onClick={() => changeWeek(startOfWeekMonday(chicagoTodayYmd()))}
                >
                  이번 주
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busy}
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
                  disabled={busy}
                  onClick={() => changeMonth(addMonthsYmd(monthStart, -1))}
                >
                  ← 이전 달
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busy}
                  onClick={() => changeMonth(startOfMonthYmd(chicagoTodayYmd()))}
                >
                  이번 달
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busy}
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
                  disabled={busy || crews.length === 0}
                  onClick={() => void onCopyPrevWeek()}
                >
                  이전 주 복사
                </button>
              )}
              <button
                type="button"
                className="btn-secondary"
                disabled={busy || crews.length === 0}
                onClick={onClearRange}
              >
                {viewMode === 'week' ? '이 주간 비우기' : '이 달 비우기'}
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={busy || !dirty || crews.length === 0}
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
            <p className="muted rotation-hint">
              이전 달과 이어지지 않음. 기준일·시작 조쌍으로 이 범위만 채움.
            </p>
            <div className="rotation-controls">
              <label className="field">
                <span>기준일 (1일차)</span>
                <input
                  type="date"
                  value={anchorYmd}
                  onChange={(e) => setAnchorYmd(e.target.value)}
                  disabled={busy}
                />
              </label>
              <label className="field">
                <span>시작 조쌍</span>
                <select
                  value={startingPair}
                  onChange={(e) => setStartingPair(e.target.value as StartingPair)}
                  disabled={busy}
                >
                  <option value="AB">A·B 먼저 (A 주간 / B 야간)</option>
                  <option value="CD">C·D 먼저 (C 주간 / D 야간)</option>
                </select>
              </label>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy || crews.length === 0 || !anchorYmd}
                onClick={onApplyRotation}
              >
                {viewMode === 'week' ? '이 주간에 채우기' : '이 달에 채우기'}
              </button>
            </div>
          </div>
        )}

        {canWrite && (
          <div className="rotation-panel push-panel">
            <h3>선택한 날짜부터 뒤로 밀기</h3>
            <p className="muted rotation-rule">
              시작일부터 현재 보기 범위의 배정을 N일 뒤로 옮기고, 앞쪽 N일은 비웁니다. 초안만
              바뀌며 저장해야 게시됩니다.
            </p>
            <div className="rotation-controls">
              <label className="field">
                <span>시작일</span>
                <input
                  type="date"
                  value={pushFromYmd}
                  min={rangeStart}
                  max={rangeEnd}
                  onChange={(e) => setPushFromYmd(e.target.value)}
                  disabled={busy}
                />
              </label>
              <label className="field">
                <span>밀 일수</span>
                <input
                  type="number"
                  min={1}
                  max={31}
                  step={1}
                  value={pushDays}
                  onChange={(e) => setPushDays(Number(e.target.value))}
                  disabled={busy}
                />
              </label>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy || crews.length === 0 || !pushFromYmd}
                onClick={onPushDelay}
              >
                뒤로 밀기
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

        {!loading && crews.length > 0 && viewMode === 'month' && monthLayout === 'calendar' && (
          <div className="schedule-scroll schedule-scroll-calendar">
            <table className="schedule-calendar">
              <thead>
                <tr>
                  {weekdayHeaders.map((label) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {calendarWeeks.map((week) => (
                  <tr key={week[0]}>
                    {week.map((d) => {
                      const inMonth = d >= rangeStart && d <= rangeEnd
                      return (
                        <td
                          key={d}
                          className={[
                            d === today ? 'is-today' : '',
                            inMonth ? '' : 'is-outside-month',
                            inMonth && d === pushFromYmd ? 'is-push-base' : '',
                          ]
                            .filter(Boolean)
                            .join(' ') || undefined}
                          onClick={
                            inMonth
                              ? () => {
                                  selectPushFromDate(d)
                                }
                              : undefined
                          }
                        >
                          <button
                            type="button"
                            className="cal-day-num"
                            disabled={!inMonth}
                            aria-label={`${d} 밀기 시작일로 선택`}
                            onClick={(e) => {
                              e.stopPropagation()
                              if (inMonth) selectPushFromDate(d)
                            }}
                          >
                            {Number(d.slice(8, 10))}
                          </button>
                          {inMonth ? (
                            <div className="cal-crew-stack">
                              {crews.map((crew) => (
                                <label
                                  key={crew.id}
                                  className="cal-crew-row"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <span className="cal-crew-name">{crew.name}</span>
                                  {renderSlotSelect(crew, d, true)}
                                </label>
                              ))}
                            </div>
                          ) : (
                            <span className="muted cal-outside-hint">다른 달</span>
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

        {!loading &&
          crews.length > 0 &&
          !(viewMode === 'month' && monthLayout === 'calendar') && (
            <div className={`schedule-scroll${viewMode === 'month' ? ' schedule-scroll-month' : ''}`}>
              <table
                className={`schedule-grid${viewMode === 'month' ? ' schedule-grid-month' : ''}`}
              >
                <thead>
                  <tr>
                    <th scope="col">조</th>
                    {dates.map((d) => (
                      <th
                        key={d}
                        scope="col"
                        className={[
                          d === today ? 'is-today' : '',
                          d === pushFromYmd ? 'is-push-base' : '',
                          'schedule-date-header',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        <button
                          type="button"
                          className="schedule-date-btn"
                          aria-label={`${d} 밀기 시작일로 선택`}
                          onClick={() => selectPushFromDate(d)}
                        >
                          <span className="schedule-day-name">
                            {viewMode === 'month' ? formatYmdKoShort(d) : formatYmdShort(d)}
                          </span>
                          {viewMode === 'week' && (
                            <span className="muted schedule-day-ymd">{d}</span>
                          )}
                        </button>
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
                          <td
                            key={key}
                            className={[
                              d === today ? 'is-today' : '',
                              d === pushFromYmd ? 'is-push-base' : '',
                            ]
                              .filter(Boolean)
                              .join(' ') || undefined}
                          >
                            {renderSlotSelect(crew, d)}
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
