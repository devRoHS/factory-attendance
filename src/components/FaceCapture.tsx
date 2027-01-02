import { useEffect, useRef, useState } from 'react'
import type { CameraFacing } from '../lib/faceCamera'
import {
  FACE_KIOSK_CLEAR_FRAMES,
  FACE_KIOSK_STABLE_FRAMES,
} from '../lib/facePunch'
import { kioskFaceError, kioskText, type KioskLang } from '../lib/kioskCopy'

interface FaceCaptureProps {
  actionLabel: string
  busy?: boolean
  /** When true, capture starts after a stable face — no confirm tap. */
  autoCapture?: boolean
  paused?: boolean
  /** Kiosk copy: Korean, Spanish, or bilingual while the person is unknown. */
  kioskLang?: KioskLang | null
  onCapture: (embedding: number[]) => Promise<void> | void
  onCancel?: () => void
  onFacePresent?: (present: boolean) => void
}

export function FaceCapture({
  actionLabel,
  busy = false,
  autoCapture = false,
  paused = false,
  kioskLang,
  onCapture,
  onCancel,
  onFacePresent,
}: FaceCaptureProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const onCaptureRef = useRef(onCapture)
  const onFacePresentRef = useRef(onFacePresent)
  const capturingRef = useRef(false)
  const holdUntilClearRef = useRef(false)
  const hitsRef = useRef(0)
  const missesRef = useRef(0)
  const facePresentRef = useRef(false)
  const [facing, setFacing] = useState<CameraFacing>('user')
  const [ready, setReady] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [modelsLoading, setModelsLoading] = useState(true)
  const kiosk = kioskLang !== undefined

  function statusText(
    key: Parameters<typeof kioskText>[0],
    fallback: string,
  ): string {
    return kiosk ? kioskText(key, kioskLang ?? null) : fallback
  }

  useEffect(() => {
    onCaptureRef.current = onCapture
  }, [onCapture])

  useEffect(() => {
    onFacePresentRef.current = onFacePresent
  }, [onFacePresent])

  function reportFacePresent(present: boolean) {
    if (facePresentRef.current === present) return
    facePresentRef.current = present
    onFacePresentRef.current?.(present)
  }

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
          setError(
            statusText(
              'modelsFailed',
              '얼굴 인식 모델을 불러오지 못했습니다. 네트워크를 확인하세요.',
            ),
          )
        }
      })
    return () => {
      cancelled = true
    }
    // statusText depends on kiosk copy; remounting models is unnecessary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        if (kiosk) {
          setError(kioskFaceError(message, kioskLang === 'ES' ? 'EN' : kioskLang === 'KR' ? 'KR' : null))
        } else if (/NotAllowed|Permission/i.test(message)) {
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
      reportFacePresent(false)
    }
    // kiosk copy is applied when the error is set; camera restart should follow facing only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facing])

  async function runCapture() {
    const video = videoRef.current
    if (!video || capturingRef.current || busy || modelsLoading) return
    capturingRef.current = true
    setCapturing(true)
    setError(null)
    try {
      const { captureAveragedDescriptor } = await import('../lib/faceCamera')
      const embedding = await captureAveragedDescriptor(video, 3)
      await onCaptureRef.current(embedding)
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '촬영에 실패했습니다.'
      setError(kiosk ? kioskFaceError(message, kioskLang === 'ES' ? 'EN' : kioskLang === 'KR' ? 'KR' : null) : message)
    } finally {
      capturingRef.current = false
      setCapturing(false)
    }
  }

  useEffect(() => {
    if (!autoCapture || !ready || modelsLoading) {
      return
    }

    let cancelled = false

    const timer = window.setInterval(() => {
      void (async () => {
        if (cancelled || capturingRef.current) return
        const video = videoRef.current
        if (!video) return
        const { descriptorFromVideo } = await import('../lib/faceCamera')
        const descriptor = await descriptorFromVideo(video)
        if (cancelled) return

        if (!descriptor) {
          missesRef.current += 1
          hitsRef.current = 0
          if (missesRef.current >= FACE_KIOSK_CLEAR_FRAMES) {
            holdUntilClearRef.current = false
            reportFacePresent(false)
          }
          return
        }

        missesRef.current = 0
        reportFacePresent(true)
        if (paused || busy || holdUntilClearRef.current) return
        hitsRef.current += 1
        if (hitsRef.current < FACE_KIOSK_STABLE_FRAMES) return

        hitsRef.current = 0
        holdUntilClearRef.current = true
        await runCapture()
      })()
    }, 450)

    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
    // runCapture closes over busy/modelsLoading; interval restarts when those change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCapture, ready, modelsLoading, paused, busy])

  const watching = autoCapture && ready && !modelsLoading && !paused && !busy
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
      {modelsLoading && (
        <p className="muted kiosk-copy">
          {statusText('modelsLoading', '얼굴 인식 준비 중…')}
        </p>
      )}
      {autoCapture && watching && !capturing && !busy && (
        <p className="muted kiosk-copy">
          {statusText('alignFace', '얼굴을 카메라 정면에 맞춰 주세요.')}
        </p>
      )}
      {(capturing || busy) && autoCapture && (
        <p className="muted kiosk-copy">
          {statusText('checking', '확인 중…')}
        </p>
      )}
      {error && (
        <p className="banner banner-error kiosk-copy" role="alert">
          {error}
        </p>
      )}
      <div className="btn-row face-capture-actions">
        {!autoCapture && (
          <button
            type="button"
            className="btn-primary"
            disabled={disabled}
            onClick={() => void runCapture()}
          >
            {capturing || busy
              ? statusText('checking', '확인 중…')
              : actionLabel}
          </button>
        )}
        <button
          type="button"
          className="btn-secondary"
          disabled={capturing || busy}
          onClick={() => setFacing((prev) => (prev === 'user' ? 'environment' : 'user'))}
        >
          {statusText('switchCamera', '카메라 전환')}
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
