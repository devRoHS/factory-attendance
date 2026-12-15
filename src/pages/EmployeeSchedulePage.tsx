import { useEffect, useMemo, useState } from 'react'
import { EmployeeShell } from '../components/EmployeeShell'
import { useAuth } from '../contexts/AuthContext'
import { getMyWeekSchedule } from '../lib/schedule'
import {
  formatYmdShortI18n,
  normalizeLocale,
  slotHoursLabelI18n,
  slotLabelI18n,
  t,
} from '../lib/i18n'
import {
  addDaysYmd,
  chicagoTodayYmd,
  formatWeekRange,
  startOfWeekMonday,
  weekDatesFromMonday,
} from '../lib/time'
import { APP_TIMEZONE, type Crew, type ShiftAssignment, type ShiftSlot } from '../types/database'

export function EmployeeSchedulePage() {
  const { profile } = useAuth()
  const locale = normalizeLocale(profile?.locale)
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
    <EmployeeShell>
      <div className="emp-page">
        <h1 className="emp-page-title">{t(locale, 'mySchedule')}</h1>
        <p className="muted">
          {t(locale, 'scheduleHint', { tz: APP_TIMEZONE })}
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
              {t(locale, 'prevWeek')}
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
              {t(locale, 'thisWeek')}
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
              {t(locale, 'nextWeek')}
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
        {loading && <p className="muted">{t(locale, 'loading')}</p>}

        {!loading && !crew && (
          <p className="banner banner-warn">{t(locale, 'noActiveCrew')}</p>
        )}

        {!loading && crew && (
          <>
            <p>
              {t(locale, 'crew')}: <strong>{crew.name}</strong>
            </p>
            <ul className="week-list">
              {dates.map((d) => {
                const slot = byDate[d] ?? null
                return (
                  <li key={d} className={d === today ? 'is-today' : undefined}>
                    <div className="week-list-date">
                      <strong>{formatYmdShortI18n(locale, d)}</strong>
                      {d === today ? (
                        <span className="pill">{t(locale, 'today')}</span>
                      ) : null}
                    </div>
                    <div className="week-list-slot">
                      <span className={`slot-badge slot-${slot ?? 'empty'}`}>
                        {slotLabelI18n(locale, slot)}
                      </span>
                      <span className="muted">
                        {slotHoursLabelI18n(locale, slot)}
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </div>
    </EmployeeShell>
  )
}
