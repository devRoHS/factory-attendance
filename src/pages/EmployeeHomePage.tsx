import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { EmployeeShell } from '../components/EmployeeShell'
import {
  clockWithQr,
  listMyEventsInRange,
  listMyRecentEvents,
  pairEventsIntoDays,
} from '../lib/clock'
import { getMyScheduleToday, getMyWeekSchedule } from '../lib/schedule'
import {
  formatYmdLongI18n,
  formatYmdShortI18n,
  normalizeLocale,
  slotHoursLabelI18n,
  slotLabelI18n,
  slotShortLabelI18n,
  t,
  weekdayShortFromMonday,
} from '../lib/i18n'
import {
  addDaysYmd,
  chicagoTodayYmd,
  formatChicagoTime,
  startOfWeekMonday,
  weekDatesFromMonday,
} from '../lib/time'
import type { AttendanceEventType, ClockResult, Crew, ShiftSlot } from '../types/database'

export function EmployeeHomePage() {
  const { profile } = useAuth()
  const locale = normalizeLocale(profile?.locale)
  const [searchParams, setSearchParams] = useSearchParams()
  const [token, setToken] = useState(() => searchParams.get('token')?.trim() ?? '')
  const [submitting, setSubmitting] = useState<AttendanceEventType | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [lastResult, setLastResult] = useState<ClockResult | null>(null)

  const [todayCrew, setTodayCrew] = useState<Crew | null>(null)
  const [todaySlot, setTodaySlot] = useState<ShiftSlot | null>(null)
  const [todayDate, setTodayDate] = useState(() => chicagoTodayYmd())
  const [scheduleError, setScheduleError] = useState<string | null>(null)
  const [scheduleLoading, setScheduleLoading] = useState(true)

  const [weekSlots, setWeekSlots] = useState<Record<string, ShiftSlot | null>>({})
  const [recentDays, setRecentDays] = useState<
    ReturnType<typeof pairEventsIntoDays>
  >([])
  const [recentError, setRecentError] = useState<string | null>(null)
  const [clockStatus, setClockStatus] = useState<'before' | 'in' | 'out'>('before')

  const weekStart = useMemo(() => startOfWeekMonday(chicagoTodayYmd()), [])
  const weekDates = useMemo(() => weekDatesFromMonday(weekStart), [weekStart])
  const weekLabels = weekdayShortFromMonday(locale)

  async function refreshRecent() {
    const from = addDaysYmd(chicagoTodayYmd(), -14)
    const to = chicagoTodayYmd()
    const { data, error } = await listMyEventsInRange(from, to)
    if (error) {
      setRecentError(error)
      return
    }
    setRecentError(null)
    setRecentDays(pairEventsIntoDays(data).slice(0, 5))

    const { data: latest } = await listMyRecentEvents(1)
    const last = latest[0]
    if (!last) {
      setClockStatus('before')
    } else if (last.event_type === 'in') {
      setClockStatus('in')
    } else {
      setClockStatus('out')
    }
  }

  useEffect(() => {
    let cancelled = false
    void getMyScheduleToday().then(({ data, error }) => {
      if (cancelled) return
      setTodayCrew(data.crew)
      setTodaySlot(data.slot)
      setTodayDate(data.workDate)
      setScheduleError(error)
      setScheduleLoading(false)
    })
    void getMyWeekSchedule(weekStart).then(({ data }) => {
      if (cancelled) return
      const map: Record<string, ShiftSlot | null> = {}
      for (const d of weekDates) map[d] = null
      for (const row of data.assignments) map[row.work_date] = row.slot
      setWeekSlots(map)
    })
    void refreshRecent()
    return () => {
      cancelled = true
    }
  }, [weekStart, weekDates])

  useEffect(() => {
    if (searchParams.has('token')) {
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, setSearchParams])

  async function onClock(eventType: AttendanceEventType) {
    setActionError(null)
    setLastResult(null)
    const trimmed = token.trim()
    if (!trimmed) {
      setActionError(t(locale, 'tokenRequired'))
      return
    }
    if (eventType === 'in' && todaySlot === 'closed') {
      setActionError(
        locale === 'EN'
          ? 'The factory is closed today. Clock-in is not available.'
          : '공장이 휴무인 날에는 출근할 수 없습니다.',
      )
      return
    }
    setSubmitting(eventType)
    const { data, error } = await clockWithQr(trimmed, eventType)
    setSubmitting(null)
    if (error) {
      setActionError(error)
      return
    }
    setLastResult(data)
    setToken('')
    void refreshRecent()
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
  }

  const statusPill =
    clockStatus === 'in' ? (
      <span className="pill-status pill-ok">{t(locale, 'onDuty')}</span>
    ) : clockStatus === 'out' ? (
      <span className="pill-status pill-off">{t(locale, 'offWork')}</span>
    ) : (
      <span className="pill-status pill-warn">{t(locale, 'beforeWork')}</span>
    )

  const greeting = profile?.full_name
    ? t(locale, 'helloNamed', { name: profile.full_name })
    : t(locale, 'hello')

  return (
    <EmployeeShell>
      <div className="emp-page">
        <header className="emp-greeting">
          <p className="emp-date">{formatYmdLongI18n(locale, todayDate)}</p>
          <h1>{greeting}</h1>
        </header>

        <section className="emp-card emp-card-row">
          <div>
            <div className="emp-card-label">{t(locale, 'todayShift')}</div>
            {scheduleLoading ? (
              <div className="emp-card-value muted">{t(locale, 'loading')}</div>
            ) : scheduleError ? (
              <div className="emp-card-value">{scheduleError}</div>
            ) : todayCrew ? (
              <div className="emp-card-value">
                {slotLabelI18n(locale, todaySlot)}{' '}
                {slotHoursLabelI18n(locale, todaySlot)}
              </div>
            ) : (
              <div className="emp-card-value">{t(locale, 'noCrew')}</div>
            )}
          </div>
          {statusPill}
        </section>

        <section className="emp-clock">
          <form className="emp-clock-form" onSubmit={onSubmit}>
            <label className="emp-token-label">
              {t(locale, 'qrToken')}
              <input
                type="text"
                name="qr_token"
                autoComplete="off"
                spellCheck={false}
                placeholder={t(locale, 'qrPlaceholder')}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                disabled={submitting !== null}
              />
            </label>
            <button
              type="button"
              className="emp-cta"
              disabled={submitting !== null || todaySlot === 'closed'}
              onClick={() => void onClock('in')}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" aria-hidden="true">
                <rect x="3" y="3" width="7" height="7" />
                <rect x="14" y="3" width="7" height="7" />
                <rect x="3" y="14" width="7" height="7" />
                <path d="M14 14h3v3h-3zM20 14v3M14 20h3M20 20h1" />
              </svg>
              {submitting === 'in' ? t(locale, 'clockingIn') : t(locale, 'clockIn')}
            </button>
            <button
              type="button"
              className="emp-cta-secondary"
              disabled={submitting !== null}
              onClick={() => void onClock('out')}
            >
              {submitting === 'out' ? t(locale, 'clockingOut') : t(locale, 'clockOut')}
            </button>
            <p className="emp-hint">{t(locale, 'qrHint')}</p>
          </form>

          {actionError && (
            <p className="banner banner-error" role="alert">
              {actionError}
            </p>
          )}
          {lastResult && (
            <div className="banner banner-success" role="status">
              <p className="success-label">
                {lastResult.event_type === 'in'
                  ? t(locale, 'clockInDone')
                  : t(locale, 'clockOutDone')}
              </p>
              <p className="success-time">{formatChicagoTime(lastResult.recorded_at)}</p>
              <p className="muted">{lastResult.site_name}</p>
            </div>
          )}
        </section>

        <section>
          <div className="emp-section-title">{t(locale, 'weekSchedule')}</div>
          <div className="emp-week">
            {weekDates.map((d, i) => {
              const slot = weekSlots[d] ?? null
              const isToday = d === todayDate
              return (
                <div key={d} className="emp-daycell">
                  {isToday ? <b>{weekLabels[i]}</b> : weekLabels[i]}
                  <span
                    className={
                      slot === 'day'
                        ? 'emp-slot emp-slot-day'
                        : slot === 'night'
                          ? 'emp-slot emp-slot-night'
                          : slot === 'closed'
                            ? 'emp-slot emp-slot-closed'
                            : 'emp-slot emp-slot-off'
                    }
                  >
                    {slotShortLabelI18n(locale, slot)}
                  </span>
                </div>
              )
            })}
          </div>
        </section>

        <section>
          <div className="emp-section-title">{t(locale, 'recentAttendance')}</div>
          {recentError && (
            <p className="banner banner-error" role="alert">
              {recentError}
            </p>
          )}
          {!recentError && recentDays.length === 0 && (
            <p className="muted">{t(locale, 'noAttendanceYet')}</p>
          )}
          {recentDays.map((day) => (
            <div key={day.workDate} className="emp-row">
              <div>
                {formatYmdShortI18n(locale, day.workDate)}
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
          ))}
        </section>
      </div>
    </EmployeeShell>
  )
}
