import { useEffect, useState } from 'react'
import { FaceCapture } from './FaceCapture'
import { clockWithFace, type FaceClockResult } from '../lib/face'
import { FACE_KIOSK_RESULT_MS } from '../lib/facePunch'
import {
  kioskLangFromLocale,
  kioskPunchLabel,
  kioskText,
  type KioskLang,
} from '../lib/kioskCopy'
import { formatChicagoTime } from '../lib/time'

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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<FaceClockResult | null>(null)
  const [matchedLang, setMatchedLang] = useState<KioskLang | null>(null)

  function handleFacePresent(present: boolean) {
    onFacePresent?.(present)
    if (!present && !result && !busy) {
      setMatchedLang(null)
    }
  }

  async function onCapture(embedding: number[]) {
    setBusy(true)
    onBusyChange?.(true)
    setError(null)
    setMatchedLang(null)
    const { data, error: clockError, locale } = await clockWithFace(
      embedding,
      siteId,
    )
    setBusy(false)
    onBusyChange?.(false)
    if (clockError || !data) {
      setMatchedLang(locale ? kioskLangFromLocale(locale) : null)
      setError(clockError ?? kioskText('punchFailed', locale ? kioskLangFromLocale(locale) : null))
      return
    }
    const lang = kioskLangFromLocale(data.locale ?? locale)
    setMatchedLang(lang)
    setResult(data)
    onResultChange?.(true)
  }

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
      ) : (
        <>
          <p className="face-kiosk-title">얼굴 출퇴근 · {siteName}</p>
          <p className="muted">
            등록된 직원이 카메라를 보면 출근 또는 퇴근이 자동으로 기록됩니다.
            사진은 저장하지 않습니다.
          </p>
          <p className="muted" lang="es">
            En la pantalla del quiosco, cuando un empleado registrado mira a la
            cámara, la entrada o la salida se registra automáticamente. No se
            guardan fotos.
          </p>
        </>
      )}
      <FaceCapture
        actionLabel=""
        autoCapture
        busy={busy}
        paused={busy || Boolean(result)}
        kioskLang={result ? resultLang : matchedLang}
        onCapture={onCapture}
        onFacePresent={handleFacePresent}
      />
      {error && !result && (
        <p className="banner banner-error kiosk-copy" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
