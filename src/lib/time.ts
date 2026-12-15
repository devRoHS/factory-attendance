import { APP_TIMEZONE } from '../types/database'

const ctDateTime = new Intl.DateTimeFormat('en-US', {
  timeZone: APP_TIMEZONE,
  weekday: 'short',
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
})

const ctTime = new Intl.DateTimeFormat('en-US', {
  timeZone: APP_TIMEZONE,
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
})

const ctYmd = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const ctWeekdayShort = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  weekday: 'short',
})

const ctMonthDay = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
})

/** Format an ISO timestamptz for display in America/Chicago. */
export function formatChicagoDateTime(iso: string): string {
  return `${ctDateTime.format(new Date(iso))} CT`
}

export function formatChicagoTime(iso: string): string {
  return `${ctTime.format(new Date(iso))} CT`
}

const koWeekdayLong = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일']
const koWeekdayShort = ['일', '월', '화', '수', '목', '금', '토']

/** Korean long date for a CT calendar day, e.g. "1월 5일 화요일". */
export function formatYmdKoLong(ymd: string): string {
  const { y: _y, m, d } = parseYmd(ymd)
  const dow = new Date(Date.UTC(_y, m - 1, d)).getUTCDay()
  return `${m}월 ${d}일 ${koWeekdayLong[dow]}`
}

/** Korean month heading, e.g. "2027년 1월". */
export function formatYearMonthKo(year: number, month: number): string {
  return `${year}년 ${month}월`
}

/** Short day row label, e.g. "12/29 화". */
export function formatYmdKoShort(ymd: string): string {
  const { y: _y, m, d } = parseYmd(ymd)
  const dow = new Date(Date.UTC(_y, m - 1, d)).getUTCDay()
  return `${m}/${d} ${koWeekdayShort[dow]}`
}

/** Mon–Sun short weekday labels (Korean). */
export function weekdayShortKoFromMonday(): string[] {
  return ['월', '화', '수', '목', '금', '토', '일']
}

/** First day of month containing ymd (YYYY-MM-DD). */
export function startOfMonthYmd(ymd: string): string {
  const { y, m } = parseYmd(ymd)
  return `${y}-${String(m).padStart(2, '0')}-01`
}

/** Add calendar months to a YYYY-MM-DD (clamps to day 1 of target month). */
export function addMonthsYmd(ymd: string, months: number): string {
  const { y, m } = parseYmd(ymd)
  const dt = new Date(Date.UTC(y, m - 1 + months, 1))
  const yy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  return `${yy}-${mm}-01`
}

/** Last calendar day of the month containing ymd. */
export function endOfMonthYmd(ymd: string): string {
  const { y, m } = parseYmd(ymd)
  const dt = new Date(Date.UTC(y, m, 0))
  const yy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

/** Today's calendar date in America/Chicago as YYYY-MM-DD. */
export function chicagoTodayYmd(): string {
  return ctYmd.format(new Date())
}

/** Parse YYYY-MM-DD as a pure calendar date (no timezone shift). */
export function parseYmd(ymd: string): { y: number; m: number; d: number } {
  const [y, m, d] = ymd.split('-').map(Number)
  if (!y || !m || !d) throw new Error(`Invalid date: ${ymd}`)
  return { y, m, d }
}

/** Add calendar days to a YYYY-MM-DD string (date-only arithmetic). */
export function addDaysYmd(ymd: string, days: number): string {
  const { y, m, d } = parseYmd(ymd)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  const yy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

/** Signed whole-day difference: toYmd − fromYmd (calendar dates, not wall clock). */
export function daysBetweenYmd(fromYmd: string, toYmd: string): number {
  const a = parseYmd(fromYmd)
  const b = parseYmd(toYmd)
  const ms =
    Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)
  return Math.round(ms / 86_400_000)
}

/** Inclusive list of YYYY-MM-DD dates from fromYmd through toYmd. */
export function datesInInclusiveRange(fromYmd: string, toYmd: string): string[] {
  if (fromYmd > toYmd) return []
  const out: string[] = []
  let cur = fromYmd
  while (cur <= toYmd) {
    out.push(cur)
    cur = addDaysYmd(cur, 1)
  }
  return out
}

/** Monday of the week containing `ymd` (Mon–Sun week). */
export function startOfWeekMonday(ymd: string): string {
  const { y, m, d } = parseYmd(ymd)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0=Sun … 6=Sat
  const offset = dow === 0 ? -6 : 1 - dow
  return addDaysYmd(ymd, offset)
}

/** Seven YYYY-MM-DD dates from Monday through Sunday. */
export function weekDatesFromMonday(mondayYmd: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysYmd(mondayYmd, i))
}

/**
 * Monday-start calendar weeks that cover the month containing `monthStartYmd`
 * (YYYY-MM-01). Padding days may fall in the previous/next month.
 */
export function calendarWeeksMonday(monthStartYmd: string): string[][] {
  const monthEnd = endOfMonthYmd(monthStartYmd)
  const firstMonday = startOfWeekMonday(monthStartYmd)
  const lastSunday = addDaysYmd(startOfWeekMonday(monthEnd), 6)
  const weeks: string[][] = []
  let cur = firstMonday
  while (cur <= lastSunday) {
    weeks.push(weekDatesFromMonday(cur))
    cur = addDaysYmd(cur, 7)
  }
  return weeks
}

/** Short weekday + month/day for a calendar YYYY-MM-DD (e.g. "Mon Mar 16"). */
export function formatYmdShort(ymd: string): string {
  const { y, m, d } = parseYmd(ymd)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return `${ctWeekdayShort.format(dt)} ${ctMonthDay.format(dt)}`
}

/** Human range for a Mon–Sun week in CT calendar dates. */
export function formatWeekRange(mondayYmd: string): string {
  const sunday = addDaysYmd(mondayYmd, 6)
  return `${formatYmdShort(mondayYmd)} – ${formatYmdShort(sunday)} (CT)`
}

type ChicagoParts = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

const ctPartsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: APP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

function chicagoParts(date: Date): ChicagoParts {
  const bag: Record<string, string> = {}
  for (const part of ctPartsFormatter.formatToParts(date)) {
    if (part.type !== 'literal') bag[part.type] = part.value
  }
  return {
    year: Number(bag.year),
    month: Number(bag.month),
    day: Number(bag.day),
    hour: Number(bag.hour),
    minute: Number(bag.minute),
    second: Number(bag.second),
  }
}

/**
 * Convert an America/Chicago wall-clock date+time to a UTC Date.
 * Handles CST/CDT without hardcoding a fixed offset.
 */
export function chicagoLocalToUtcDate(
  ymd: string,
  hour: number,
  minute = 0,
  second = 0,
): Date {
  const { y, m, d } = parseYmd(ymd)
  // Initial guess: treat wall time as if it were UTC-6 (CST).
  let utcMs = Date.UTC(y, m - 1, d, hour + 6, minute, second)
  for (let i = 0; i < 3; i++) {
    const parts = chicagoParts(new Date(utcMs))
    const asUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    )
    const wanted = Date.UTC(y, m - 1, d, hour, minute, second)
    utcMs += wanted - asUtc
  }
  return new Date(utcMs)
}

export function chicagoLocalToIso(
  ymd: string,
  hour: number,
  minute = 0,
  second = 0,
): string {
  return chicagoLocalToUtcDate(ymd, hour, minute, second).toISOString()
}

/** Inclusive CT calendar-day bounds as UTC ISO strings [start, endExclusive). */
export function chicagoDayBoundsIso(ymd: string): { startIso: string; endExclusiveIso: string } {
  return {
    startIso: chicagoLocalToIso(ymd, 0, 0, 0),
    endExclusiveIso: chicagoLocalToIso(addDaysYmd(ymd, 1), 0, 0, 0),
  }
}

/** Calendar YYYY-MM-DD of an instant in America/Chicago. */
export function chicagoYmdFromIso(iso: string): string {
  return ctYmd.format(new Date(iso))
}

/** Hour 0–23 of an instant in America/Chicago. */
export function chicagoHourFromIso(iso: string): number {
  return chicagoParts(new Date(iso)).hour
}

/** HH:mm in America/Chicago (24h). */
export function formatChicagoHm(iso: string): string {
  const parts = chicagoParts(new Date(iso))
  return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`
}

/** Current America/Chicago wall clock as `<input type="datetime-local">` value. */
export function chicagoNowDatetimeLocal(): string {
  const p = chicagoParts(new Date())
  const ymd = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
  const hm = `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`
  return `${ymd}T${hm}`
}

/**
 * Parse a datetime-local string as America/Chicago wall time → UTC ISO.
 * Accepts `YYYY-MM-DDTHH:mm` or `YYYY-MM-DDTHH:mm:ss`.
 */
export function chicagoDatetimeLocalToIso(value: string): string {
  const trimmed = value.trim()
  const [datePart, timePart] = trimmed.split('T')
  if (!datePart || !timePart) {
    throw new Error(`Invalid datetime-local: ${value}`)
  }
  const [hhRaw, mmRaw, ssRaw] = timePart.split(':')
  const hour = Number(hhRaw)
  const minute = Number(mmRaw)
  const second = ssRaw == null || ssRaw === '' ? 0 : Number(ssRaw)
  if (![hour, minute, second].every((n) => Number.isFinite(n))) {
    throw new Error(`Invalid datetime-local: ${value}`)
  }
  return chicagoLocalToIso(datePart, hour, minute, second)
}

/** Duration between two ISO timestamps in decimal hours (1 decimal). */
export function hoursBetween(startIso: string, endIso: string): number {
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime()
  if (!Number.isFinite(ms) || ms <= 0) return 0
  return Math.round((ms / 3_600_000) * 10) / 10
}
