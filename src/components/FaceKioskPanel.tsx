import { useEffect, useState } from 'react'
import { FaceCapture } from './FaceCapture'
import { clockWithFace, type FaceClockResult } from '../lib/face'
import { FACE_KIOSK_RESULT_MS } from '../lib/facePunch'
import { formatChicagoTime } from '../lib/time'

interface FaceKioskPanelProps {
  siteId: string
  siteName: string
}

export function FaceKioskPanel({ siteId, siteName }: FaceKioskPanelProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<FaceClockResult | null>(null)

  async function onCapture(embedding: number[]) {
    setBusy(true)
    setError(null)
    const { data, error: clockError } = await clockWithFace(embedding, siteId)
    setBusy(false)
    if (clockError || !data) {
      setError(clockError ?? '얼굴 출퇴근에 실패했습니다.')
      return
    }
    setResult(data)
  }

  useEffect(() => {
    if (!result) return
    const timer = window.setTimeout(() => setResult(null), FACE_KIOSK_RESULT_MS)
    return () => window.clearTimeout(timer)
  }, [result])

  return (
    <div className="face-kiosk-panel">
      {result ? (
        <div role="status">
          <p className="success-label">
            {result.full_name} · {result.event_type === 'in' ? '출근 완료' : '퇴근 완료'}
          </p>
          <p className="kiosk-countdown">{formatChicagoTime(result.recorded_at)}</p>
          <p className="muted">{result.site_name}</p>
          <p className="muted">다음 사람을 기다리는 중…</p>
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
        onCapture={onCapture}
      />
      {error && !result && (
        <p className="banner banner-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
