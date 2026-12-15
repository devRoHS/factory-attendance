import { useEffect, useState, type ReactNode } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { formatSessionRemaining } from '../lib/sessionTimeout'
import { BrandMark } from './BrandMark'

interface AppShellProps {
  title: string
  roleLabel: string
  children: ReactNode
}

export function AppShell({ title, roleLabel, children }: AppShellProps) {
  const { profile, signOut, sessionIdleDeadline, extendSession } = useAuth()
  const [remainingMs, setRemainingMs] = useState<number | null>(null)

  useEffect(() => {
    if (sessionIdleDeadline == null) {
      setRemainingMs(null)
      return
    }

    const tick = () => {
      setRemainingMs(Math.max(0, sessionIdleDeadline - Date.now()))
    }
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [sessionIdleDeadline])

  const showSessionTimer = remainingMs != null
  const warnLow = showSessionTimer && remainingMs < 2 * 60 * 1000

  return (
    <div className="shell">
      <header className="shell-header">
        <div>
          <p className="brand-inline">
            <BrandMark className="shell-brand-mark" />
            출결 관리
          </p>
          <h1>{title}</h1>
        </div>
        <div className="shell-meta">
          <span className="pill">{roleLabel}</span>
          {profile && <span className="muted">{profile.full_name}</span>}
          {showSessionTimer && (
            <>
              <span
                className={warnLow ? 'session-remaining session-remaining-warn' : 'session-remaining'}
                aria-live="polite"
              >
                세션 {formatSessionRemaining(remainingMs)}
              </span>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => void extendSession()}
              >
                연장
              </button>
            </>
          )}
          <button type="button" className="btn-ghost" onClick={() => void signOut()}>
            로그아웃
          </button>
        </div>
      </header>
      <main className="shell-main">{children}</main>
    </div>
  )
}
