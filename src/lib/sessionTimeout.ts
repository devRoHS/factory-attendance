import type { UserRole } from '../types/database'

/** Client-side idle session length for master/admin (not employee or kiosk). */
export const SESSION_IDLE_MS = 20 * 60 * 1000

/**
 * Roles that get the idle timeout + countdown + force sign-out.
 * Employees keep a persisted Supabase session for QR-first daily use;
 * kiosk stays always-on on the entrance phone.
 */
export function sessionTimeoutApplies(role: UserRole | null | undefined): boolean {
  return role === 'master' || role === 'admin'
}

/** Format remaining idle time as m:ss (ceil to whole seconds). */
export function formatSessionRemaining(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(totalSec / 60)
  const seconds = totalSec % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}
