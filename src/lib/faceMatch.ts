import type { AttendanceMethod } from '../types/database'

/** face-api recognition descriptor length. */
export const FACE_EMBEDDING_DIM = 128

/** Euclidean distance at or below this counts as a match. Keep in sync with SQL. */
export const FACE_MATCH_MAX_DISTANCE = 0.5

/** If two enrolled faces are both under the max, require this gap. Keep in sync with SQL. */
export const FACE_MATCH_MARGIN = 0.08

export const FACE_MODEL_ID = 'face-api-128'

export function attendanceMethodLabel(method: AttendanceMethod | string | null | undefined): string {
  if (method === 'qr') return 'QR'
  if (method === 'face') return '얼굴'
  if (method === 'manual') return '수동'
  return method ? String(method) : '—'
}

export function parseFaceEmbedding(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length !== FACE_EMBEDDING_DIM) return null
  const out: number[] = []
  let sumSq = 0
  for (const item of value) {
    const n = typeof item === 'number' ? item : Number(item)
    if (!Number.isFinite(n) || n < -8 || n > 8) return null
    out.push(n)
    sumSq += n * n
  }
  if (sumSq < 0.25 || sumSq > 2.25) return null
  return out
}

export function euclideanDistance(a: number[], b: number[]): number | null {
  if (a.length !== FACE_EMBEDDING_DIM || b.length !== FACE_EMBEDDING_DIM) return null
  let sum = 0
  for (let i = 0; i < FACE_EMBEDDING_DIM; i += 1) {
    const d = a[i]! - b[i]!
    sum += d * d
  }
  return Math.sqrt(sum)
}

export function l2Normalize(values: number[]): number[] | null {
  if (values.length !== FACE_EMBEDDING_DIM) return null
  let sumSq = 0
  for (const n of values) {
    if (!Number.isFinite(n)) return null
    sumSq += n * n
  }
  const norm = Math.sqrt(sumSq)
  if (norm < 1e-6) return null
  return values.map((n) => n / norm)
}

export function averageEmbeddings(samples: number[][]): number[] | null {
  if (samples.length === 0) return null
  const acc = new Array<number>(FACE_EMBEDDING_DIM).fill(0)
  for (const sample of samples) {
    const parsed = parseFaceEmbedding(sample) ?? l2Normalize(sample)
    if (!parsed) return null
    for (let i = 0; i < FACE_EMBEDDING_DIM; i += 1) {
      acc[i]! += parsed[i]!
    }
  }
  for (let i = 0; i < FACE_EMBEDDING_DIM; i += 1) {
    acc[i]! /= samples.length
  }
  return l2Normalize(acc)
}

export interface FaceGalleryEntry {
  employeeId: string
  fullName: string
  embedding: number[]
}

export type FaceMatchResult =
  | { ok: true; employeeId: string; fullName: string; distance: number }
  | { ok: false; reason: 'none' | 'ambiguous' | 'invalid' }

/** Client-side matcher used by tests; live punches match inside clock_with_face. */
export function matchFaceEmbedding(
  probe: unknown,
  gallery: FaceGalleryEntry[],
): FaceMatchResult {
  const embedding = parseFaceEmbedding(probe)
  if (!embedding) return { ok: false, reason: 'invalid' }

  let best: { employeeId: string; fullName: string; distance: number } | null = null
  let second: number | null = null

  for (const entry of gallery) {
    const enrolled = parseFaceEmbedding(entry.embedding)
    if (!enrolled) continue
    const distance = euclideanDistance(embedding, enrolled)
    if (distance == null) continue
    if (!best || distance < best.distance) {
      second = best?.distance ?? null
      best = { employeeId: entry.employeeId, fullName: entry.fullName, distance }
    } else if (second == null || distance < second) {
      second = distance
    }
  }

  if (!best || best.distance > FACE_MATCH_MAX_DISTANCE) {
    return { ok: false, reason: 'none' }
  }
  if (
    second != null &&
    second <= FACE_MATCH_MAX_DISTANCE &&
    second - best.distance < FACE_MATCH_MARGIN
  ) {
    return { ok: false, reason: 'ambiguous' }
  }
  return { ok: true, ...best }
}
