export type UserRole = 'employee' | 'admin' | 'master' | 'kiosk'
export type ShiftSlot = 'day' | 'night' | 'off' | 'closed'
export type AttendanceEventType = 'in' | 'out'
export type AttendanceMethod = 'qr' | 'manual' | 'face'
/** UI / nationality locale stored on profiles. Default KR for legacy rows. */
export type ProfileLocale = 'KR' | 'EN'

export interface Profile {
  id: string
  full_name: string
  role: UserRole
  is_active: boolean
  /** KR → Korean UI; EN → English UI. Missing/null treated as KR in the client. */
  locale: ProfileLocale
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

export interface ShiftAssignment {
  id: string
  crew_id: string
  work_date: string
  slot: ShiftSlot
  created_at: string
  updated_at: string
}

export interface Site {
  id: string
  name: string
  latitude: number | null
  longitude: number | null
  radius_m: number | null
  is_active: boolean
}

export interface AttendanceEvent {
  id: string
  employee_id: string
  site_id: string
  event_type: AttendanceEventType
  recorded_at: string
  method: AttendanceMethod
  qr_token_id: string | null
  user_agent: string | null
  admin_note: string | null
  created_at: string
  /** Joined site name when selected with sites(name). */
  site_name?: string
}

export interface MintQrResult {
  token_id: string
  site_id: string
  site_name: string
  raw_token: string
  valid_from: string
  valid_to: string
  ttl_seconds: number
}

export interface ClockResult {
  event_id: string
  employee_id: string
  site_id: string
  site_name: string
  event_type: AttendanceEventType
  recorded_at: string
  method: AttendanceMethod
  qr_token_id: string
}

/** App timezone for business calendar and display (DST-aware). */
export const APP_TIMEZONE = 'America/Chicago' as const

export const SHIFT_HOURS = {
  day: { start: '06:00', end: '18:00' },
  night: { start: '18:00', end: '06:00' },
} as const

/** Default rotating QR TTL (seconds) for kiosk auto-refresh (UI + mintQrToken client default). */
export const DEFAULT_QR_TTL_SECONDS = 120
