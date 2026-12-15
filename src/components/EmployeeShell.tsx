import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { SessionControls } from './SessionControls'

interface EmployeeShellProps {
  children: ReactNode
}

/**
 * Mobile-first employee chrome matching HakSeung sample:
 * content area + bottom tabs (홈 / 스케줄 / 내 기록).
 */
export function EmployeeShell({ children }: EmployeeShellProps) {
  return (
    <div className="emp-shell">
      <div className="emp-shell-top">
        <SessionControls />
      </div>
      <main className="emp-shell-main">{children}</main>
      <nav className="emp-tabbar" aria-label="직원 메뉴">
        <NavLink to="/app" end className={({ isActive }) => (isActive ? 'emp-tab emp-tab-active' : 'emp-tab')}>
          홈
        </NavLink>
        <NavLink
          to="/app/schedule"
          className={({ isActive }) => (isActive ? 'emp-tab emp-tab-active' : 'emp-tab')}
        >
          스케줄
        </NavLink>
        <NavLink
          to="/app/history"
          className={({ isActive }) => (isActive ? 'emp-tab emp-tab-active' : 'emp-tab')}
        >
          내 기록
        </NavLink>
      </nav>
    </div>
  )
}
