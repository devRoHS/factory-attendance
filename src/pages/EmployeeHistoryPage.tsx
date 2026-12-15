import { useEffect, useMemo, useState } from 'react'
import { EmployeeShell } from '../components/EmployeeShell'
import { listMyEventsInRange, pairEventsIntoDays, type MyDayRecord } from '../lib/clock'
import { getMyWeekSchedule, slotLabel } from '../lib/schedule'
import {
  addDaysYmd,
  addMonthsYmd,
  chicagoTodayYmd,
  endOfMonthYmd,
  formatYearMonthKo,
  formatYmdKoShort,
  parseYmd,
  startOfMonthYmd,
  startOfWeekMonday,
  weekDatesFromMonday,
} from '../lib/time'
import type { ShiftSlot } from '../types/database'

function slotForDate(
  workDate: string,
  byDate: Record<string, ShiftSlot | null>,
): ShiftSlot | null {
  return byDate[workDate] ?? null
}

export function EmployeeHistoryPage() {
  const today = chicagoTodayYmd()
  const [monthStart, setMonthStart] = useState(() => startOfMonthYmd(today))
  const [days, setDays] = useState<MyDayRecord[]>([])
  const [slotByDate, setSlotByDate] = useState<Record<string, ShiftSlot | null>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const { y, m } = useMemo(() => parseYmd(monthStart), [monthStart])
  const monthEnd = useMemo(() => endOfMonthYmd(monthStart), [monthStart])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)

    void (async () => {
      const eventsRes = await listMyEventsInRange(monthStart, monthEnd)
      if (cancelled) return
      if (eventsRes.error) {
        setError(eventsRes.error)
        setDays([])
        setLoading(false)
        return
      }
      setDays(pairEventsIntoDays(eventsRes.data))

      // Load week schedules covering the month for shift labels on rows.
      const weeks: string[] = []
      let cursor = startOfWeekMonday(monthStart)
      const last = startOfWeekMonday(monthEnd)
      while (cursor <= last && weeks.length < 8) {
        weeks.push(cursor)
        cursor = addDaysYmd(cursor, 7)
      }

      const map: Record<string, ShiftSlot | null> = {}
      for (const monday of weeks) {
        const { data } = await getMyWeekSchedule(monday)
        if (cancelled) return
        for (const d of weekDatesFromMonday(monday)) map[d] = null
        for (const row of data.assignments) map[row.work_date] = row.slot
      }
      setSlotByDate(map)
      setLoading(false)
    })()

    return () => {
      cancelled = true
    }
  }, [monthStart, monthEnd])

  const workedDays = days.filter((d) => d.clockInIso).length
  const totalHours = days.reduce((sum, d) => sum + (d.hours ?? 0), 0)
  // Without scheduled start times we cannot compute lateness precisely; show 0.
  const lateCount = 0

  return (
    <EmployeeShell>
      <div className="emp-page">
        <h1 className="emp-page-title">내 출결 기록</h1>

        <div className="emp-month-nav">
          <button
            type="button"
            className="emp-month-btn"
            aria-label="이전 달"
            disabled={loading}
            onClick={() => setMonthStart(addMonthsYmd(monthStart, -1))}
          >
            ‹
          </button>
          <b>{formatYearMonthKo(y, m)}</b>
          <button
            type="button"
            className="emp-month-btn"
            aria-label="다음 달"
            disabled={loading}
            onClick={() => setMonthStart(addMonthsYmd(monthStart, 1))}
          >
            ›
          </button>
        </div>

        <div className="emp-stat-row">
          <div className="emp-stat-card">
            <small>근무일</small>
            <b>{workedDays}일</b>
          </div>
          <div className="emp-stat-card">
            <small>총 근무</small>
            <b>{Math.round(totalHours)}h</b>
          </div>
          <div className="emp-stat-card">
            <small>지각</small>
            <b>{lateCount}회</b>
          </div>
        </div>

        {error && (
          <p className="banner banner-error" role="alert">
            {error}
          </p>
        )}
        {loading && <p className="muted">불러오는 중…</p>}

        {!loading && days.length === 0 && !error && (
          <p className="muted">이달 출결 기록이 없습니다.</p>
        )}

        {!loading &&
          days.map((day) => {
            const slot = slotForDate(day.workDate, slotByDate)
            return (
              <div key={day.workDate} className="emp-row">
                <div>
                  {formatYmdKoShort(day.workDate)}
                  {slot ? ` · ${slotLabel(slot)}` : ''}
                  <small>
                    {day.clockInHm ? `출근 ${day.clockInHm}` : '출근 —'}
                    {' · '}
                    {day.clockOutHm ? `퇴근 ${day.clockOutHm}` : day.open ? '근무중' : '퇴근 —'}
                  </small>
                </div>
                <span className={day.open ? 'pill-status pill-warn' : 'pill-status pill-ok'}>
                  {day.open ? '진행중' : '정상'}
                </span>
              </div>
            )
          })}

        <p className="emp-footnote">
          기록이 다르면 관리자에게 수정을 요청하세요.
        </p>
      </div>
    </EmployeeShell>
  )
}
