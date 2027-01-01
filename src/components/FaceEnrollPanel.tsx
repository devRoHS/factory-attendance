import { useState } from 'react'
import { FaceCapture } from './FaceCapture'
import { clearFaceTemplate, enrollFaceTemplate } from '../lib/face'

interface FaceEnrollPanelProps {
  employeeId: string
  employeeName: string
  enrolledAt: string | null
  onDone: () => void
  onCancel: () => void
}

export function FaceEnrollPanel({
  employeeId,
  employeeName,
  enrolledAt,
  onDone,
  onCancel,
}: FaceEnrollPanelProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)

  async function onCapture(embedding: number[]) {
    setBusy(true)
    setError(null)
    setOk(null)
    const { error: enrollError } = await enrollFaceTemplate(employeeId, embedding)
    setBusy(false)
    if (enrollError) {
      setError(enrollError)
      return
    }
    setOk(`${employeeName} 얼굴을 등록했습니다. 사진은 저장하지 않았습니다.`)
    onDone()
  }

  async function onClear() {
    setBusy(true)
    setError(null)
    const { error: clearError } = await clearFaceTemplate(employeeId)
    setBusy(false)
    if (clearError) {
      setError(clearError)
      return
    }
    onDone()
  }

  return (
    <section className="panel panel-spaced face-enroll-panel">
      <h2>얼굴 등록 · {employeeName}</h2>
      <p className="muted">
        Master만 등록·재등록할 수 있습니다. 저장되는 것은 얼굴 특징값이며 원본
        사진은 남기지 않습니다.
        {enrolledAt ? ' 이미 등록되어 있으면 새 촬영이 덮어씁니다.' : ''}
      </p>
      <FaceCapture
        actionLabel={enrolledAt ? '다시 등록' : '얼굴 등록'}
        busy={busy}
        onCapture={onCapture}
        onCancel={onCancel}
      />
      {error && (
        <p className="banner banner-error" role="alert">
          {error}
        </p>
      )}
      {ok && (
        <p className="banner banner-success" role="status">
          {ok}
        </p>
      )}
      {enrolledAt && (
        <div className="btn-row">
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={() => void onClear()}
          >
            등록 삭제
          </button>
        </div>
      )}
    </section>
  )
}
