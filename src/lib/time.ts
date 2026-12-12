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

/** Format an ISO timestamptz for display in America/Chicago. */
export function formatChicagoDateTime(iso: string): string {
  return `${ctDateTime.format(new Date(iso))} CT`
}

export function formatChicagoTime(iso: string): string {
  return `${ctTime.format(new Date(iso))} CT`
}
