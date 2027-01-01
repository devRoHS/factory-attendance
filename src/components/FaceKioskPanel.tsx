import { useState } from 'react'
import { FaceCapture } from './FaceCapture'
import { clockWithFace, type FaceClockResult } from '../lib/face'
import { formatChicagoTime } from '../lib/time'
import type { AttendanceEventType } from '../types/database'

interface FaceKioskPanelProps {
  siteId: string
  siteName: string
}

export function FaceKioskPanel({ siteId, siteName }: FaceKioskPanelProps) {
  const [eventType, setEventType] = useState<AttendanceEventType | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<FaceClockResult | null>(null)

  async function onCapture(embedding: number[]) {
    if (!eventType) return
    setBusy(true)
    setError(null)
    const { data, error: clockError } = await clockWithFace(
      embedding,
      eventType,
      siteId,
    )
    setBusy(false)
    if (clockError || !data) {
      setError(clockError ?? '얼굴 출퇴근에 실패했습니다.')
      return
    }
    setResult(data)
    setEventType(null)
  }

  if (result) {
    return (
      <div className="face-kiosk-panel" role="status">
        <p className="success-label">
          {result.full_name} · {result.event_type === 'in' ? '출근 완료' : '퇴근 완료'}
        </p>
        <p className="kiosk-countdown">{formatChicagoTime(result.recorded_at)}</p>
        <p className="muted">{result.site_name}</p>
        <button
          type="button"
          className="btn-primary"
          onClick={() => setResult(null)}
        >
          다음 사람
        </button>
      </div>
    )
  }

  if (eventType) {
    return (
      <div className="face-kiosk-panel">
        <p className="face-kiosk-title">
          {eventType === 'in' ? '얼굴 출근' : '얼굴 퇴근'} · {siteName}
        </p>
        <p className="muted">카메라를 정면으로 보세요. 사진은 저장하지 않습니다.</p>
        <FaceCapture
          actionLabel={eventType === 'in' ? '출근 확인' : '퇴근 확인'}
          busy={busy}
          onCapture={onCapture}
          onCancel={() => {
            setEventType(null)
            setError(null)
          }}
        />
        {error && (
          <p className="banner banner-error" role="alert">
            {error}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="face-kiosk-panel">
      <p className="face-kiosk-title">얼굴 출퇴근</p>
      <p className="muted">등록된 직원만 사용할 수 있습니다. QR은 그대로 둡니다.</p>
      <div className="face-kiosk-choice">
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            setError(null)
            setEventType('in')
          }}
        >
          출근
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => {
            setError(null)
            setEventType('out')
          }}
        >
          퇴근
        </button>
      </div>
    </div>
  )
}
