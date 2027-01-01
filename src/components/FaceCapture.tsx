import { useEffect, useRef, useState } from 'react'
import type { CameraFacing } from '../lib/faceCamera'

interface FaceCaptureProps {
  actionLabel: string
  busy?: boolean
  onCapture: (embedding: number[]) => Promise<void> | void
  onCancel?: () => void
}

export function FaceCapture({
  actionLabel,
  busy = false,
  onCapture,
  onCancel,
}: FaceCaptureProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [facing, setFacing] = useState<CameraFacing>('user')
  const [ready, setReady] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [modelsLoading, setModelsLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void import('../lib/faceCamera')
      .then((mod) => mod.loadFaceModels())
      .then(() => {
        if (!cancelled) setModelsLoading(false)
      })
      .catch(() => {
        if (!cancelled) {
          setModelsLoading(false)
          setError('얼굴 인식 모델을 불러오지 못했습니다. 네트워크를 확인하세요.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    let opened: MediaStream | null = null
    setReady(false)
    setError(null)

    void import('../lib/faceCamera')
      .then((mod) => mod.openFaceCamera(facing))
      .then(async (stream) => {
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        opened = stream
        streamRef.current = stream
        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          await video.play().catch(() => undefined)
        }
        if (!cancelled) setReady(true)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        const message =
          err instanceof Error ? err.message : '카메라를 열 수 없습니다.'
        if (/NotAllowed|Permission/i.test(message)) {
          setError('카메라 권한이 필요합니다. 브라우저에서 카메라를 허용하세요.')
        } else if (/NotFound|DevicesNotFound/i.test(message)) {
          setError('카메라를 찾을 수 없습니다. QR 출퇴근을 사용하세요.')
        } else {
          setError(message)
        }
      })

    return () => {
      cancelled = true
      opened?.getTracks().forEach((track) => track.stop())
      if (streamRef.current === opened) streamRef.current = null
    }
  }, [facing])

  async function onClickCapture() {
    const video = videoRef.current
    if (!video || capturing || busy || modelsLoading) return
    setCapturing(true)
    setError(null)
    try {
      const { captureAveragedDescriptor } = await import('../lib/faceCamera')
      const embedding = await captureAveragedDescriptor(video, 3)
      await onCapture(embedding)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '촬영에 실패했습니다.')
    } finally {
      setCapturing(false)
    }
  }

  const disabled = !ready || capturing || busy || modelsLoading

  return (
    <div className="face-capture">
      <video
        ref={videoRef}
        className="face-video"
        playsInline
        muted
        autoPlay
      />
      {modelsLoading && <p className="muted">얼굴 인식 준비 중…</p>}
      {error && (
        <p className="banner banner-error" role="alert">
          {error}
        </p>
      )}
      <div className="btn-row face-capture-actions">
        <button
          type="button"
          className="btn-primary"
          disabled={disabled}
          onClick={() => void onClickCapture()}
        >
          {capturing || busy ? '확인 중…' : actionLabel}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={capturing || busy}
          onClick={() => setFacing((prev) => (prev === 'user' ? 'environment' : 'user'))}
        >
          카메라 전환
        </button>
        {onCancel && (
          <button
            type="button"
            className="btn-ghost"
            disabled={capturing || busy}
            onClick={onCancel}
          >
            취소
          </button>
        )}
      </div>
    </div>
  )
}
