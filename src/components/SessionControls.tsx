import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { formatSessionRemaining } from '../lib/sessionTimeout'

/** Shared session timer + logout controls for employee/admin shells. */
export function SessionControls() {
  const { signOut, sessionIdleDeadline, extendSession } = useAuth()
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
    <div className="session-controls">
      {showSessionTimer && (
        <>
          <span
            className={warnLow ? 'session-remaining session-remaining-warn' : 'session-remaining'}
            aria-live="polite"
          >
            세션 {formatSessionRemaining(remainingMs)}
          </span>
          <button type="button" className="btn-ghost btn-compact" onClick={() => void extendSession()}>
            연장
          </button>
        </>
      )}
      <button type="button" className="btn-ghost btn-compact" onClick={() => void signOut()}>
        로그아웃
      </button>
    </div>
  )
}
