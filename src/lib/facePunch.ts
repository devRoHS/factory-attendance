import type { AttendanceEventType } from '../types/database'

/**
 * Open clock-in window used to choose the next face punch.
 * Covers a 12-hour day/night shift plus overtime; a stale open `in`
 * from an earlier day becomes a new clock-in.
 * Keep in sync with `clock_with_face` in SQL.
 */
export const FACE_OPEN_SHIFT_MS = 18 * 60 * 60 * 1000

/** How long the kiosk holds a punch result before scanning again. */
export const FACE_KIOSK_RESULT_MS = 2800

/** Consecutive empty frames before the next person may punch. */
export const FACE_KIOSK_CLEAR_FRAMES = 2

/** Consecutive face frames before auto-capture starts. */
export const FACE_KIOSK_STABLE_FRAMES = 2

export interface LastFacePunch {
  event_type: AttendanceEventType
  recorded_at: string
}

/**
 * Next kiosk face action for a matched employee.
 * Last event `in` within FACE_OPEN_SHIFT_MS → clock out; otherwise clock in.
 */
export function nextFaceEventType(
  last: LastFacePunch | null | undefined,
  nowMs = Date.now(),
): AttendanceEventType {
  if (!last || last.event_type !== 'in') return 'in'
  const recordedMs = new Date(last.recorded_at).getTime()
  if (!Number.isFinite(recordedMs)) return 'in'
  if (nowMs - recordedMs < FACE_OPEN_SHIFT_MS) return 'out'
  return 'in'
}

/** QR mint / display stays off until the operator opens the fallback. */
export function qrFallbackMayRun(qrFallbackOpen: boolean): boolean {
  return qrFallbackOpen
}
