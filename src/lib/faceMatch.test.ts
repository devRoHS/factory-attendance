import { describe, expect, it } from 'vitest'
import {
  attendanceMethodLabel,
  averageEmbeddings,
  FACE_EMBEDDING_DIM,
  matchFaceEmbedding,
  parseFaceEmbedding,
} from './faceMatch'

function unitVec(fill: number, bumpIndex = 0, bump = 0): number[] {
  const raw = new Array<number>(FACE_EMBEDDING_DIM).fill(fill)
  raw[bumpIndex] = fill + bump
  const norm = Math.sqrt(raw.reduce((s, n) => s + n * n, 0))
  return raw.map((n) => n / norm)
}

describe('attendanceMethodLabel', () => {
  it('keeps QR and manual labels and adds face', () => {
    expect(attendanceMethodLabel('qr')).toBe('QR')
    expect(attendanceMethodLabel('manual')).toBe('수동')
    expect(attendanceMethodLabel('face')).toBe('얼굴')
  })
})

describe('parseFaceEmbedding', () => {
  it('accepts a 128-d unit vector', () => {
    expect(parseFaceEmbedding(unitVec(0.1))).toHaveLength(128)
  })

  it('rejects the wrong length or a near-zero vector', () => {
    expect(parseFaceEmbedding([1, 2, 3])).toBeNull()
    expect(parseFaceEmbedding(new Array(128).fill(0))).toBeNull()
  })
})

describe('matchFaceEmbedding', () => {
  const alice = unitVec(0.08, 0, 0.4)
  const bob = unitVec(0.08, 1, 0.4)

  it('matches the nearest enrolled employee under the distance cap', () => {
    const result = matchFaceEmbedding(alice, [
      { employeeId: 'a', fullName: 'Alice', embedding: alice },
      { employeeId: 'b', fullName: 'Bob', embedding: bob },
    ])
    expect(result).toMatchObject({ ok: true, employeeId: 'a', fullName: 'Alice' })
  })

  it('rejects an unknown face', () => {
    const stranger = unitVec(0.08, 2, 0.9)
    const result = matchFaceEmbedding(stranger, [
      { employeeId: 'a', fullName: 'Alice', embedding: alice },
    ])
    expect(result).toEqual({ ok: false, reason: 'none' })
  })

  it('rejects an ambiguous pair', () => {
    const result = matchFaceEmbedding(alice, [
      { employeeId: 'a', fullName: 'Alice', embedding: alice },
      { employeeId: 'c', fullName: 'Twin', embedding: alice },
    ])
    expect(result).toEqual({ ok: false, reason: 'ambiguous' })
  })
})

describe('averageEmbeddings', () => {
  it('returns a normalized 128-d vector', () => {
    const avg = averageEmbeddings([unitVec(0.1), unitVec(0.11)])
    expect(avg).toHaveLength(128)
    const parsed = parseFaceEmbedding(avg)
    expect(parsed).not.toBeNull()
  })
})
