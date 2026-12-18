import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import {
  canAccessAccounts,
  canAccessQrKiosk,
  canAccessRawHistory,
  canAccessRecords,
  roleLabelKo,
} from '../lib/roles'
import { BrandMark } from './BrandMark'
import { SessionControls } from './SessionControls'

interface AdminShellProps {
  children: ReactNode
}

const TABS: {
  to: string
  label: string
  masterOnly?: boolean
  /** Monthly records desk — Master only. */
  recordsOnly?: boolean
  /** Raw punch History — Master only (separate from 이력관리). */
  rawHistoryOnly?: boolean
  /** QR kiosk tab — Master only on the desk (admin must not see). */
  qrKioskOnly?: boolean
}[] = [
  { to: '/admin/live', label: '실시간 현황' },
  { to: '/admin/schedule', label: '근무표' },
  { to: '/admin/crews', label: '조원' },
  // Master-only; label matches other Korean desk menus.
  { to: '/admin/employees', label: '계정', masterOnly: true },
  { to: '/admin/settlement', label: '월정산' },
  { to: '/admin/records', label: '기록관리', recordsOnly: true },
  { to: '/admin/export', label: '이력관리' },
  { to: '/admin/history', label: 'History', rawHistoryOnly: true },
  { to: '/admin/qr', label: 'QR', qrKioskOnly: true },
]

/**
 * Admin desk chrome matching sample top-tab pattern.
 * 실시간 현황 is first; other desk areas are peer tabs.
 * 계정 + 기록관리 + History (raw punch) + QR are Master-only; 월정산/이력관리 are admin+master.
 */
export function AdminShell({ children }: AdminShellProps) {
  const { profile } = useAuth()
  const showAccounts = canAccessAccounts(profile?.role)
  const showRecords = canAccessRecords(profile?.role)
  const showRawHistory = canAccessRawHistory(profile?.role)
  const showQrKiosk = canAccessQrKiosk(profile?.role)
  const tabs = TABS.filter((tab) => {
    if (tab.masterOnly && !showAccounts) return false
    if (tab.recordsOnly && !showRecords) return false
    if (tab.rawHistoryOnly && !showRawHistory) return false
    if (tab.qrKioskOnly && !showQrKiosk) return false
    return true
  })

  return (
    <div className="adm-shell">
      <header className="adm-topnav">
        <b className="adm-brand">
          <BrandMark className="adm-brand-mark" />
          출결 관리
        </b>
        <nav className="adm-tabs" aria-label="관리 메뉴">
          {tabs.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={({ isActive }) => (isActive ? 'adm-tab adm-tab-active' : 'adm-tab')}
            >
              {tab.label}
            </NavLink>
          ))}
        </nav>
        <div className="adm-topnav-meta">
          <span className="adm-role">{roleLabelKo(profile?.role)}</span>
          {profile && <span className="muted adm-user">{profile.full_name}</span>}
          <SessionControls />
        </div>
      </header>
      <main className="adm-shell-main">{children}</main>
    </div>
  )
}
