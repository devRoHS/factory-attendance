import { describe, expect, it } from 'vitest'
import {
  isLateClockIn,
  liveStatusDisplayLabel,
  liveStatusIsLate,
} from './attendance'
import { chicagoLocalToIso } from './time'

const WORK_DATE = '2026-12-15'

describe('live status late label', () => {
  it('marks a late day clock-in as 지각', () => {
    const clockInIso = chicagoLocalToIso(WORK_DATE, 6, 15, 0)
    expect(isLateClockIn(clockInIso, 'day', WORK_DATE)).toBe(true)
    expect(
      liveStatusIsLate({
        status: 'clocked_in',
        clockInIso,
        slot: 'day',
        workDate: WORK_DATE,
      }),
    ).toBe(true)
    expect(liveStatusDisplayLabel('clocked_in', true)).toBe('근무중 · 지각')
  })

  it('does not mark a clock-out after shift end as 지각', () => {
    const lateClockInIso = chicagoLocalToIso(WORK_DATE, 6, 15, 0)
    const clockOutAfterShiftEndIso = chicagoLocalToIso(WORK_DATE, 18, 20, 0)

    // The late rule still applies to the clock-in itself.
    expect(isLateClockIn(lateClockInIso, 'day', WORK_DATE)).toBe(true)
    // A clock-out time after 18:00 would look late if the clock-in rule were
    // applied to it; live status must not do that.
    expect(isLateClockIn(clockOutAfterShiftEndIso, 'day', WORK_DATE)).toBe(true)

    expect(
      liveStatusIsLate({
        status: 'clocked_out',
        clockInIso: lateClockInIso,
        slot: 'day',
        workDate: WORK_DATE,
      }),
    ).toBe(false)
    expect(liveStatusDisplayLabel('clocked_out', false)).toBe('퇴근')
    expect(liveStatusDisplayLabel('clocked_out', true)).toBe('퇴근')
  })

  it('keeps an on-time clock-in off the late label', () => {
    const clockInIso = chicagoLocalToIso(WORK_DATE, 6, 10, 0)
    expect(isLateClockIn(clockInIso, 'day', WORK_DATE)).toBe(false)
    expect(
      liveStatusIsLate({
        status: 'clocked_in',
        clockInIso,
        slot: 'day',
        workDate: WORK_DATE,
      }),
    ).toBe(false)
    expect(liveStatusDisplayLabel('clocked_in', false)).toBe('근무중')
  })

  it('marks a late night clock-in while still clocked in', () => {
    const clockInIso = chicagoLocalToIso(WORK_DATE, 18, 15, 0)
    expect(
      liveStatusIsLate({
        status: 'clocked_in',
        clockInIso,
        slot: 'night',
        workDate: WORK_DATE,
      }),
    ).toBe(true)
    expect(liveStatusDisplayLabel('clocked_in', true)).toBe('근무중 · 지각')
  })
})
