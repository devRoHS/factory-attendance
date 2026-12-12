import type { UserRole } from '../types/database'

/** Default landing path after login for each role. */
export function homePathForRole(role: UserRole): string {
  if (role === 'admin') return '/admin'
  if (role === 'kiosk') return '/admin/qr'
  return '/app'
}

export function isKioskRole(role: UserRole | null | undefined): boolean {
  return role === 'kiosk'
}

export function canAccessQrKiosk(role: UserRole | null | undefined): boolean {
  return role === 'admin' || role === 'kiosk'
}
