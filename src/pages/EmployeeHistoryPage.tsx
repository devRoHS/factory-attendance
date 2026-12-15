import { useEffect, useMemo, useState } from 'react'
import { EmployeeShell } from '../components/EmployeeShell'
import { useAuth } from '../contexts/AuthContext'
import { listMyEventsInRange, pairEventsIntoDays, type MyDayRecord } from '../lib/clock'
import { getMyWeekSchedule } from '../lib/schedule'
import {
  formatYearMonthI18n,
  formatYmdShortI18n,
  normalizeLocale,
  slotLabelI18n,
  t,
} from '../lib/i18n'
import {
  addDaysYmd,
  addMonthsYmd,
  chicagoTodayYmd,
  endOfMonthYmd,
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
  const { profile } = useAuth()
  const locale = normalizeLocale(profile?.locale)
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
        <h1 className="emp-page-title">{t(locale, 'myHistory')}</h1>

        <div className="emp-month-nav">
          <button
            type="button"
            className="emp-month-btn"
            aria-label={t(locale, 'prevMonth')}
            disabled={loading}
            onClick={() => setMonthStart(addMonthsYmd(monthStart, -1))}
          >
            ‹
          </button>
          <b>{formatYearMonthI18n(locale, y, m)}</b>
          <button
            type="button"
            className="emp-month-btn"
            aria-label={t(locale, 'nextMonth')}
            disabled={loading}
            onClick={() => setMonthStart(addMonthsYmd(monthStart, 1))}
          >
            ›
          </button>
        </div>

        <div className="emp-stat-row">
          <div className="emp-stat-card">
            <small>{t(locale, 'workedDays')}</small>
            <b>
              {workedDays}
              {t(locale, 'daysUnit')}
            </b>
          </div>
          <div className="emp-stat-card">
            <small>{t(locale, 'totalHours')}</small>
            <b>{Math.round(totalHours)}h</b>
          </div>
          <div className="emp-stat-card">
            <small>{t(locale, 'late')}</small>
            <b>
              {lateCount}
              {t(locale, 'timesUnit')}
            </b>
          </div>
        </div>

        {error && (
          <p className="banner banner-error" role="alert">
            {error}
          </p>
        )}
        {loading && <p className="muted">{t(locale, 'loading')}</p>}

        {!loading && days.length === 0 && !error && (
          <p className="muted">{t(locale, 'noMonthAttendance')}</p>
        )}

        {!loading &&
          days.map((day) => {
            const slot = slotForDate(day.workDate, slotByDate)
            return (
              <div key={day.workDate} className="emp-row">
                <div>
                  {formatYmdShortI18n(locale, day.workDate)}
                  {slot ? ` · ${slotLabelI18n(locale, slot)}` : ''}
                  <small>
                    {day.clockInHm
                      ? `${t(locale, 'clockInShort')} ${day.clockInHm}`
                      : `${t(locale, 'clockInShort')} —`}
                    {' · '}
                    {day.clockOutHm
                      ? `${t(locale, 'clockOutShort')} ${day.clockOutHm}`
                      : day.open
                        ? t(locale, 'working')
                        : `${t(locale, 'clockOutShort')} —`}
                  </small>
                </div>
                <span className={day.open ? 'pill-status pill-warn' : 'pill-status pill-ok'}>
                  {day.open ? t(locale, 'inProgress') : t(locale, 'ok')}
                </span>
              </div>
            )
          })}

        <p className="emp-footnote">{t(locale, 'historyFootnote')}</p>
      </div>
    </EmployeeShell>
  )
}
