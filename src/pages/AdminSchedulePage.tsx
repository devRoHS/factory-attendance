import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useAuth } from '../contexts/AuthContext'
import { canWriteAdmin, roleLabelKo } from '../lib/roles'
import {
  listActiveCrews,
  listShiftAssignmentsInRange,
  saveShiftAssignments,
  slotLabel,
  type SlotDraft,
} from '../lib/schedule'
import {
  addDaysYmd,
  chicagoTodayYmd,
  formatWeekRange,
  formatYmdShort,
  startOfWeekMonday,
  weekDatesFromMonday,
} from '../lib/time'
import { APP_TIMEZONE, SHIFT_HOURS, type Crew, type ShiftSlot } from '../types/database'

type GridState = Record<string, SlotDraft>

function cellKey(crewId: string, workDate: string): string {
  return `${crewId}|${workDate}`
}

const SLOT_OPTIONS: { value: '' | ShiftSlot; label: string }[] = [
  { value: '', label: '—' },
  { value: 'day', label: 'Day' },
  { value: 'night', label: 'Night' },
  { value: 'off', label: 'Off' },
]

export function AdminSchedulePage() {
  const { profile } = useAuth()
  const canWrite = canWriteAdmin(profile?.role)
  const [crews, setCrews] = useState<Crew[]>([])
  const [crewsReady, setCrewsReady] = useState(false)
  const [weekStart, setWeekStart] = useState(() => startOfWeekMonday(chicagoTodayYmd()))
  const [grid, setGrid] = useState<GridState>({})
  const [baseline, setBaseline] = useState<GridState>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  const dates = useMemo(() => weekDatesFromMonday(weekStart), [weekStart])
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
    const sunday = addDaysYmd(weekStart, 6)
    void listShiftAssignmentsInRange(weekStart, sunday).then(({ data, error: loadError }) => {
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
        for (const d of weekDatesFromMonday(weekStart)) {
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
  }, [crews, crewsReady, weekStart])

  function changeWeek(nextMonday: string) {
    if (nextMonday === weekStart) return
    if (dirty) {
      const ok = window.confirm('You have unsaved changes. Discard them and change week?')
      if (!ok) return
    }
    setLoading(true)
    setError(null)
    setStatus(null)
    setWeekStart(nextMonday)
  }

  function setCell(crewId: string, workDate: string, slot: SlotDraft) {
    setGrid((prev) => ({ ...prev, [cellKey(crewId, workDate)]: slot }))
    setStatus(null)
  }

  async function onCopyPrevWeek() {
    if (!canWrite || crews.length === 0) return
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
    setStatus(`Copied slots from ${formatWeekRange(prevMonday)}. Save to publish.`)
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
    setStatus('Schedule saved and published for this week.')
  }

  return (
    <AppShell title="스케줄" roleLabel={roleLabelKo(profile?.role)}>
      <p className="back-link">
        <Link to="/admin">← 관리자 홈</Link>
      </p>

      <section className="panel">
        <h2>조별 주간 편집</h2>
        <p className="muted">
          각 조 × 날짜를 Day ({SHIFT_HOURS.day.start}–{SHIFT_HOURS.day.end}), Night (
          {SHIFT_HOURS.night.start}–{SHIFT_HOURS.night.end} +1일), 또는 Off로 지정합니다. 달력:{' '}
          <strong>{APP_TIMEZONE}</strong>. 자동 순환 없음 — 저장 시 게시됩니다.
          {!canWrite && (
            <>
              {' '}
              <strong>조회 전용</strong> (Master만 저장 가능).
            </>
          )}
        </p>

        <div className="schedule-toolbar">
          <div className="btn-row">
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
          </div>
          <p className="schedule-week-label">
            <strong>{formatWeekRange(weekStart)}</strong>
            {dirty ? <span className="pill pill-warn">미저장</span> : null}
          </p>
          {canWrite && (
            <div className="btn-row">
              <button
                type="button"
                className="btn-secondary"
                disabled={loading || saving || crews.length === 0}
                onClick={() => void onCopyPrevWeek()}
              >
                이전 주 복사
              </button>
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
        {loading && <p className="muted">Loading week…</p>}
        {!loading && crews.length === 0 && (
          <p className="banner banner-warn">
            No active crews. Run <code>supabase/seed.sql</code> (Crew A–D) in the SQL Editor.
          </p>
        )}

        {!loading && crews.length > 0 && (
          <div className="schedule-scroll">
            <table className="schedule-grid">
              <thead>
                <tr>
                  <th scope="col">조</th>
                  {dates.map((d) => (
                    <th key={d} scope="col" className={d === today ? 'is-today' : undefined}>
                      <span className="schedule-day-name">{formatYmdShort(d)}</span>
                      <span className="muted schedule-day-ymd">{d}</span>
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
                          <span className="slot-hint muted">{slotLabel(value)}</span>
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
    </AppShell>
  )
}
