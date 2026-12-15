import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { normalizeLocale, t } from '../lib/i18n'
import { SessionControls } from './SessionControls'

interface EmployeeShellProps {
  children: ReactNode
}

/**
 * Mobile-first employee chrome matching HakSeung sample:
 * content area + bottom tabs. Labels follow profiles.locale (KR|EN).
 */
export function EmployeeShell({ children }: EmployeeShellProps) {
  const { profile } = useAuth()
  const locale = normalizeLocale(profile?.locale)

  return (
    <div className="emp-shell">
      <div className="emp-shell-top">
        <SessionControls />
      </div>
      <main className="emp-shell-main">{children}</main>
      <nav className="emp-tabbar" aria-label={t(locale, 'navAria')}>
        <NavLink to="/app" end className={({ isActive }) => (isActive ? 'emp-tab emp-tab-active' : 'emp-tab')}>
          {t(locale, 'navHome')}
        </NavLink>
        <NavLink
          to="/app/schedule"
          className={({ isActive }) => (isActive ? 'emp-tab emp-tab-active' : 'emp-tab')}
        >
          {t(locale, 'navSchedule')}
        </NavLink>
        <NavLink
          to="/app/history"
          className={({ isActive }) => (isActive ? 'emp-tab emp-tab-active' : 'emp-tab')}
        >
          {t(locale, 'navHistory')}
        </NavLink>
      </nav>
    </div>
  )
}
