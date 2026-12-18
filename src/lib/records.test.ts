import { describe, expect, it } from 'vitest'
import { chicagoLocalToIso } from './time'
import {
  classifyRecordsShift,
  crewJoLabel,
  defaultCorrectionLocal,
  issueLabels,
  monthCellLabel,
  punchesInWindow,
  recordsActionBanner,
  rowNeedsPunchCorrection,
  rowNeedsRecordsAction,
  selectShiftPunches,
  type RecordsRow,
} from './records'

const DAY = '2026-12-15'
const afterDay = chicagoLocalToIso(DAY, 20, 0, 0)
const duringDay = chicagoLocalToIso(DAY, 10, 0, 0)

describe('records classification', () => {
  it('labels crew seed names as 조', () => {
    expect(crewJoLabel('Crew A')).toBe('A조')
    expect(crewJoLabel('B조')).toBe('B조')
  })

  it('marks a finished day with no punch as 결근, not an action item', () => {
    const result = classifyRecordsShift({
      slot: 'day',
      workDate: DAY,
      todayYmd: DAY,
      nowIso: afterDay,
      clockInIso: null,
      clockOutIso: null,
    })
    expect(result).toEqual({ cell: 'absent', issue: null, issues: [] })
    expect(monthCellLabel(result.cell)).toBe('결')
  })

  it('keeps an unfinished scheduled day as 예정', () => {
    const result = classifyRecordsShift({
      slot: 'day',
      workDate: DAY,
      todayYmd: DAY,
      nowIso: duringDay,
      clockInIso: null,
      clockOutIso: null,
    })
    expect(result).toEqual({ cell: 'planned', issue: null, issues: [] })
  })

  it('flags a missing clock-out after the shift window', () => {
    const result = classifyRecordsShift({
      slot: 'day',
      workDate: DAY,
      todayYmd: '2026-12-16',
      nowIso: chicagoLocalToIso('2026-12-16', 8, 0, 0),
      clockInIso: chicagoLocalToIso(DAY, 6, 2, 0),
      clockOutIso: null,
    })
    expect(result).toEqual({
      cell: 'missing',
      issue: 'missing_out',
      issues: ['missing_out'],
    })
  })

  it('flags a clock-out with no clock-in', () => {
    const result = classifyRecordsShift({
      slot: 'night',
      workDate: DAY,
      todayYmd: '2026-12-16',
      nowIso: chicagoLocalToIso('2026-12-16', 8, 0, 0),
      clockInIso: null,
      clockOutIso: chicagoLocalToIso('2026-12-16', 6, 1, 0),
    })
    expect(result.issue).toBe('missing_in')
    expect(result.issues).toEqual(['missing_in'])
  })

  it('keeps an unscheduled clock-out without clock-in as 계획 외 출근 only', () => {
    const result = classifyRecordsShift({
      slot: 'closed',
      workDate: DAY,
      todayYmd: '2026-12-16',
      nowIso: chicagoLocalToIso('2026-12-16', 8, 0, 0),
      clockInIso: null,
      clockOutIso: chicagoLocalToIso(DAY, 16, 0, 0),
    })
    expect(result).toEqual({
      cell: 'extra',
      issue: 'unscheduled',
      issues: ['unscheduled'],
    })
  })

  it('flags punches on an unassigned day as 계획 외 출근', () => {
    const result = classifyRecordsShift({
      slot: 'off',
      workDate: DAY,
      todayYmd: DAY,
      nowIso: afterDay,
      clockInIso: chicagoLocalToIso(DAY, 18, 12, 0),
      clockOutIso: chicagoLocalToIso('2026-12-16', 6, 0, 0),
    })
    expect(result).toEqual({
      cell: 'extra',
      issue: 'unscheduled',
      issues: ['unscheduled'],
    })
  })

  it('keeps an in-progress unscheduled clock-in as 계획 외 출근 only', () => {
    const result = classifyRecordsShift({
      slot: 'off',
      workDate: DAY,
      todayYmd: DAY,
      nowIso: duringDay,
      clockInIso: chicagoLocalToIso(DAY, 8, 6, 0),
      clockOutIso: null,
    })
    expect(result).toEqual({
      cell: 'extra',
      issue: 'unscheduled',
      issues: ['unscheduled'],
    })
  })

  it('keeps an evening unscheduled clock-in open until the night window ends', () => {
    const result = classifyRecordsShift({
      slot: 'off',
      workDate: DAY,
      todayYmd: '2026-12-16',
      nowIso: chicagoLocalToIso('2026-12-16', 6, 30, 0),
      clockInIso: chicagoLocalToIso(DAY, 18, 0, 0),
      clockOutIso: null,
    })
    expect(result.issues).toEqual(['unscheduled'])
  })

  it('flags unscheduled clock-in without clock-out as both problems after the window', () => {
    const daytime = classifyRecordsShift({
      slot: 'off',
      workDate: DAY,
      todayYmd: '2026-12-16',
      nowIso: chicagoLocalToIso('2026-12-16', 8, 0, 0),
      clockInIso: chicagoLocalToIso(DAY, 8, 6, 0),
      clockOutIso: null,
    })
    expect(daytime).toEqual({
      cell: 'extra',
      issue: 'unscheduled',
      issues: ['unscheduled', 'missing_out'],
    })

    const evening = classifyRecordsShift({
      slot: null,
      workDate: DAY,
      todayYmd: '2026-12-16',
      nowIso: chicagoLocalToIso('2026-12-16', 8, 0, 0),
      clockInIso: chicagoLocalToIso(DAY, 18, 0, 0),
      clockOutIso: null,
    })
    expect(evening.issues).toEqual(['unscheduled', 'missing_out'])
    expect(evening.issue).toBe('unscheduled')
    expect(issueLabels(evening.issues)).toBe('계획 외 출근 퇴근 누락')
  })

  it('does not treat 계획 외 출근 alone as a record that must be processed', () => {
    expect(rowNeedsRecordsAction({ issues: ['unscheduled'] })).toBe(false)
    expect(rowNeedsPunchCorrection({ issues: ['unscheduled'] })).toBe(false)
    expect(issueLabels(['unscheduled'])).toBe('계획 외 출근')
  })

  it('keeps 계획 외 출근 with 퇴근 누락 as an action item for the missing out', () => {
    const issues = ['unscheduled', 'missing_out'] as const
    expect(rowNeedsRecordsAction({ issues: [...issues] })).toBe(true)
    expect(rowNeedsPunchCorrection({ issues: [...issues] })).toBe(true)
    expect(issueLabels([...issues])).toBe('계획 외 출근 퇴근 누락')
  })

  it('still requires action for scheduled missing punches', () => {
    expect(rowNeedsRecordsAction({ issues: ['missing_out'] })).toBe(true)
    expect(rowNeedsRecordsAction({ issues: ['missing_in'] })).toBe(true)
  })

  it('omits the vacancy claim that unprocessed 계획 외 출근 become 결원', () => {
    const banner = recordsActionBanner(12, 3)
    expect(banner).toContain('12월 마감 전에 처리할 기록이 3건 있습니다.')
    expect(banner).toContain('배정된 근무에 출근 기록이 없으면 정산에서 결원으로 계산됩니다.')
    expect(banner).toContain('출근만 있고 퇴근이 없으면 실출근으로 봅니다.')
    expect(banner).not.toContain('처리하기 전에는 정산에서 결원으로 계산될 수 있습니다.')
    expect(recordsActionBanner(12, 0)).toBeNull()
  })

  it('defaults an evening unscheduled missing clock-out to next morning', () => {
    const row = {
      workDate: DAY,
      slot: 'off',
      clockInIso: chicagoLocalToIso(DAY, 18, 0, 0),
    } as RecordsRow
    expect(defaultCorrectionLocal(row, 'out')).toBe('2026-12-16T06:00')
  })

  it('marks a short closed pair as 조퇴 and a late full pair as 지각', () => {
    const early = classifyRecordsShift({
      slot: 'day',
      workDate: DAY,
      todayYmd: DAY,
      nowIso: afterDay,
      clockInIso: chicagoLocalToIso(DAY, 6, 0, 0),
      clockOutIso: chicagoLocalToIso(DAY, 14, 0, 0),
    })
    expect(early.cell).toBe('early')

    const late = classifyRecordsShift({
      slot: 'day',
      workDate: DAY,
      todayYmd: DAY,
      nowIso: afterDay,
      clockInIso: chicagoLocalToIso(DAY, 6, 20, 0),
      clockOutIso: chicagoLocalToIso(DAY, 18, 0, 0),
    })
    expect(late.cell).toBe('late')
  })

  it('pairs the first clock-in with the next clock-out', () => {
    const paired = punchesInWindow([
      {
        id: '1',
        employee_id: 'e',
        event_type: 'in',
        recorded_at: chicagoLocalToIso(DAY, 6, 0, 0),
        method: 'qr',
        admin_note: null,
      },
      {
        id: '2',
        employee_id: 'e',
        event_type: 'out',
        recorded_at: chicagoLocalToIso(DAY, 18, 0, 0),
        method: 'qr',
        admin_note: null,
      },
    ])
    expect(paired.clockIn?.id).toBe('1')
    expect(paired.clockOut?.id).toBe('2')
  })

  it('closes a day shift with a clock-out after the padded window', () => {
    const selected = selectShiftPunches(
      [
        {
          id: 'in',
          employee_id: 'e',
          event_type: 'in',
          recorded_at: chicagoLocalToIso(DAY, 8, 13, 0),
          method: 'manual',
          admin_note: null,
        },
        {
          id: 'out',
          employee_id: 'e',
          event_type: 'out',
          recorded_at: chicagoLocalToIso(DAY, 20, 26, 0),
          method: 'manual',
          admin_note: null,
        },
      ],
      chicagoLocalToIso(DAY, 5, 0, 0),
      chicagoLocalToIso(DAY, 19, 0, 0),
      chicagoLocalToIso('2026-12-16', 5, 0, 0),
    )
    expect(selected.clockIn?.id).toBe('in')
    expect(selected.clockOut?.id).toBe('out')
  })

  it('does not borrow the next day clock-out for a missing punch', () => {
    const selected = selectShiftPunches(
      [
        {
          id: 'in',
          employee_id: 'e',
          event_type: 'in',
          recorded_at: chicagoLocalToIso(DAY, 8, 0, 0),
          method: 'qr',
          admin_note: null,
        },
        {
          id: 'next-out',
          employee_id: 'e',
          event_type: 'out',
          recorded_at: chicagoLocalToIso('2026-12-16', 18, 0, 0),
          method: 'qr',
          admin_note: null,
        },
      ],
      chicagoLocalToIso(DAY, 5, 0, 0),
      chicagoLocalToIso(DAY, 19, 0, 0),
      chicagoLocalToIso('2026-12-16', 5, 0, 0),
    )
    expect(selected.clockIn?.id).toBe('in')
    expect(selected.clockOut).toBeNull()
  })

  it('does not treat a morning clock-out as a missing day clock-in', () => {
    const selected = selectShiftPunches(
      [
        {
          id: 'prev-in',
          employee_id: 'e',
          event_type: 'in',
          recorded_at: chicagoLocalToIso('2026-12-14', 17, 51, 0),
          method: 'manual',
          admin_note: null,
        },
        {
          id: 'morning-out',
          employee_id: 'e',
          event_type: 'out',
          recorded_at: chicagoLocalToIso(DAY, 6, 14, 0),
          method: 'manual',
          admin_note: null,
        },
      ],
      chicagoLocalToIso(DAY, 5, 0, 0),
      chicagoLocalToIso(DAY, 19, 0, 0),
    )
    expect(selected.clockIn).toBeNull()
    expect(selected.clockOut).toBeNull()
  })
})
