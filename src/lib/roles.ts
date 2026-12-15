import type { UserRole } from '../types/database'

/** Roles that may open `/admin/*` desk pages (view). */
export const ADMIN_DESK_ROLES: UserRole[] = ['master', 'admin']

/** Roles that may open the QR kiosk page. */
export const QR_KIOSK_ROLES: UserRole[] = ['master', 'admin', 'kiosk']

/** Default landing path after login for each role. */
export function homePathForRole(role: UserRole): string {
  // Admin/master land on live status first (not a link-list home).
  if (role === 'master' || role === 'admin') return '/admin/live'
  if (role === 'kiosk') return '/admin/qr'
  return '/app'
}

export function isKioskRole(role: UserRole | null | undefined): boolean {
  return role === 'kiosk'
}

export function isMasterRole(role: UserRole | null | undefined): boolean {
  return role === 'master'
}

/** Admin desk access: master (full) or admin (read-only). */
export function canAccessAdminDesk(role: UserRole | null | undefined): boolean {
  return role === 'master' || role === 'admin'
}

/** Write actions on admin pages (schedule, crews, QR mint). */
export function canWriteAdmin(role: UserRole | null | undefined): boolean {
  return role === 'master'
}

/** Live desk clock-in/out for another employee (admin + master). */
export function canDeskPunch(role: UserRole | null | undefined): boolean {
  return role === 'master' || role === 'admin'
}

/** Accounts tab + `/admin/employees` — Master only (admin must not see). */
export function canAccessAccounts(role: UserRole | null | undefined): boolean {
  return role === 'master'
}

/**
 * Raw punch audit tab (`/admin/history`, label History) — Master only.
 * Admin uses 이력관리 (`/admin/export`) for paired hours + Excel.
 */
export function canAccessRawHistory(
  role: UserRole | null | undefined,
): boolean {
  return role === 'master'
}

export function canAccessQrKiosk(role: UserRole | null | undefined): boolean {
  return role === 'master' || role === 'admin' || role === 'kiosk'
}

/** Role pill in the shell. Master stays English; other roles use Korean. */
export function roleLabelKo(role: UserRole | null | undefined): string {
  switch (role) {
    case 'master':
      return 'Master'
    case 'admin':
      return '관리자'
    case 'kiosk':
      return '키오스크'
    case 'employee':
      return '직원'
    default:
      return '사용자'
  }
}
