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
