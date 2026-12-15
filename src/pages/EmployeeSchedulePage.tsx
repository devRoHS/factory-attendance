import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { getMyWeekSchedule, slotHoursLabel, slotLabel } from '../lib/schedule'
import {
  addDaysYmd,
  chicagoTodayYmd,
  formatWeekRange,
  formatYmdShort,
  startOfWeekMonday,
  weekDatesFromMonday,
} from '../lib/time'
import { APP_TIMEZONE, type Crew, type ShiftAssignment, type ShiftSlot } from '../types/database'

export function EmployeeSchedulePage() {
  const [weekStart, setWeekStart] = useState(() => startOfWeekMonday(chicagoTodayYmd()))
  const [crew, setCrew] = useState<Crew | null>(null)
  const [byDate, setByDate] = useState<Record<string, ShiftSlot | null>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const dates = useMemo(() => weekDatesFromMonday(weekStart), [weekStart])
  const today = chicagoTodayYmd()

  useEffect(() => {
    let cancelled = false
    void getMyWeekSchedule(weekStart).then(({ data, error: loadError }) => {
      if (cancelled) return
      setCrew(data.crew)
      const map: Record<string, ShiftSlot | null> = {}
      for (const d of weekDatesFromMonday(weekStart)) {
        map[d] = null
      }
      for (const row of data.assignments as ShiftAssignment[]) {
        map[row.work_date] = row.slot
      }
      setByDate(map)
      setError(loadError)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [weekStart])

  return (
    <AppShell title="내 일정" roleLabel="직원">
      <p className="back-link">
        <Link to="/app">← 오늘</Link>
      </p>

      <section className="panel">
        <h2>이번 주</h2>
        <p className="muted">
          선택한 주의 조 스케줄 ({APP_TIMEZONE}).
        </p>

        <div className="schedule-toolbar">
          <div className="btn-row">
            <button
              type="button"
              className="btn-secondary"
              disabled={loading}
              onClick={() => {
                setLoading(true)
                setError(null)
                setWeekStart(addDaysYmd(weekStart, -7))
              }}
            >
              ← 이전 주
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={loading}
              onClick={() => {
                setLoading(true)
                setError(null)
                setWeekStart(startOfWeekMonday(chicagoTodayYmd()))
              }}
            >
              이번 주
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={loading}
              onClick={() => {
                setLoading(true)
                setError(null)
                setWeekStart(addDaysYmd(weekStart, 7))
              }}
            >
              다음 주 →
            </button>
          </div>
          <p className="schedule-week-label">
            <strong>{formatWeekRange(weekStart)}</strong>
          </p>
        </div>

        {error && (
          <p className="banner banner-error" role="alert">
            {error}
          </p>
        )}
        {loading && <p className="muted">불러오는 중…</p>}

        {!loading && !crew && (
          <p className="banner banner-warn">
            아직 활성 조에 없습니다. 관리자에게 조 배정을 요청하세요.
          </p>
        )}

        {!loading && crew && (
          <>
            <p>
              조: <strong>{crew.name}</strong>
            </p>
            <ul className="week-list">
              {dates.map((d) => {
                const slot = byDate[d] ?? null
                return (
                  <li key={d} className={d === today ? 'is-today' : undefined}>
                    <div className="week-list-date">
                      <strong>{formatYmdShort(d)}</strong>
                      {d === today ? <span className="pill">Today</span> : null}
                    </div>
                    <div className="week-list-slot">
                      <span className={`slot-badge slot-${slot ?? 'empty'}`}>{slotLabel(slot)}</span>
                      <span className="muted">{slotHoursLabel(slot)}</span>
                    </div>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </section>
    </AppShell>
  )
}
