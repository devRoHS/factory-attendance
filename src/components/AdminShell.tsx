import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { roleLabelKo } from '../lib/roles'
import { SessionControls } from './SessionControls'

interface AdminShellProps {
  children: ReactNode
}

const TABS: { to: string; label: string; end?: boolean }[] = [
  { to: '/admin/live', label: '실시간 현황' },
  { to: '/admin/schedule', label: '스케줄' },
  { to: '/admin/crews', label: '조원' },
  { to: '/admin/employees', label: '계정' },
  { to: '/admin/history', label: '이력' },
  { to: '/admin/export', label: '내보내기' },
  { to: '/admin/qr', label: 'QR' },
]

/**
 * Admin desk chrome matching sample top-tab pattern.
 * 실시간 현황 is first; other desk areas are peer tabs.
 */
export function AdminShell({ children }: AdminShellProps) {
  const { profile } = useAuth()

  return (
    <div className="adm-shell">
      <header className="adm-topnav">
        <b className="adm-brand">출결 관리</b>
        <nav className="adm-tabs" aria-label="관리 메뉴">
          {TABS.map((tab) => (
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
