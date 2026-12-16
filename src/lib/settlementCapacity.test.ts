import { describe, expect, it } from 'vitest'
import {
  SETTLEMENT_EXPECTED_HEADCOUNT,
  settlementCalendarDays,
  settlementMonthCapacityPersonDays,
} from './settlement'

describe('settlementMonthCapacityPersonDays', () => {
  it('uses calendar days × 2 shifts × 4 people when the factory is open', () => {
    expect(settlementCalendarDays('2026-12-01')).toBe(31)
    expect(settlementMonthCapacityPersonDays('2026-12-01')).toBe(
      31 * 2 * SETTLEMENT_EXPECTED_HEADCOUNT,
    )
  })

  it('subtracts each factory-closed date from month capacity', () => {
    const open = settlementMonthCapacityPersonDays('2026-12-01')
    const closedOne = settlementMonthCapacityPersonDays('2026-12-01', 1)
    expect(closedOne).toBe(open - 2 * SETTLEMENT_EXPECTED_HEADCOUNT)
    expect(closedOne).toBe(30 * 2 * 4)
  })
})
