import { useEffect, useRef, useState } from 'react'
import { FaceCapture } from './FaceCapture'
import {
  clockWithFace,
  identifyFace,
  type FaceClockResult,
  type FaceIdentifyResult,
} from '../lib/face'
import {
  FACE_KIOSK_CONFIRM_MS,
  FACE_KIOSK_RESULT_MS,
} from '../lib/facePunch'
import {
  kioskLangFromLocale,
  kioskPunchButtonLabel,
  kioskPunchLabel,
  kioskText,
  type KioskLang,
} from '../lib/kioskCopy'
import { formatChicagoTime } from '../lib/time'
import type { AttendanceEventType } from '../types/database'

interface FaceKioskPanelProps {
  siteId: string
  siteName: string
  onFacePresent?: (present: boolean) => void
  onBusyChange?: (busy: boolean) => void
  onResultChange?: (showing: boolean) => void
}

export function FaceKioskPanel({
  siteId,
  siteName,
  onFacePresent,
  onBusyChange,
  onResultChange,
}: FaceKioskPanelProps) {
  const pendingEmbeddingRef = useRef<number[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<FaceIdentifyResult | null>(null)
  const [result, setResult] = useState<FaceClockResult | null>(null)
  const [matchedLang, setMatchedLang] = useState<KioskLang | null>(null)
  const [confirmSecondsLeft, setConfirmSecondsLeft] = useState<number | null>(
    null,
  )

  function clearPending() {
    pendingEmbeddingRef.current = null
    setPending(null)
    setConfirmSecondsLeft(null)
  }

  function handleFacePresent(present: boolean) {
    onFacePresent?.(present)
    if (!present && !result && !pending && !busy) {
      setMatchedLang(null)
    }
  }

  async function onCapture(embedding: number[]) {
    setBusy(true)
    onBusyChange?.(true)
    setError(null)
    setMatchedLang(null)
    clearPending()
    const { data, error: identifyError, locale } = await identifyFace(embedding)
    setBusy(false)
    onBusyChange?.(false)
    if (identifyError || !data) {
      setMatchedLang(locale ? kioskLangFromLocale(locale) : null)
      setError(
        identifyError ??
          kioskText('punchFailed', locale ? kioskLangFromLocale(locale) : null),
      )
      return
    }
    const lang = kioskLangFromLocale(data.locale ?? locale)
    pendingEmbeddingRef.current = embedding
    setMatchedLang(lang)
    setConfirmSecondsLeft(Math.ceil(FACE_KIOSK_CONFIRM_MS / 1000))
    setPending(data)
    onResultChange?.(true)
  }

  async function onChoosePunch(eventType: AttendanceEventType) {
    const embedding = pendingEmbeddingRef.current
    if (!embedding || busy) return
    const localeHint = pending?.locale ?? null
    setBusy(true)
    onBusyChange?.(true)
    setError(null)
    const { data, error: clockError, locale } = await clockWithFace(
      embedding,
      siteId,
      eventType,
      localeHint,
    )
    setBusy(false)
    onBusyChange?.(false)
    clearPending()
    if (clockError || !data) {
      const lang = locale
        ? kioskLangFromLocale(locale)
        : localeHint
          ? kioskLangFromLocale(localeHint)
          : matchedLang
      setMatchedLang(lang)
      setError(
        clockError ?? kioskText('punchFailed', lang),
      )
      onResultChange?.(false)
      return
    }
    const lang = kioskLangFromLocale(data.locale ?? locale ?? localeHint)
    setMatchedLang(lang)
    setResult(data)
    onResultChange?.(true)
  }

  useEffect(() => {
    if (!pending || busy) return
    const startedAt = Date.now()
    const tick = window.setInterval(() => {
      const leftMs = FACE_KIOSK_CONFIRM_MS - (Date.now() - startedAt)
      setConfirmSecondsLeft(Math.max(0, Math.ceil(leftMs / 1000)))
    }, 250)
    const timer = window.setTimeout(() => {
      pendingEmbeddingRef.current = null
      setPending(null)
      setConfirmSecondsLeft(null)
      setMatchedLang(null)
      onResultChange?.(false)
    }, FACE_KIOSK_CONFIRM_MS)
    return () => {
      window.clearInterval(tick)
      window.clearTimeout(timer)
    }
  }, [pending, busy, onResultChange])

  useEffect(() => {
    if (!result) return
    const timer = window.setTimeout(() => {
      setResult(null)
      setMatchedLang(null)
      onResultChange?.(false)
    }, FACE_KIOSK_RESULT_MS)
    return () => window.clearTimeout(timer)
  }, [result, onResultChange])

  const resultLang = result
    ? kioskLangFromLocale(result.locale)
    : matchedLang
  const confirmLang = pending
    ? kioskLangFromLocale(pending.locale)
    : matchedLang
  const holdingScreen = Boolean(result || pending)

  return (
    <div className="face-kiosk-panel">
      {result ? (
        <div role="status">
          <p className="success-label">
            {result.full_name} · {kioskPunchLabel(resultLang ?? 'KR', result.event_type)}
          </p>
          <p className="kiosk-countdown">{formatChicagoTime(result.recorded_at)}</p>
          <p className="muted">{result.site_name}</p>
          <p className="muted kiosk-copy">
            {kioskText('waiting', resultLang)}
          </p>
        </div>
      ) : pending ? (
        <div role="status">
          <p className="face-kiosk-title">{pending.full_name}</p>
          <p className="muted kiosk-copy">
            {kioskText('choosePunch', confirmLang)}
          </p>
          {confirmSecondsLeft !== null && (
            <p className="kiosk-countdown">
              {kioskText('confirmSeconds', confirmLang)}{' '}
              <strong>{confirmSecondsLeft}s</strong>
            </p>
          )}
          <div className="face-kiosk-choice">
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() => void onChoosePunch('in')}
            >
              {kioskPunchButtonLabel(null, 'in')}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => void onChoosePunch('out')}
            >
              {kioskPunchButtonLabel(null, 'out')}
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="face-kiosk-title">얼굴 출퇴근 · {siteName}</p>
          <p className="muted kiosk-copy">
            {kioskText('lookThenChoose', null)}
          </p>
        </>
      )}
      <FaceCapture
        actionLabel=""
        autoCapture
        busy={busy}
        paused={busy || holdingScreen}
        kioskLang={holdingScreen ? (result ? resultLang : confirmLang) : matchedLang}
        onCapture={onCapture}
        onFacePresent={handleFacePresent}
      />
      {error && !holdingScreen && (
        <p className="banner banner-error kiosk-copy" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
