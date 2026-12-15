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
      setActionError('입구 화면의 QR 토큰을 입력하거나 붙여 넣으세요.')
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
    <AppShell title="오늘" roleLabel="직원">
      <section className="panel">
        <h2>안녕하세요{profile ? `, ${profile.full_name}` : ''}</h2>
        <p className="muted">
          시간대: <strong>{APP_TIMEZONE}</strong>. 주간{' '}
          {SHIFT_HOURS.day.start}–{SHIFT_HOURS.day.end}, 야간{' '}
          {SHIFT_HOURS.night.start}–{SHIFT_HOURS.night.end}.
        </p>

        {scheduleLoading && <p className="muted">오늘 일정 불러오는 중…</p>}
        {scheduleError && (
          <p className="banner banner-error" role="alert">
            {scheduleError}
          </p>
        )}
        {!scheduleLoading && !scheduleError && (
          <div className="today-schedule">
            <p className="muted">오늘 (CT{todayDate ? ` · ${todayDate}` : ''})</p>
            {todayCrew ? (
              <>
                <p className="today-crew">
                  조 <strong>{todayCrew.name}</strong>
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
                활성 조 배정이 없습니다. 관리자에게 조 배정을 요청하세요.
              </p>
            )}
            <p className="admin-nav">
              <Link to="/app/schedule">내 주간 일정</Link>
            </p>
          </div>
        )}
      </section>

      <section className="panel panel-spaced">
        <h2>출퇴근</h2>
        <p className="muted">
          입구 QR을 스캔하거나(이 페이지로 토큰 포함 이동) 토큰을 붙여 넣은 뒤
          출근/퇴근을 선택하세요.
        </p>

        <form className="stack" onSubmit={onSubmit}>
          <label>
            QR 토큰
            <input
              type="text"
              name="qr_token"
              autoComplete="off"
              spellCheck={false}
              placeholder="입구 QR 토큰 붙여넣기"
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
              {submitting === 'in' ? '출근 처리 중…' : '출근하기'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={submitting !== null}
              onClick={() => void onClock('out')}
            >
              {submitting === 'out' ? '퇴근 처리 중…' : '퇴근하기'}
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
              {lastResult.event_type === 'in' ? '출근' : '퇴근'} 완료
            </p>
            <p className="success-time">{formatChicagoTime(lastResult.recorded_at)}</p>
            <p className="muted">
              {lastResult.site_name} · {formatChicagoDateTime(lastResult.recorded_at)}
            </p>
          </div>
        )}
      </section>

      <section className="panel panel-spaced">
        <h2>최근 출결</h2>
        {eventsLoading && <p className="muted">불러오는 중…</p>}
        {eventsError && (
          <p className="banner banner-error" role="alert">
            {eventsError}
          </p>
        )}
        {!eventsLoading && !eventsError && events.length === 0 && (
          <p className="muted">출결 기록이 아직 없습니다.</p>
        )}
        {events.length > 0 && (
          <ul className="event-list">
            {events.map((ev) => (
              <li key={ev.id}>
                <span className={`event-type event-${ev.event_type}`}>
                  {ev.event_type === 'in' ? '출근' : '퇴근'}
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
