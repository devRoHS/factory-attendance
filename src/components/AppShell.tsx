import type { ReactNode } from 'react'
import { useAuth } from '../contexts/AuthContext'

interface AppShellProps {
  title: string
  roleLabel: string
  children: ReactNode
}

export function AppShell({ title, roleLabel, children }: AppShellProps) {
  const { profile, signOut } = useAuth()

  return (
    <div className="shell">
      <header className="shell-header">
        <div>
          <p className="brand-inline">Factory Attendance</p>
          <h1>{title}</h1>
        </div>
        <div className="shell-meta">
          <span className="pill">{roleLabel}</span>
          {profile && <span className="muted">{profile.full_name}</span>}
          <button type="button" className="btn-ghost" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </header>
      <main className="shell-main">{children}</main>
    </div>
  )
}
