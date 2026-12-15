import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useAuth } from '../contexts/AuthContext'
import { listActiveSites, mintQrToken } from '../lib/clock'
import {
  buildClockQrPayload,
  renderQrDataUrl,
  rotationLeadMs,
} from '../lib/qr'
import { canWriteAdmin, isKioskRole, roleLabelKo } from '../lib/roles'
import { formatChicagoDateTime, formatChicagoTime } from '../lib/time'
import {
  DEFAULT_QR_TTL_SECONDS,
  type MintQrResult,
  type Site,
} from '../types/database'

type WakeLockSentinelLike = {
  release: () => Promise<void>
  addEventListener: (type: 'release', listener: () => void) => void
}

/**
 * Phase 3: entrance-phone fullscreen rotating QR kiosk.
 * Reuses Phase 2 mint_qr_token; employees paste or scan `/app?token=…`.
 */
export function QrKioskPage() {
  const { profile } = useAuth()
  const kioskOnly = isKioskRole(profile?.role)
  /** Master or kiosk may mint; admin desk is view-only on this page. */
  const canMint = canWriteAdmin(profile?.role) || kioskOnly

  const [sites, setSites] = useState<Site[]>([])
  const [sitesError, setSitesError] = useState<string | null>(null)
  const [siteId, setSiteId] = useState('')
  const [ttlSeconds, setTtlSeconds] = useState(DEFAULT_QR_TTL_SECONDS)
  const [kioskActive, setKioskActive] = useState(false)
  const [minting, setMinting] = useState(false)
  const [mintError, setMintError] = useState<string | null>(null)
  const [minted, setMinted] = useState<MintQrResult | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [qrPayload, setQrPayload] = useState<string | null>(null)
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)
  const [copied, setCopied] = useState(false)
  const [wakeLockActive, setWakeLockActive] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)

  const rotateTimerRef = useRef<number | null>(null)
  const tickTimerRef = useRef<number | null>(null)
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null)
  const mintInFlightRef = useRef(false)
  const siteIdRef = useRef(siteId)
  const ttlRef = useRef(ttlSeconds)
  const kioskActiveRef = useRef(kioskActive)

  useEffect(() => {
    siteIdRef.current = siteId
    ttlRef.current = ttlSeconds
    kioskActiveRef.current = kioskActive
  }, [siteId, ttlSeconds, kioskActive])

  useEffect(() => {
    void listActiveSites().then(({ data, error }) => {
      setSites(data)
      setSitesError(error)
      setSiteId((prev) => prev || data[0]?.id || '')
    })
  }, [])

  useEffect(() => {
    function onFsChange() {
      setIsFullscreen(Boolean(document.fullscreenElement))
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  function clearRotateTimer() {
    if (rotateTimerRef.current !== null) {
      window.clearTimeout(rotateTimerRef.current)
      rotateTimerRef.current = null
    }
  }

  function clearTickTimer() {
    if (tickTimerRef.current !== null) {
      window.clearInterval(tickTimerRef.current)
      tickTimerRef.current = null
    }
  }

  async function requestWakeLock() {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> }
    }
    if (!nav.wakeLock?.request) {
      setWakeLockActive(false)
      return
    }
    try {
      const sentinel = await nav.wakeLock.request('screen')
      wakeLockRef.current = sentinel
      setWakeLockActive(true)
      sentinel.addEventListener('release', () => {
        setWakeLockActive(false)
        wakeLockRef.current = null
      })
    } catch {
      setWakeLockActive(false)
    }
  }

  async function releaseWakeLock() {
    try {
      await wakeLockRef.current?.release()
    } catch {
      /* ignore */
    }
    wakeLockRef.current = null
    setWakeLockActive(false)
  }

  useEffect(() => {
    return () => {
      if (rotateTimerRef.current !== null) {
        window.clearTimeout(rotateTimerRef.current)
      }
      if (tickTimerRef.current !== null) {
        window.clearInterval(tickTimerRef.current)
      }
      void wakeLockRef.current?.release().catch(() => undefined)
    }
  }, [])

  async function enterBrowserFullscreen() {
    const el = document.documentElement
    try {
      if (!document.fullscreenElement && el.requestFullscreen) {
        await el.requestFullscreen()
      }
    } catch {
      /* old browsers / user gesture denied — UI still works */
    }
  }

  async function exitBrowserFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
    } catch {
      /* ignore */
    }
  }

  function scheduleRotation(validToIso: string, ttl: number) {
    clearRotateTimer()
    const lead = rotationLeadMs(ttl)
    const delay = Math.max(1_000, new Date(validToIso).getTime() - Date.now() - lead)
    rotateTimerRef.current = window.setTimeout(() => {
      if (kioskActiveRef.current) void rotateToken('auto')
    }, delay)
  }

  function startCountdown(validToIso: string) {
    clearTickTimer()
    const tick = () => {
      const left = Math.max(0, Math.ceil((new Date(validToIso).getTime() - Date.now()) / 1000))
      setSecondsLeft(left)
    }
    tick()
    tickTimerRef.current = window.setInterval(tick, 1000)
  }

  async function applyMinted(result: MintQrResult) {
    setMinted(result)
    const payload = buildClockQrPayload(result.raw_token)
    setQrPayload(payload)
    try {
      const dataUrl = await renderQrDataUrl(payload, 720)
      setQrDataUrl(dataUrl)
    } catch {
      setQrDataUrl(null)
      setMintError('Could not render QR image. Token is still available to copy.')
    }
    startCountdown(result.valid_to)
    if (kioskActiveRef.current) {
      scheduleRotation(result.valid_to, result.ttl_seconds)
    }
  }

  async function rotateToken(reason: 'manual' | 'auto' | 'start') {
    if (mintInFlightRef.current) return
    const id = siteIdRef.current
    if (!id) {
      setMintError('Select a site.')
      return
    }

    mintInFlightRef.current = true
    setMinting(true)
    setMintError(null)
    setCopied(false)

    const { data, error } = await mintQrToken(id, ttlRef.current)
    mintInFlightRef.current = false
    setMinting(false)

    if (error || !data) {
      setMintError(error ?? 'Mint failed.')
      if (reason === 'auto' && kioskActiveRef.current) {
        // Retry soon so a transient network blip does not leave a dead screen.
        clearRotateTimer()
        rotateTimerRef.current = window.setTimeout(() => {
          if (kioskActiveRef.current) void rotateToken('auto')
        }, 8_000)
      }
      return
    }

    await applyMinted(data)
  }

  async function startKiosk() {
    if (!canMint) {
      setMintError('QR 발급은 Master 또는 키오스크만 가능합니다.')
      return
    }
    if (!siteId) {
      setMintError('현장을 선택하세요.')
      return
    }
    setKioskActive(true)
    await enterBrowserFullscreen()
    await requestWakeLock()
    await rotateToken('start')
  }

  async function stopKiosk() {
    setKioskActive(false)
    clearRotateTimer()
    await releaseWakeLock()
    await exitBrowserFullscreen()
  }

  async function onManualMint(e: FormEvent) {
    e.preventDefault()
    if (!canMint) {
      setMintError('QR 발급은 Master 또는 키오스크만 가능합니다.')
      return
    }
    await rotateToken('manual')
  }

  async function copyToken() {
    if (!minted?.raw_token) return
    try {
      await navigator.clipboard.writeText(minted.raw_token)
      setCopied(true)
    } catch {
      setCopied(false)
      setMintError('Could not copy — select the token and copy manually.')
    }
  }

  async function toggleFullscreen() {
    if (document.fullscreenElement) await exitBrowserFullscreen()
    else await enterBrowserFullscreen()
  }

  // Re-acquire wake lock when returning to the tab (Android often drops it).
  useEffect(() => {
    function onVisibility() {
      if (document.visibilityState === 'visible' && kioskActiveRef.current) {
        void requestWakeLock()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  if (kioskActive) {
    return (
      <div className="kiosk-screen">
        <header className="kiosk-top">
          <p className="brand-inline">Factory Attendance</p>
          <p className="kiosk-site">{minted?.site_name ?? 'Starting…'}</p>
        </header>

        <div className="kiosk-qr-wrap">
          {qrDataUrl ? (
            <img
              className="kiosk-qr"
              src={qrDataUrl}
              alt="Rotating attendance QR code"
              width={720}
              height={720}
            />
          ) : (
            <div className="kiosk-placeholder" aria-busy="true">
              {minting ? 'Minting…' : 'QR'}
            </div>
          )}
        </div>

        <div className="kiosk-meta" role="status">
          {secondsLeft !== null && (
            <p className="kiosk-countdown">
              Rotates in <strong>{secondsLeft}s</strong>
            </p>
          )}
          {minted && (
            <p className="muted">
              Valid until {formatChicagoTime(minted.valid_to)} · TTL {minted.ttl_seconds}s
            </p>
          )}
          {mintError && (
            <p className="banner banner-error" role="alert">
              {mintError}
            </p>
          )}
        </div>

        <footer className="kiosk-controls">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void rotateToken('manual')}
            disabled={minting}
          >
            {minting ? 'Rotating…' : 'Rotate now'}
          </button>
          <button type="button" className="btn-secondary" onClick={() => void toggleFullscreen()}>
            {isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          </button>
          <button type="button" className="btn-ghost" onClick={() => void stopKiosk()}>
            Stop kiosk
          </button>
          <p className="kiosk-wake muted">
            {wakeLockActive
              ? 'Screen wake lock on'
              : 'Wake lock unavailable — use phone keep-awake tips in README'}
          </p>
        </footer>
      </div>
    )
  }

  return (
    <AppShell
      title="QR 키오스크"
      roleLabel={
        kioskOnly
          ? roleLabelKo('kiosk')
          : `${roleLabelKo(profile?.role)} · 키오스크`
      }
    >
      <section className="panel panel-kiosk">
        <h2>입구 폰 키오스크</h2>
        <p>
          입구 예비 폰용 전체화면 회전 QR입니다. QR은 출퇴근 딥링크(
          <code>/app?token=…</code>)를 담아 직원 카메라 앱이 출근 화면을 열 수
          있게 합니다. 토큰을 붙여 넣을 수도 있습니다.
        </p>
        {kioskOnly ? (
          <p className="muted">
            이 계정은 키오스크만 실행할 수 있습니다. 실시간·이력·내보내기·스케줄
            관리 화면은 열 수 없습니다.
          </p>
        ) : (
          <p className="muted">
            <Link to="/admin">관리자 홈</Link>으로 돌아가기. 입구 폰에는 전용{' '}
            <code>kiosk</code> Auth 사용자를 권장합니다 (README).
            {!canMint && (
              <>
                {' '}
                <strong>조회 전용</strong> — QR 발급은 Master/키오스크만
                가능합니다.
              </>
            )}
          </p>
        )}
      </section>

      <section className="panel panel-spaced">
        <h2>화면 시작</h2>
        <p className="muted">
          키오스크 모드로 들어가 짧은 TTL 토큰을 발급하고 만료 전에 재발급합니다.
          입구 폰에 이 {kioskOnly ? '키오스크' : '관리'} 세션을 유지하세요
          (화면 고정 / Screen pinning — README).
        </p>

        {sitesError && (
          <p className="banner banner-error" role="alert">
            {sitesError}
          </p>
        )}

        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            void startKiosk()
          }}
        >
          <label>
            현장
            <select
              value={siteId}
              onChange={(e) => setSiteId(e.target.value)}
              disabled={minting || sites.length === 0 || !canMint}
              required
            >
              {sites.length === 0 && <option value="">활성 현장 없음</option>}
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>

          <label>
            TTL (초)
            <input
              type="number"
              min={30}
              max={3600}
              step={30}
              value={ttlSeconds}
              onChange={(e) =>
                setTtlSeconds(Number(e.target.value) || DEFAULT_QR_TTL_SECONDS)
              }
              disabled={minting || !canMint}
            />
          </label>

          <button
            type="submit"
            className="btn-primary"
            disabled={minting || !siteId || !canMint}
          >
            키오스크 화면 시작
          </button>
        </form>
      </section>

      <section className="panel panel-spaced">
        <h2>발급 / 회전 (테스트)</h2>
        <p className="muted">
          전체화면 없이 수동 발급. Phase 2 <code>mint_qr_token</code> RPC와
          동일 — 원문 비밀은 한 번만 표시됩니다.
        </p>

        <form className="stack" onSubmit={(e) => void onManualMint(e)}>
          <button
            type="submit"
            className="btn-secondary"
            disabled={minting || !siteId || !canMint}
          >
            {minting ? '발급 중…' : '토큰 발급 / 회전'}
          </button>
        </form>

        {mintError && (
          <p className="banner banner-error" role="alert">
            {mintError}
          </p>
        )}

        {minted && (
          <div className="token-reveal" role="status">
            <p className="success-label">Token ready · {minted.site_name}</p>
            <p className="muted">
              Valid until {formatChicagoDateTime(minted.valid_to)} ({minted.ttl_seconds}s
              TTL)
            </p>
            {qrDataUrl && (
              <img
                className="kiosk-qr kiosk-qr-preview"
                src={qrDataUrl}
                alt="Attendance QR preview"
                width={280}
                height={280}
              />
            )}
            {qrPayload && (
              <p className="muted break-all">
                Scan payload: <code>{qrPayload}</code>
              </p>
            )}
            <code className="token-value">{minted.raw_token}</code>
            <div className="btn-row">
              <button type="button" className="btn-secondary" onClick={() => void copyToken()}>
                {copied ? 'Copied' : 'Copy raw token'}
              </button>
            </div>
            <p className="muted">
              Employee paste on <code>/app</code>, or open the deep link above
              while signed in.
            </p>
          </div>
        )}
      </section>
    </AppShell>
  )
}
