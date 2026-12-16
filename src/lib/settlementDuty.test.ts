import { describe, expect, it } from 'vitest'
import { formatDutyNames } from './settlement'

describe('formatDutyNames', () => {
  it('shows a dash when nobody was credited', () => {
    expect(formatDutyNames([])).toBe('-')
    expect(formatDutyNames(['', '  '])).toBe('-')
  })

  it('joins unique credited names', () => {
    expect(formatDutyNames(['김민수', '이서연', '김민수'])).toBe('김민수, 이서연')
  })
})
