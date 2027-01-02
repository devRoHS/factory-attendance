import type { AttendanceEventType } from '../types/database'

/**
 * Open clock-in window kept for the previous auto in/out helper.
 * The kiosk no longer auto-selects punch type; the employee chooses.
 */
export const FACE_OPEN_SHIFT_MS = 18 * 60 * 60 * 1000

/** How long the kiosk holds a punch result before scanning again. */
export const FACE_KIOSK_RESULT_MS = 2800

/** How long a recognized employee has to press 출근 or 퇴근. */
export const FACE_KIOSK_CONFIRM_MS = 5000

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
