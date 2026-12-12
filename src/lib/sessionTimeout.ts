import type { UserRole } from '../types/database'

/** Client-side idle session length for admin and employee (not kiosk). */
export const SESSION_IDLE_MS = 20 * 60 * 1000

/** Roles that get the idle timeout + countdown + force sign-out. */
export function sessionTimeoutApplies(role: UserRole | null | undefined): boolean {
  return role === 'admin' || role === 'employee'
}

/** Format remaining idle time as m:ss (ceil to whole seconds). */
export function formatSessionRemaining(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(totalSec / 60)
  const seconds = totalSec % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}
