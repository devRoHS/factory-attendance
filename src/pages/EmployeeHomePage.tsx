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
import {
  getMyScheduleToday,
  getMyWeekSchedule,
  slotHoursLabel,
  slotLabel,
  slotShortLabel,
} from '../lib/schedule'
import {
  addDaysYmd,
  chicagoTodayYmd,
  formatChicagoTime,
  formatYmdKoLong,
  formatYmdKoShort,
  startOfWeekMonday,
  weekDatesFromMonday,
  weekdayShortKoFromMonday,
} from '../lib/time'
import type { AttendanceEventType, ClockResult, Crew, ShiftSlot } from '../types/database'

export function EmployeeHomePage() {
  const { profile } = useAuth()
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
  const weekLabels = weekdayShortKoFromMonday()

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
    void refreshRecent()
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
  }

  const statusPill =
    clockStatus === 'in' ? (
      <span className="pill-status pill-ok">근무중</span>
    ) : clockStatus === 'out' ? (
      <span className="pill-status pill-off">퇴근</span>
    ) : (
      <span className="pill-status pill-warn">출근 전</span>
    )

  return (
    <EmployeeShell>
      <div className="emp-page">
        <header className="emp-greeting">
          <p className="emp-date">{formatYmdKoLong(todayDate)}</p>
          <h1>{profile?.full_name ? `${profile.full_name}님, 안녕하세요` : '안녕하세요'}</h1>
        </header>

        <section className="emp-card emp-card-row">
          <div>
            <div className="emp-card-label">오늘 근무</div>
            {scheduleLoading ? (
              <div className="emp-card-value muted">불러오는 중…</div>
            ) : scheduleError ? (
              <div className="emp-card-value">{scheduleError}</div>
            ) : todayCrew ? (
              <div className="emp-card-value">
                {slotLabel(todaySlot)} {slotHoursLabel(todaySlot)}
              </div>
            ) : (
              <div className="emp-card-value">조 배정 없음</div>
            )}
          </div>
          {statusPill}
        </section>

        <section className="emp-clock">
          <form className="emp-clock-form" onSubmit={onSubmit}>
            <label className="emp-token-label">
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
            <button
              type="button"
              className="emp-cta"
              disabled={submitting !== null}
              onClick={() => void onClock('in')}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" aria-hidden="true">
                <rect x="3" y="3" width="7" height="7" />
                <rect x="14" y="3" width="7" height="7" />
                <rect x="3" y="14" width="7" height="7" />
                <path d="M14 14h3v3h-3zM20 14v3M14 20h3M20 20h1" />
              </svg>
              {submitting === 'in' ? '출근 처리 중…' : 'QR 스캔하고 출근'}
            </button>
            <button
              type="button"
              className="emp-cta-secondary"
              disabled={submitting !== null}
              onClick={() => void onClock('out')}
            >
              {submitting === 'out' ? '퇴근 처리 중…' : '퇴근하기'}
            </button>
            <p className="emp-hint">사무실 화면의 QR을 스캔하면 기록됩니다</p>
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
              <p className="muted">{lastResult.site_name}</p>
            </div>
          )}
        </section>

        <section>
          <div className="emp-section-title">이번 주 스케줄</div>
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
                          : 'emp-slot emp-slot-off'
                    }
                  >
                    {slotShortLabel(slot)}
                  </span>
                </div>
              )
            })}
          </div>
        </section>

        <section>
          <div className="emp-section-title">최근 출결</div>
          {recentError && (
            <p className="banner banner-error" role="alert">
              {recentError}
            </p>
          )}
          {!recentError && recentDays.length === 0 && (
            <p className="muted">출결 기록이 아직 없습니다.</p>
          )}
          {recentDays.map((day) => (
            <div key={day.workDate} className="emp-row">
              <div>
                {formatYmdKoShort(day.workDate)}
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
          ))}
        </section>
      </div>
    </EmployeeShell>
  )
}
