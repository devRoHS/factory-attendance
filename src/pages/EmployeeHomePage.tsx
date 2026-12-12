import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { clockWithQr, listMyRecentEvents } from '../lib/clock'
import { getMyScheduleToday, slotHoursLabel, slotLabel } from '../lib/schedule'
import { formatChicagoDateTime, formatChicagoTime } from '../lib/time'
import {
  APP_TIMEZONE,
  SHIFT_HOURS,
  type AttendanceEvent,
  type AttendanceEventType,
  type ClockResult,
  type Crew,
  type ShiftSlot,
} from '../types/database'
import { AppShell } from '../components/AppShell'

export function EmployeeHomePage() {
  const { profile } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const [token, setToken] = useState(() => searchParams.get('token')?.trim() ?? '')
  const [events, setEvents] = useState<AttendanceEvent[]>([])
  const [eventsError, setEventsError] = useState<string | null>(null)
  const [eventsLoading, setEventsLoading] = useState(true)
  const [submitting, setSubmitting] = useState<AttendanceEventType | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [lastResult, setLastResult] = useState<ClockResult | null>(null)
  const [todayCrew, setTodayCrew] = useState<Crew | null>(null)
  const [todaySlot, setTodaySlot] = useState<ShiftSlot | null>(null)
  const [todayDate, setTodayDate] = useState<string>('')
  const [scheduleError, setScheduleError] = useState<string | null>(null)
  const [scheduleLoading, setScheduleLoading] = useState(true)

  async function refreshEvents() {
    const { data, error } = await listMyRecentEvents(12)
    setEvents(data)
    setEventsError(error)
    setEventsLoading(false)
  }

  useEffect(() => {
    let cancelled = false
    void listMyRecentEvents(12).then(({ data, error }) => {
      if (cancelled) return
      setEvents(data)
      setEventsError(error)
      setEventsLoading(false)
    })
    void getMyScheduleToday().then(({ data, error }) => {
      if (cancelled) return
      setTodayCrew(data.crew)
      setTodaySlot(data.slot)
      setTodayDate(data.workDate)
      setScheduleError(error)
      setScheduleLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    // Drop token from the URL so it is not left in history/share sheets.
    // Token value is already seeded into state from the initial search params.
    if (searchParams.has('token')) {
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, setSearchParams])

  async function onClock(eventType: AttendanceEventType) {
    setActionError(null)
    setLastResult(null)
    const trimmed = token.trim()
    if (!trimmed) {
      setActionError('Enter or paste the QR token from the entrance display.')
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
    void refreshEvents()
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
  }

  return (
    <AppShell title="My day" roleLabel="Employee">
      <section className="panel">
        <h2>Welcome{profile ? `, ${profile.full_name}` : ''}</h2>
        <p className="muted">
          Timezone: <strong>{APP_TIMEZONE}</strong>. Day{' '}
          {SHIFT_HOURS.day.start}–{SHIFT_HOURS.day.end}, Night{' '}
          {SHIFT_HOURS.night.start}–{SHIFT_HOURS.night.end}.
        </p>

        {scheduleLoading && <p className="muted">Loading today&apos;s schedule…</p>}
        {scheduleError && (
          <p className="banner banner-error" role="alert">
            {scheduleError}
          </p>
        )}
        {!scheduleLoading && !scheduleError && (
          <div className="today-schedule">
            <p className="muted">Today (CT{todayDate ? ` · ${todayDate}` : ''})</p>
            {todayCrew ? (
              <>
                <p className="today-crew">
                  Crew <strong>{todayCrew.name}</strong>
                </p>
                <p className="today-slot">
                  <span className={`slot-badge slot-${todaySlot ?? 'empty'}`}>
                    {slotLabel(todaySlot)}
                  </span>
                  <span className="muted">{slotHoursLabel(todaySlot)}</span>
                </p>
              </>
            ) : (
              <p className="banner banner-warn">
                No active crew membership. Ask an admin to assign you to a crew.
              </p>
            )}
            <p className="admin-nav">
              <Link to="/app/schedule">View my week</Link>
            </p>
          </div>
        )}
      </section>

      <section className="panel panel-spaced">
        <h2>Clock in / out</h2>
        <p className="muted">
          Scan the entrance QR (opens this page with the token) or paste the
          raw token, then choose Clock in or Clock out.
        </p>

        <form className="stack" onSubmit={onSubmit}>
          <label>
            QR token
            <input
              type="text"
              name="qr_token"
              autoComplete="off"
              spellCheck={false}
              placeholder="Paste token from entrance QR"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              disabled={submitting !== null}
            />
          </label>

          <div className="btn-row">
            <button
              type="button"
              className="btn-primary"
              disabled={submitting !== null}
              onClick={() => void onClock('in')}
            >
              {submitting === 'in' ? 'Clocking in…' : 'Clock in'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={submitting !== null}
              onClick={() => void onClock('out')}
            >
              {submitting === 'out' ? 'Clocking out…' : 'Clock out'}
            </button>
          </div>
        </form>

        {actionError && (
          <p className="banner banner-error" role="alert">
            {actionError}
          </p>
        )}

        {lastResult && (
          <div className="banner banner-success" role="status">
            <p className="success-label">
              Clocked {lastResult.event_type === 'in' ? 'in' : 'out'}
            </p>
            <p className="success-time">{formatChicagoTime(lastResult.recorded_at)}</p>
            <p className="muted">
              {lastResult.site_name} · {formatChicagoDateTime(lastResult.recorded_at)}
            </p>
          </div>
        )}
      </section>

      <section className="panel panel-spaced">
        <h2>My recent events</h2>
        {eventsLoading && <p className="muted">Loading…</p>}
        {eventsError && (
          <p className="banner banner-error" role="alert">
            {eventsError}
          </p>
        )}
        {!eventsLoading && !eventsError && events.length === 0 && (
          <p className="muted">No attendance events yet.</p>
        )}
        {events.length > 0 && (
          <ul className="event-list">
            {events.map((ev) => (
              <li key={ev.id}>
                <span className={`event-type event-${ev.event_type}`}>
                  {ev.event_type === 'in' ? 'In' : 'Out'}
                </span>
                <span className="event-main">
                  <strong>{formatChicagoDateTime(ev.recorded_at)}</strong>
                  <span className="muted">
                    {ev.site_name ?? 'Site'} · {ev.method}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </AppShell>
  )
}
