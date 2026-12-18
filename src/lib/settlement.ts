import { supabase } from './supabase'
import {
  factoryClosedDatesFromAssignments,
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

export type SettlementVacancyStatus = '산정' | '판정 필요' | '확정'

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
  /** Names of roster members credited present on this vendor slot. */
  presentNames: string[]
  /** Display helper: joined names, or `-` when nobody was credited. */
  dutyLabel: string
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

export interface SettlementEmployeeDays {
  employeeId: string
  employeeName: string
  crewName: string
  /** Credited person-days: one per scheduled slot classified present. */
  workDays: number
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
  /** CT dates marked 공장휴무. Those dates leave capacity and vacancy. */
  factoryClosedDayCount: number
  crewSummaries: SettlementCrewSummary[]
  employeeDays: SettlementEmployeeDays[]
  vacancyShifts: SettlementShiftRow[]
}

type MembershipSpan = {
  employee_id: string
  crew_id: string
  valid_from: string
  valid_to: string | null
  full_name: string
}

export type SettlementPunchPair = {
  clockInIso: string
  clockOutIso: string | null
  hours: number | null
}

type PunchPair = SettlementPunchPair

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
 * Settlement 실출근 is evaluated only for a crew's scheduled 주간/야간 slot
 * on an open factory date. 휴일, 공장휴무, and 배정 없음 punches (계획 외 출근)
 * are not scored on that crew shift.
 */
export function settlementEvaluatesCrewSlot(
  slot: ShiftSlot | null,
  factoryClosed: boolean,
): slot is 'day' | 'night' {
  if (factoryClosed) return false
  return slot === 'day' || slot === 'night'
}

/**
 * Classify a rostered member for one scheduled day/night shift.
 * - present: clock-in inside the padded shift window, and not early leave
 * - earlyLeave: clock-in in window + closed pair under SETTLEMENT_MIN_PRESENT_HOURS
 * - absent: no clock-in in the shift window
 */
export function classifyMemberForShift(
  pairs: SettlementPunchPair[],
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
  earlyLeaveCount: number,
  closed: boolean,
): SettlementVacancyStatus {
  if (closed) return '확정'
  if (earlyLeaveCount > 0) return '판정 필요'
  return '산정'
}

/** Join credited duty names; `-` when nobody was credited on the slot. */
export function formatDutyNames(names: string[]): string {
  const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))]
  if (unique.length === 0) return '-'
  unique.sort((a, b) => a.localeCompare(b, 'ko'))
  return unique.join(', ')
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

export function formatDollars(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount)
}

/** Calendar days in the CT month containing `ymd`. */
export function settlementCalendarDays(ymd: string): number {
  return parseYmd(endOfMonthYmd(ymd)).d
}

/**
 * Month capacity (월 정원 인일): open calendar days × day+night × headcount.
 * A 공장휴무 date removes that date's day and night slots. A crew 휴일 does not.
 */
export function settlementMonthCapacityPersonDays(
  ymd: string,
  factoryClosedDayCount = 0,
): number {
  const openDays = Math.max(
    0,
    settlementCalendarDays(ymd) - Math.max(0, factoryClosedDayCount),
  )
  return openDays * 2 * SETTLEMENT_EXPECTED_HEADCOUNT
}

function eachYmdInMonth(monthStartYmd: string): string[] {
  const end = endOfMonthYmd(monthStartYmd)
  const out: string[] = []
  for (let ymd = monthStartYmd; ymd <= end; ymd = addDaysYmd(ymd, 1)) {
    out.push(ymd)
  }
  return out
}

function dateSlotKey(workDate: string, slot: 'day' | 'night'): string {
  return `${workDate}|${slot}`
}

/**
 * Build monthly vendor settlement from shift_assignments + attendance_events.
 *
 * 월 정원 인일 is calendar-based: open days × 2 (주간+야간) × 4.
 * 공장휴무 dates are excluded from capacity, 실출근, and 결원.
 * A normal 휴일 for one crew does not close the factory.
 * 실출근 is still schedule + attendance. Unscheduled open day/night
 * shifts count as full 결원 so month 결원 = 정원 − 실출근.
 */
export async function buildMonthlySettlement(
  monthYmd: string,
  opts?: { closed?: boolean },
): Promise<{ data: MonthlySettlement | null; error: string | null }> {
  const monthStartYmd = startOfMonthYmd(monthYmd)
  const monthEndYmd = endOfMonthYmd(monthStartYmd)
  const closed = opts?.closed ?? isSettlementMonthClosed(monthStartYmd)
  const { y: year, m: month } = parseYmd(monthStartYmd)
  const calendarDays = settlementCalendarDays(monthStartYmd)

  const [crewsRes, asgRes] = await Promise.all([
    listActiveCrews(),
    listShiftAssignmentsInRange(monthStartYmd, monthEndYmd),
  ])
  if (crewsRes.error) return { data: null, error: crewsRes.error }
  if (asgRes.error) return { data: null, error: asgRes.error }

  const crews = crewsRes.data
  const crewById = new Map(crews.map((c) => [c.id, c]))
  const factoryClosedDates = factoryClosedDatesFromAssignments(asgRes.data)
  const factoryClosedDayCount = [...factoryClosedDates].filter(
    (d) => d >= monthStartYmd && d <= monthEndYmd,
  ).length

  const working = asgRes.data.filter(
    (a): a is typeof a & { slot: 'day' | 'night' } =>
      settlementEvaluatesCrewSlot(a.slot, factoryClosedDates.has(a.work_date)),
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

  // Employee-day table is the coded crew roster only. Active accounts with no
  // crew membership (no roster code / unassigned test accounts) stay off it.
  const employeeIds = [...new Set(memberships.map((m) => m.employee_id))]
  const employeeDayMap = new Map<
    string,
    SettlementEmployeeDays & { crewNames: Set<string> }
  >()
  for (const m of memberships) {
    const existing = employeeDayMap.get(m.employee_id) ?? {
      employeeId: m.employee_id,
      employeeName: m.full_name,
      crewName: '—',
      workDays: 0,
      crewNames: new Set<string>(),
    }
    const crewName = crewById.get(m.crew_id)?.name
    if (crewName) existing.crewNames.add(crewName)
    employeeDayMap.set(m.employee_id, existing)
  }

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

  /** Per crew×date scheduled evaluations (조별 요약 basis). */
  const scheduledCrewRows: SettlementShiftRow[] = []
  /** Calendar day×slot → scheduled crew rows for that vendor capacity slot. */
  const scheduledByDateSlot = new Map<string, SettlementShiftRow[]>()

  for (const asg of working) {
    const crew = crewById.get(asg.crew_id)
    if (!crew) continue
    const window = shiftWindowIso(asg.work_date, asg.slot)
    if (!window) continue

    const roster = membersOnDate(memberships, asg.crew_id, asg.work_date)
    let presentRaw = 0
    let earlyLeaveCount = 0
    let absentCount = 0
    const presentNames: string[] = []

    for (const member of roster) {
      const pairs = pairsByEmployee.get(member.employee_id) ?? []
      const kind = classifyMemberForShift(pairs, window)
      if (kind === 'present') {
        presentRaw += 1
        presentNames.push(member.full_name)
        const emp = employeeDayMap.get(member.employee_id)
        if (emp) emp.workDays += 1
      } else if (kind === 'earlyLeave') earlyLeaveCount += 1
      else absentCount += 1
    }

    // Headcount credit toward the 4-person vendor slot (조퇴 does not fill).
    const present = Math.min(presentRaw, SETTLEMENT_EXPECTED_HEADCOUNT)
    const vacancy = Math.max(0, SETTLEMENT_EXPECTED_HEADCOUNT - present)

    // When roster is short of 4, remaining vacancy beyond 결근/조퇴 is still 결원.
    const accountedShort = absentCount + earlyLeaveCount
    const structuralShort = Math.max(0, vacancy - accountedShort)
    const reasonAbsent = absentCount + structuralShort

    const row: SettlementShiftRow = {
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
      status: vacancyStatus(earlyLeaveCount, closed),
      presentNames,
      dutyLabel: formatDutyNames(presentNames),
    }
    scheduledCrewRows.push(row)
    const key = dateSlotKey(asg.work_date, asg.slot)
    const list = scheduledByDateSlot.get(key) ?? []
    list.push(row)
    scheduledByDateSlot.set(key, list)
  }

  scheduledCrewRows.sort((a, b) => {
    const d = a.workDate.localeCompare(b.workDate)
    if (d !== 0) return d
    return a.crewName.localeCompare(b.crewName, 'ko')
  })

  /** One vendor capacity row per calendar day × 주간/야간 (정원 basis). */
  const capacityRows: SettlementShiftRow[] = []
  for (const workDate of eachYmdInMonth(monthStartYmd)) {
    if (factoryClosedDates.has(workDate)) continue
    for (const slot of ['day', 'night'] as const) {
      const scheduled = scheduledByDateSlot.get(dateSlotKey(workDate, slot)) ?? []
      if (scheduled.length === 0) {
        capacityRows.push({
          workDate,
          crewId: '',
          crewName: '—',
          slot,
          slotLabel: slotLabel(slot),
          expected: SETTLEMENT_EXPECTED_HEADCOUNT,
          present: 0,
          vacancy: SETTLEMENT_EXPECTED_HEADCOUNT,
          absentCount: SETTLEMENT_EXPECTED_HEADCOUNT,
          earlyLeaveCount: 0,
          reason: '스케줄 없음',
          status: closed ? '확정' : '산정',
          presentNames: [],
          dutyLabel: formatDutyNames([]),
        })
        continue
      }
      if (scheduled.length === 1) {
        capacityRows.push(scheduled[0])
        continue
      }
      // Rare: multiple crews painted the same day×slot — one vendor slot of 4.
      scheduled.sort((a, b) => a.crewName.localeCompare(b.crewName, 'ko'))
      const present = Math.min(
        SETTLEMENT_EXPECTED_HEADCOUNT,
        scheduled.reduce((s, r) => s + r.present, 0),
      )
      const vacancy = Math.max(0, SETTLEMENT_EXPECTED_HEADCOUNT - present)
      const earlyLeaveCount = scheduled.reduce(
        (s, r) => s + r.earlyLeaveCount,
        0,
      )
      const absentCount = Math.max(0, vacancy - earlyLeaveCount)
      const presentNames = scheduled.flatMap((r) => r.presentNames)
      capacityRows.push({
        workDate,
        crewId: scheduled[0].crewId,
        crewName: scheduled.map((r) => r.crewName).join(' · '),
        slot,
        slotLabel: slotLabel(slot),
        expected: SETTLEMENT_EXPECTED_HEADCOUNT,
        present,
        vacancy,
        absentCount,
        earlyLeaveCount,
        reason: reasonText(absentCount, earlyLeaveCount),
        status: vacancyStatus(earlyLeaveCount, closed),
        presentNames,
        dutyLabel: formatDutyNames(presentNames),
      })
    }
  }

  const summaryMap = new Map<
    string,
    SettlementCrewSummary & { dayCount: number; nightCount: number }
  >()

  for (const row of scheduledCrewRows) {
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

  const employeeDays: SettlementEmployeeDays[] = [...employeeDayMap.values()]
    .filter((row) => row.crewNames.size > 0)
    .map(({ crewNames, ...rest }) => ({
      ...rest,
      crewName: [...crewNames].sort((a, b) => a.localeCompare(b, 'ko')).join(' · '),
    }))
    .sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'ko'))

  const expectedPersonDays = settlementMonthCapacityPersonDays(
    monthStartYmd,
    factoryClosedDayCount,
  )
  const presentPersonDays = capacityRows.reduce((s, r) => s + r.present, 0)
  const vacancyPersonDays = capacityRows.reduce((s, r) => s + r.vacancy, 0)
  const vacancyShifts = capacityRows.filter((r) => r.vacancy > 0)
  const shiftSlotCount = (calendarDays - factoryClosedDayCount) * 2

  return {
    data: {
      monthStartYmd,
      monthEndYmd,
      year,
      month,
      expectedPersonDays,
      presentPersonDays,
      vacancyPersonDays,
      shiftSlotCount,
      vacancyShiftCount: vacancyShifts.length,
      factoryClosedDayCount,
      crewSummaries,
      employeeDays,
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

/** Download / sheet title for monthly vendor settlement Excel */
export const SETTLEMENT_XLSX_TITLE = 'HKTP2 CS 월간정산'

export function settlementXlsxFilename(monthStartYmd: string): string {
  return `${SETTLEMENT_XLSX_TITLE}_${monthStartYmd.slice(0, 7)}.xlsx`
}

export async function buildSettlementXlsx(opts: {
  settlement: MonthlySettlement
  unitPrice: number | null
}): Promise<Blob> {
  const {
    addBrandBanner,
    autofitColumns,
    EXCEL_BRAND_BLUE,
    EXCEL_HEADER_FONT,
    styleDataCell,
    styleHeaderRow,
    styleMetricRow,
  } = await import('./exportWorkbook')
  const ExcelJS = (await import('exceljs')).default
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'HYUNDAI MOVEX Factory Attendance'
  workbook.title = SETTLEMENT_XLSX_TITLE
  workbook.created = new Date()

  const { settlement: s, unitPrice } = opts
  const deduction =
    unitPrice != null ? s.vacancyPersonDays * unitPrice : null
  const periodLabel = `${s.year}년 ${s.month}월`
  const bannerOpts = {
    fromYmd: s.monthStartYmd,
    toYmd: s.monthEndYmd,
    title: `${SETTLEMENT_XLSX_TITLE} · ${periodLabel}`,
    includeTimezone: false,
  }

  // --- Summary sheet ---
  const summary = workbook.addWorksheet('월간정산 요약', {
    views: [{ state: 'frozen', ySplit: 13 }],
  })
  await addBrandBanner(workbook, summary, { ...bannerOpts, mergeCols: 6 })

  const metrics: Array<[string, string | number]> = [
    ['대상 월', periodLabel],
    ['정원 인일', s.expectedPersonDays],
    ['실출근 인일', s.presentPersonDays],
    ['결원 인일', s.vacancyPersonDays],
    [
      '교대 슬롯',
      `${s.shiftSlotCount}개 중 ${s.vacancyShiftCount}개에서 결원`,
    ],
    ['1인일 단가', unitPrice == null ? '(미입력)' : unitPrice],
    [
      '공제 산정',
      deduction == null
        ? `${s.vacancyPersonDays} × 1인일 단가`
        : deduction,
    ],
  ]
  metrics.forEach(([label, value], idx) => {
    styleMetricRow(summary.getRow(5 + idx), label, value)
  })

  const crewHeaders = ['조', '구분', '근무일수', '정원 인일', '실출근', '결원']
  const crewHeaderRow = summary.getRow(13)
  crewHeaders.forEach((h, i) => {
    crewHeaderRow.getCell(i + 1).value = h
  })
  styleHeaderRow(crewHeaderRow, crewHeaders.length)

  s.crewSummaries.forEach((c, idx) => {
    const row = summary.getRow(14 + idx)
    const zebra = idx % 2 === 1
    const values: (string | number)[] = [
      c.crewName,
      c.slotLabel,
      c.workDays,
      c.expectedPersonDays,
      c.presentPersonDays,
      c.vacancyPersonDays,
    ]
    const aligns: Array<'left' | 'center' | 'right'> = [
      'left',
      'center',
      'center',
      'right',
      'right',
      'right',
    ]
    values.forEach((v, i) => {
      const cell = row.getCell(i + 1)
      cell.value = v
      styleDataCell(cell, { align: aligns[i]!, zebra })
    })
    row.height = 18
  })

  autofitColumns(summary, 10, 28)
  summary.getColumn(1).width = 16
  summary.getColumn(2).width = 36

  // Employee credited work days live on the summary sheet (same roster filter).
  const empTitleRowIdx = 14 + s.crewSummaries.length + 1
  const empTitleRow = summary.getRow(empTitleRowIdx)
  empTitleRow.getCell(1).value = '직원별 근무일수'
  empTitleRow.getCell(1).font = {
    name: EXCEL_HEADER_FONT,
    bold: true,
    size: 12,
    color: { argb: `FF${EXCEL_BRAND_BLUE}` },
  }
  empTitleRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' }
  empTitleRow.height = 20

  const empHeaders = ['직원', '조', '근무일수']
  const empHeaderRowIdx = empTitleRowIdx + 1
  const empHeaderRow = summary.getRow(empHeaderRowIdx)
  empHeaders.forEach((h, i) => {
    empHeaderRow.getCell(i + 1).value = h
  })
  styleHeaderRow(empHeaderRow, empHeaders.length)

  s.employeeDays.forEach((e, idx) => {
    const row = summary.getRow(empHeaderRowIdx + 1 + idx)
    const zebra = idx % 2 === 1
    const values: (string | number)[] = [e.employeeName, e.crewName, e.workDays]
    const aligns: Array<'left' | 'center' | 'right'> = ['left', 'center', 'center']
    values.forEach((v, i) => {
      const cell = row.getCell(i + 1)
      cell.value = v
      styleDataCell(cell, { align: aligns[i]!, zebra })
    })
    row.height = 18
  })

  const longestEmpName = s.employeeDays.reduce(
    (max, e) => Math.max(max, e.employeeName.length),
    '직원'.length,
  )
  summary.getColumn(1).width = Math.max(16, Math.min(36, longestEmpName + 2))
  summary.getColumn(3).width = Math.max(summary.getColumn(3).width ?? 10, 12)

  // --- Vacancy shifts sheet ---
  const vac = workbook.addWorksheet('결원 발생 교대', {
    views: [{ state: 'frozen', ySplit: 5 }],
  })
  await addBrandBanner(workbook, vac, { ...bannerOpts, mergeCols: 8 })

  const vacHeaders = [
    '날짜',
    '조',
    '구분',
    '정원',
    '실출근',
    '결원',
    '사유',
    '출근자',
  ]
  const vacHeaderRow = vac.getRow(5)
  vacHeaders.forEach((h, i) => {
    vacHeaderRow.getCell(i + 1).value = h
  })
  styleHeaderRow(vacHeaderRow, vacHeaders.length)

  s.vacancyShifts.forEach((r, idx) => {
    const row = vac.getRow(6 + idx)
    const zebra = idx % 2 === 1
    const values: (string | number)[] = [
      formatVacancyDate(r.workDate),
      shortCrewLabel(r.crewName),
      r.slotLabel,
      r.expected,
      r.present,
      r.vacancy,
      r.reason,
      r.dutyLabel,
    ]
    const aligns: Array<'left' | 'center' | 'right'> = [
      'center',
      'center',
      'center',
      'center',
      'center',
      'center',
      'left',
      'left',
    ]
    values.forEach((v, i) => {
      const cell = row.getCell(i + 1)
      cell.value = v
      styleDataCell(cell, { align: aligns[i]!, zebra })
    })
    row.height = 18
  })

  autofitColumns(vac, 8, 36)
  vac.getColumn(1).width = 14
  vac.getColumn(7).width = 22
  vac.getColumn(8).width = 36

  const buffer = await workbook.xlsx.writeBuffer()
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

/** Display helper matching sample: "31일 × 4명 × 주·야 2교대". */
export function capacityFootnote(s: MonthlySettlement): string {
  const days = settlementCalendarDays(s.monthStartYmd)
  const closed = s.factoryClosedDayCount ?? 0
  if (closed <= 0) {
    return `${days}일 × ${SETTLEMENT_EXPECTED_HEADCOUNT}명 × 주·야 2교대`
  }
  const openDays = Math.max(0, days - closed)
  return `${openDays}일 × ${SETTLEMENT_EXPECTED_HEADCOUNT}명 × 주·야 2교대 (공장휴무 ${closed}일 제외)`
}

export function presentFootnote(s: MonthlySettlement): string {
  if (s.shiftSlotCount === 0) return '교대 슬롯 없음'
  return `교대 슬롯 ${s.shiftSlotCount}개 중 ${s.vacancyShiftCount}개에서 결원`
}
