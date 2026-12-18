import { describe, expect, it } from 'vitest'
import { shiftWindowIso } from './attendance'
import {
  classifyMemberForShift,
  settlementEvaluatesCrewSlot,
} from './settlement'
import { chicagoLocalToIso, hoursBetween } from './time'

const DAY = '2026-12-15'
const dayWindow = shiftWindowIso(DAY, 'day')!

function pair(
  clockInHm: [number, number],
  clockOutHm: [number, number] | null,
  outDate = DAY,
) {
  const clockInIso = chicagoLocalToIso(DAY, clockInHm[0], clockInHm[1], 0)
  if (!clockOutHm) {
    return { clockInIso, clockOutIso: null, hours: null }
  }
  const clockOutIso = chicagoLocalToIso(outDate, clockOutHm[0], clockOutHm[1], 0)
  return { clockInIso, clockOutIso, hours: hoursBetween(clockInIso, clockOutIso) }
}

describe('settlement credit for punches', () => {
  it('does not evaluate 계획 외 출근 slots as scheduled crew shifts', () => {
    expect(settlementEvaluatesCrewSlot('off', false)).toBe(false)
    expect(settlementEvaluatesCrewSlot('closed', false)).toBe(false)
    expect(settlementEvaluatesCrewSlot(null, false)).toBe(false)
    expect(settlementEvaluatesCrewSlot('day', true)).toBe(false)
    expect(settlementEvaluatesCrewSlot('day', false)).toBe(true)
    expect(settlementEvaluatesCrewSlot('night', false)).toBe(true)
  })

  it('counts a scheduled clock-in with no clock-out as 실출근, not 결원', () => {
    expect(classifyMemberForShift([pair([6, 2], null)], dayWindow)).toBe('present')
  })

  it('counts a scheduled closed pair of 10 hours or more as 실출근', () => {
    expect(classifyMemberForShift([pair([6, 0], [18, 0])], dayWindow)).toBe(
      'present',
    )
  })

  it('treats a scheduled roster member with no clock-in in the window as 결근', () => {
    expect(classifyMemberForShift([], dayWindow)).toBe('absent')
    const afterDayWindow = {
      clockInIso: chicagoLocalToIso(DAY, 19, 30, 0),
      clockOutIso: chicagoLocalToIso('2026-12-16', 6, 0, 0),
      hours: hoursBetween(
        chicagoLocalToIso(DAY, 19, 30, 0),
        chicagoLocalToIso('2026-12-16', 6, 0, 0),
      ),
    }
    expect(classifyMemberForShift([afterDayWindow], dayWindow)).toBe('absent')
  })

  it('marks a closed pair under 10 hours as 조퇴, which does not fill 실출근', () => {
    expect(classifyMemberForShift([pair([6, 0], [14, 0])], dayWindow)).toBe(
      'earlyLeave',
    )
  })
})
