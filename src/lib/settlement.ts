import { supabase } from './supabase'
import {
  listActiveCrews,
  listShiftAssignmentsInRange,
  slotLabel,
} from './schedule'
import {
  shiftWindowIso,
  type AdminAttendanceEvent,
} from './attendance'
import {
  addDaysYmd,
  chicagoDayBoundsIso,
  chicagoLocalToIso,
  endOfMonthYmd,
  formatYmdKoShort,
  hoursBetween,
  parseYmd,
  startOfMonthYmd,
} from './time'
import type { ShiftSlot } from '../types/database'

/** Vendor payment basis: full credit when this many people worked the shift. */
export const SETTLEMENT_EXPECTED_HEADCOUNT = 4

/**
 * Completed-shift floor (hours). Day/night shifts are ~12h; shorter closed
 * pairs count as 조퇴 (early leave) and do not fill a headcount slot.
 */
export const SETTLEMENT_MIN_PRESENT_HOURS = 10

const UNIT_PRICE_STORAGE_KEY = 'factory-attendance.settlement.unitPrice'
const CLOSED_STORAGE_PREFIX = 'factory-attendance.settlement.closed.'

export type SettlementVacancyStatus = '업체 확인' | '판정 필요' | '확정'

export interface SettlementShiftRow {
  workDate: string
  crewId: string
  crewName: string
  slot: Extract<ShiftSlot, 'day' | 'night'>
  slotLabel: string
  expected: number
  present: number
  vacancy: number
  absentCount: number
  earlyLeaveCount: number
  reason: string
  status: SettlementVacancyStatus
}

export interface SettlementCrewSummary {
  crewId: string
  crewName: string
  sortOrder: number
  /** Predominant working slot label for the month (주간 / 야간). */
  slotLabel: string
  workDays: number
  expectedPersonDays: number
  presentPersonDays: number
  vacancyPersonDays: number
}

export interface MonthlySettlement {
  monthStartYmd: string
  monthEndYmd: string
  year: number
  month: number
  expectedPersonDays: number
  presentPersonDays: number
  vacancyPersonDays: number
  shiftSlotCount: number
  vacancyShiftCount: number
  crewSummaries: SettlementCrewSummary[]
  vacancyShifts: SettlementShiftRow[]
}

type MembershipSpan = {
  employee_id: string
  crew_id: string
  valid_from: string
  valid_to: string | null
  full_name: string
}

type PunchPair = {
  clockInIso: string
  clockOutIso: string | null
  hours: number | null
}

function embedOne<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null
  return Array.isArray(value) ? (value[0] ?? null) : value
}

function membersOnDate(
  memberships: MembershipSpan[],
  crewId: string,
  ymd: string,
): MembershipSpan[] {
  return memberships.filter((m) => {
    if (m.crew_id !== crewId) return false
    if (m.valid_from > ymd) return false
    if (m.valid_to != null && m.valid_to < ymd) return false
    return true
  })
}

/** Pair in→out for one employee (consecutive `in` supersedes). */
function pairEmployeeEvents(
  eventsAsc: { event_type: string; recorded_at: string }[],
): PunchPair[] {
  const pairs: PunchPair[] = []
  let openIn: string | null = null
  for (const ev of eventsAsc) {
    if (ev.event_type === 'in') {
      openIn = ev.recorded_at
      continue
    }
    if (openIn) {
      pairs.push({
        clockInIso: openIn,
        clockOutIso: ev.recorded_at,
        hours: hoursBetween(openIn, ev.recorded_at),
      })
      openIn = null
    }
  }
  if (openIn) {
    pairs.push({ clockInIso: openIn, clockOutIso: null, hours: null })
  }
  return pairs
}

/**
 * Classify a rostered member for one scheduled day/night shift.
 * - present: clock-in inside the padded shift window, and not early leave
 * - earlyLeave: clock-in in window + closed pair under SETTLEMENT_MIN_PRESENT_HOURS
 * - absent: no clock-in in the shift window
 */
function classifyMemberForShift(
  pairs: PunchPair[],
  window: { startIso: string; endIso: string },
): 'present' | 'earlyLeave' | 'absent' {
  const inWindow = pairs.filter(
    (p) => p.clockInIso >= window.startIso && p.clockInIso < window.endIso,
  )
  if (inWindow.length === 0) return 'absent'

  // Prefer the longest closed pair; fall back to any open in.
  const closed = inWindow.filter((p) => p.clockOutIso != null)
  if (closed.length > 0) {
    const best = closed.reduce((a, b) =>
      (a.hours ?? 0) >= (b.hours ?? 0) ? a : b,
    )
    if ((best.hours ?? 0) < SETTLEMENT_MIN_PRESENT_HOURS) return 'earlyLeave'
    return 'present'
  }
  // Still clocked in (open punch) — count as present for settlement.
  return 'present'
}

function reasonText(absentCount: number, earlyLeaveCount: number): string {
  const parts: string[] = []
  if (absentCount > 0) parts.push(`결근 ${absentCount}`)
  if (earlyLeaveCount > 0) parts.push(`조퇴 ${earlyLeaveCount}`)
  return parts.length > 0 ? parts.join(' · ') : '—'
}

function vacancyStatus(
  absentCount: number,
  earlyLeaveCount: number,
  closed: boolean,
): SettlementVacancyStatus {
  if (closed) return '확정'
  if (earlyLeaveCount > 0) return '판정 필요'
  if (absentCount > 0) return '업체 확인'
  return '업체 확인'
}

export function loadSettlementUnitPrice(): number | null {
  try {
    const raw = localStorage.getItem(UNIT_PRICE_STORAGE_KEY)
    if (raw == null || raw === '') return null
    const n = Number(raw)
    return Number.isFinite(n) && n >= 0 ? n : null
  } catch {
    return null
  }
}

export function saveSettlementUnitPrice(value: number | null): void {
  try {
    if (value == null || !Number.isFinite(value)) {
      localStorage.removeItem(UNIT_PRICE_STORAGE_KEY)
      return
    }
    localStorage.setItem(UNIT_PRICE_STORAGE_KEY, String(value))
  } catch {
    // ignore quota / private mode
  }
}

export function settlementClosedKey(monthStartYmd: string): string {
  return `${CLOSED_STORAGE_PREFIX}${startOfMonthYmd(monthStartYmd)}`
}

export function isSettlementMonthClosed(monthStartYmd: string): boolean {
  try {
    return localStorage.getItem(settlementClosedKey(monthStartYmd)) === '1'
  } catch {
    return false
  }
}

export function setSettlementMonthClosed(
  monthStartYmd: string,
  closed: boolean,
): void {
  try {
    const key = settlementClosedKey(monthStartYmd)
    if (closed) localStorage.setItem(key, '1')
    else localStorage.removeItem(key)
  } catch {
    // ignore
  }
}

export function formatWon(amount: number): string {
  return new Intl.NumberFormat('ko-KR', {
    style: 'currency',
    currency: 'KRW',
    maximumFractionDigits: 0,
  }).format(amount)
}

/**
 * Build monthly vendor settlement from shift_assignments + attendance_events.
 * Capacity per scheduled day/night crew shift is SETTLEMENT_EXPECTED_HEADCOUNT (4).
 */
export async function buildMonthlySettlement(
  monthYmd: string,
  opts?: { closed?: boolean },
): Promise<{ data: MonthlySettlement | null; error: string | null }> {
  const monthStartYmd = startOfMonthYmd(monthYmd)
  const monthEndYmd = endOfMonthYmd(monthStartYmd)
  const closed = opts?.closed ?? isSettlementMonthClosed(monthStartYmd)
  const { y: year, m: month } = parseYmd(monthStartYmd)

  const [crewsRes, asgRes] = await Promise.all([
    listActiveCrews(),
    listShiftAssignmentsInRange(monthStartYmd, monthEndYmd),
  ])
  if (crewsRes.error) return { data: null, error: crewsRes.error }
  if (asgRes.error) return { data: null, error: asgRes.error }

  const crews = crewsRes.data
  const crewById = new Map(crews.map((c) => [c.id, c]))

  const working = asgRes.data.filter(
    (a): a is typeof a & { slot: 'day' | 'night' } =>
      a.slot === 'day' || a.slot === 'night',
  )

  const { data: memRaw, error: memError } = await supabase
    .from('crew_memberships')
    .select(
      'employee_id, crew_id, valid_from, valid_to, profiles(id, full_name, is_active, role)',
    )
    .lte('valid_from', monthEndYmd)
    .or(`valid_to.is.null,valid_to.gte.${monthStartYmd}`)

  if (memError) return { data: null, error: memError.message }

  type MemRow = {
    employee_id: string
    crew_id: string
    valid_from: string
    valid_to: string | null
    profiles:
      | { id: string; full_name: string; is_active: boolean; role: string }
      | { id: string; full_name: string; is_active: boolean; role: string }[]
      | null
  }

  const memberships: MembershipSpan[] = []
  for (const raw of (memRaw ?? []) as unknown as MemRow[]) {
    const profile = embedOne(raw.profiles)
    if (!profile || profile.role !== 'employee' || !profile.is_active) continue
    memberships.push({
      employee_id: raw.employee_id,
      crew_id: raw.crew_id,
      valid_from: raw.valid_from,
      valid_to: raw.valid_to,
      full_name: profile.full_name,
    })
  }

  const employeeIds = [...new Set(memberships.map((m) => m.employee_id))]
  const { startIso } = chicagoDayBoundsIso(monthStartYmd)
  // Night shift on last day spills past midnight into next CT morning.
  const endExclusiveIso = chicagoLocalToIso(addDaysYmd(monthEndYmd, 1), 8, 0, 0)

  const eventsByEmployee = new Map<string, AdminAttendanceEvent[]>()
  if (employeeIds.length > 0) {
    const { data: evRows, error: evError } = await supabase
      .from('attendance_events')
      .select(
        'id, employee_id, site_id, event_type, recorded_at, method, qr_token_id, user_agent, admin_note, created_at',
      )
      .in('employee_id', employeeIds)
      .gte('recorded_at', startIso)
      .lt('recorded_at', endExclusiveIso)
      .order('recorded_at', { ascending: true })

    if (evError) return { data: null, error: evError.message }

    for (const ev of evRows ?? []) {
      const list = eventsByEmployee.get(ev.employee_id as string) ?? []
      list.push(ev as AdminAttendanceEvent)
      eventsByEmployee.set(ev.employee_id as string, list)
    }
  }

  const pairsByEmployee = new Map<string, PunchPair[]>()
  for (const [id, events] of eventsByEmployee) {
    pairsByEmployee.set(id, pairEmployeeEvents(events))
  }

  const shiftRows: SettlementShiftRow[] = []

  for (const asg of working) {
    const crew = crewById.get(asg.crew_id)
    if (!crew) continue
    const window = shiftWindowIso(asg.work_date, asg.slot)
    if (!window) continue

    const roster = membersOnDate(memberships, asg.crew_id, asg.work_date)
    let presentRaw = 0
    let earlyLeaveCount = 0
    let absentCount = 0

    for (const member of roster) {
      const pairs = pairsByEmployee.get(member.employee_id) ?? []
      const kind = classifyMemberForShift(pairs, window)
      if (kind === 'present') presentRaw += 1
      else if (kind === 'earlyLeave') earlyLeaveCount += 1
      else absentCount += 1
    }

    // Headcount credit toward the 4-person vendor slot (조퇴 does not fill).
    const present = Math.min(presentRaw, SETTLEMENT_EXPECTED_HEADCOUNT)
    const vacancy = Math.max(0, SETTLEMENT_EXPECTED_HEADCOUNT - present)

    // When roster is short of 4, remaining vacancy beyond 결근/조퇴 is still 결원.
    const accountedShort = absentCount + earlyLeaveCount
    const structuralShort = Math.max(0, vacancy - accountedShort)
    const reasonAbsent = absentCount + structuralShort

    shiftRows.push({
      workDate: asg.work_date,
      crewId: crew.id,
      crewName: crew.name,
      slot: asg.slot,
      slotLabel: slotLabel(asg.slot),
      expected: SETTLEMENT_EXPECTED_HEADCOUNT,
      present,
      vacancy,
      absentCount: reasonAbsent,
      earlyLeaveCount,
      reason: reasonText(reasonAbsent, earlyLeaveCount),
      status: vacancyStatus(reasonAbsent, earlyLeaveCount, closed),
    })
  }

  shiftRows.sort((a, b) => {
    const d = a.workDate.localeCompare(b.workDate)
    if (d !== 0) return d
    return a.crewName.localeCompare(b.crewName, 'ko')
  })

  const summaryMap = new Map<
    string,
    SettlementCrewSummary & { dayCount: number; nightCount: number }
  >()

  for (const row of shiftRows) {
    const existing = summaryMap.get(row.crewId) ?? {
      crewId: row.crewId,
      crewName: row.crewName,
      sortOrder: crewById.get(row.crewId)?.sort_order ?? 0,
      slotLabel: row.slotLabel,
      workDays: 0,
      expectedPersonDays: 0,
      presentPersonDays: 0,
      vacancyPersonDays: 0,
      dayCount: 0,
      nightCount: 0,
    }
    existing.workDays += 1
    existing.expectedPersonDays += row.expected
    existing.presentPersonDays += row.present
    existing.vacancyPersonDays += row.vacancy
    if (row.slot === 'day') existing.dayCount += 1
    else existing.nightCount += 1
    existing.slotLabel =
      existing.dayCount >= existing.nightCount ? '주간' : '야간'
    summaryMap.set(row.crewId, existing)
  }

  // Include active crews with zero working days so the grid stays stable.
  for (const crew of crews) {
    if (summaryMap.has(crew.id)) continue
    summaryMap.set(crew.id, {
      crewId: crew.id,
      crewName: crew.name,
      sortOrder: crew.sort_order,
      slotLabel: '—',
      workDays: 0,
      expectedPersonDays: 0,
      presentPersonDays: 0,
      vacancyPersonDays: 0,
      dayCount: 0,
      nightCount: 0,
    })
  }

  const crewSummaries: SettlementCrewSummary[] = [...summaryMap.values()]
    .map(({ dayCount: _d, nightCount: _n, ...rest }) => rest)
    .sort(
      (a, b) =>
        a.sortOrder - b.sortOrder || a.crewName.localeCompare(b.crewName, 'ko'),
    )

  const expectedPersonDays = shiftRows.reduce((s, r) => s + r.expected, 0)
  const presentPersonDays = shiftRows.reduce((s, r) => s + r.present, 0)
  const vacancyPersonDays = shiftRows.reduce((s, r) => s + r.vacancy, 0)
  const vacancyShifts = shiftRows.filter((r) => r.vacancy > 0)

  return {
    data: {
      monthStartYmd,
      monthEndYmd,
      year,
      month,
      expectedPersonDays,
      presentPersonDays,
      vacancyPersonDays,
      shiftSlotCount: shiftRows.length,
      vacancyShiftCount: vacancyShifts.length,
      crewSummaries,
      vacancyShifts,
    },
    error: null,
  }
}

export function shortCrewLabel(crewName: string): string {
  // "A조" → "A"; fall back to full name
  const m = crewName.match(/^([A-Za-z0-9]+)/)
  return m?.[1] ?? crewName
}

export function formatVacancyDate(ymd: string): string {
  return formatYmdKoShort(ymd)
}

export async function buildSettlementXlsx(opts: {
  settlement: MonthlySettlement
  unitPrice: number | null
}): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'HYUNDAI MOVEX Factory Attendance'
  workbook.created = new Date()

  const { settlement: s, unitPrice } = opts
  const deduction =
    unitPrice != null ? s.vacancyPersonDays * unitPrice : null

  const summary = workbook.addWorksheet('월 정산 요약')
  summary.addRow(['월 정산', `${s.year}년 ${s.month}월`])
  summary.addRow(['시간대', 'America/Chicago'])
  summary.addRow(['기간 (CT)', `${s.monthStartYmd} → ${s.monthEndYmd}`])
  summary.addRow(['정원 인일', s.expectedPersonDays])
  summary.addRow(['실출근 인일', s.presentPersonDays])
  summary.addRow(['결원 인일', s.vacancyPersonDays])
  summary.addRow([
    '교대 슬롯',
    `${s.shiftSlotCount}개 중 ${s.vacancyShiftCount}개에서 결원`,
  ])
  summary.addRow([
    '1인일 단가',
    unitPrice == null ? '(미입력)' : unitPrice,
  ])
  summary.addRow([
    '공제 산정',
    deduction == null
      ? `${s.vacancyPersonDays} × 1인일 단가`
      : deduction,
  ])
  summary.addRow([])
  summary.addRow(['조', '구분', '근무일수', '정원 인일', '실출근', '결원'])
  for (const c of s.crewSummaries) {
    summary.addRow([
      c.crewName,
      c.slotLabel,
      c.workDays,
      c.expectedPersonDays,
      c.presentPersonDays,
      c.vacancyPersonDays,
    ])
  }

  const vac = workbook.addWorksheet('결원 발생 교대')
  vac.addRow([
    '날짜',
    '조',
    '구분',
    '정원',
    '실출근',
    '결원',
    '사유',
    '상태',
  ])
  for (const row of s.vacancyShifts) {
    vac.addRow([
      formatVacancyDate(row.workDate),
      shortCrewLabel(row.crewName),
      row.slotLabel,
      row.expected,
      row.present,
      row.vacancy,
      row.reason,
      row.status,
    ])
  }

  const buffer = await workbook.xlsx.writeBuffer()
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

/** Display helpers for capacity footnote like "31일 × 4명 × 주·야 2교대". */
export function capacityFootnote(s: MonthlySettlement): string {
  const days = parseYmd(s.monthEndYmd).d
  return `${days}일 × ${SETTLEMENT_EXPECTED_HEADCOUNT}명 기준 · 스케줄된 주·야 교대 ${s.shiftSlotCount}슬롯`
}

export function presentFootnote(s: MonthlySettlement): string {
  if (s.shiftSlotCount === 0) return '스케줄된 교대 없음'
  return `교대 슬롯 ${s.shiftSlotCount}개 중 ${s.vacancyShiftCount}개에서 결원`
}
