export type UserRole = 'employee' | 'admin'
export type ShiftSlot = 'day' | 'night' | 'off'
export type AttendanceEventType = 'in' | 'out'
export type AttendanceMethod = 'qr' | 'manual'

export interface Profile {
  id: string
  full_name: string
  role: UserRole
  is_active: boolean
  default_site_id: string | null
  created_at: string
  updated_at: string
}

export interface Crew {
  id: string
  name: string
  sort_order: number
  is_active: boolean
}

export interface Site {
  id: string
  name: string
  latitude: number | null
  longitude: number | null
  radius_m: number | null
  is_active: boolean
}

/** App timezone for business calendar and display (DST-aware). */
export const APP_TIMEZONE = 'America/Chicago' as const

export const SHIFT_HOURS = {
  day: { start: '06:00', end: '18:00' },
  night: { start: '18:00', end: '06:00' },
} as const
