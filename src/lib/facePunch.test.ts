import { describe, expect, it } from 'vitest'
import {
  FACE_KIOSK_CONFIRM_MS,
  FACE_OPEN_SHIFT_MS,
  nextFaceEventType,
  qrFallbackMayRun,
} from './facePunch'

describe('nextFaceEventType', () => {
  const now = Date.parse('2027-01-01T18:00:00.000Z')

  it('clocks in when the employee has no prior punch', () => {
    expect(nextFaceEventType(null, now)).toBe('in')
  })

  it('clocks out when the last punch is a recent clock-in', () => {
    expect(
      nextFaceEventType(
        { event_type: 'in', recorded_at: '2027-01-01T12:00:00.000Z' },
        now,
      ),
    ).toBe('out')
  })

  it('clocks in again after a clock-out', () => {
    expect(
      nextFaceEventType(
        { event_type: 'out', recorded_at: '2027-01-01T17:50:00.000Z' },
        now,
      ),
    ).toBe('in')
  })

  it('clocks in when an open clock-in is older than the shift window', () => {
    const stale = new Date(now - FACE_OPEN_SHIFT_MS - 60_000).toISOString()
    expect(
      nextFaceEventType({ event_type: 'in', recorded_at: stale }, now),
    ).toBe('in')
  })

  it('still clocks out just inside the 18-hour open-shift window', () => {
    const recent = new Date(now - FACE_OPEN_SHIFT_MS + 60_000).toISOString()
    expect(
      nextFaceEventType({ event_type: 'in', recorded_at: recent }, now),
    ).toBe('out')
  })
})

describe('qrFallbackMayRun', () => {
  it('keeps QR mint and display inactive until the fallback is opened', () => {
    expect(qrFallbackMayRun(false)).toBe(false)
    expect(qrFallbackMayRun(true)).toBe(true)
  })
})

describe('FACE_KIOSK_CONFIRM_MS', () => {
  it('returns to the camera after 5 seconds with no punch button', () => {
    expect(FACE_KIOSK_CONFIRM_MS).toBe(5000)
  })
})
