import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { normalizeLocale, t } from '../lib/i18n'
import { formatSessionRemaining } from '../lib/sessionTimeout'

/** Shared session timer + logout controls for employee/admin shells. */
export function SessionControls() {
  const { profile, signOut, sessionIdleDeadline, extendSession } = useAuth()
  const locale = normalizeLocale(profile?.locale)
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
            {t(locale, 'session')} {formatSessionRemaining(remainingMs)}
          </span>
          <button type="button" className="btn-ghost btn-compact" onClick={() => void extendSession()}>
            {t(locale, 'extend')}
          </button>
        </>
      )}
      <button type="button" className="btn-ghost btn-compact" onClick={() => void signOut()}>
        {t(locale, 'signOut')}
      </button>
    </div>
  )
}
