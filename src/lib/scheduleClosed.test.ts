import { describe, expect, it } from 'vitest'
import {
  applyFactoryClosedToGrid,
  applyFactoryClosedToRows,
  factoryClosedDatesFromAssignments,
  slotLabel,
} from './schedule'

describe('schedule holiday labels', () => {
  it('shows 휴일 for a crew day off and 공장휴무 for a factory-closed slot', () => {
    expect(slotLabel('off')).toBe('휴일')
    expect(slotLabel('closed')).toBe('공장휴무')
    expect(slotLabel('day')).toBe('주간')
    expect(slotLabel('night')).toBe('야간')
  })
})

describe('factory closed dates', () => {
  it('treats one crew 공장휴무 as a factory-closed date', () => {
    const dates = factoryClosedDatesFromAssignments([
      { work_date: '2026-12-25', slot: 'closed' },
      { work_date: '2026-12-25', slot: 'day' },
      { work_date: '2026-12-26', slot: 'off' },
    ])
    expect([...dates]).toEqual(['2026-12-25'])
  })

  it('does not treat a crew 휴일 as factory closed', () => {
    const dates = factoryClosedDatesFromAssignments([
      { work_date: '2026-12-26', slot: 'off' },
      { work_date: '2026-12-26', slot: 'day' },
    ])
    expect(dates.size).toBe(0)
  })

  it('paints every crew closed when saving one 공장휴무 cell', () => {
    const rows = applyFactoryClosedToRows(
      [
        { crew_id: 'a', work_date: '2026-12-25', slot: 'closed' },
        { crew_id: 'b', work_date: '2026-12-25', slot: 'day' },
        { crew_id: 'a', work_date: '2026-12-26', slot: 'off' },
      ],
      ['a', 'b'],
    )
    const dec25 = rows.filter((r) => r.work_date === '2026-12-25')
    expect(dec25).toHaveLength(2)
    expect(dec25.every((r) => r.slot === 'closed')).toBe(true)
    expect(rows.find((r) => r.work_date === '2026-12-26')?.slot).toBe('off')
  })

  it('expands a closed grid cell to every crew that date', () => {
    const cellKey = (crewId: string, workDate: string) => `${crewId}|${workDate}`
    const grid = applyFactoryClosedToGrid({
      grid: {
        'a|2026-12-25': 'closed',
        'b|2026-12-25': 'night',
        'a|2026-12-26': 'off',
      },
      crewIds: ['a', 'b'],
      dates: ['2026-12-25', '2026-12-26'],
      cellKey,
    })
    expect(grid['a|2026-12-25']).toBe('closed')
    expect(grid['b|2026-12-25']).toBe('closed')
    expect(grid['a|2026-12-26']).toBe('off')
  })
})
