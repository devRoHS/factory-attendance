import { supabase } from './supabase'
import {
  isLateClockIn,
  recordDeskPunch,
  shiftWindowIso,
} from './attendance'
import {
  factoryClosedDatesFromAssignments,
  listActiveCrews,
  listShiftAssignmentsInRange,
  slotHoursLabel,
} from './schedule'
import { matchCrewLetter } from './rotation'
import { SETTLEMENT_MIN_PRESENT_HOURS } from './settlement'
import {
  addDaysYmd,
  chicagoDayBoundsIso,
  chicagoHourFromIso,
  chicagoLocalToIso,
  chicagoTodayYmd,
  endOfMonthYmd,
  formatChicagoHm,
  hoursBetween,
  parseYmd,
  startOfMonthYmd,
} from './time'
import type { AttendanceMethod, Crew, ShiftSlot } from '../types/database'

export const RECORDS_HEADCOUNT = 4

export type RecordIssue = 'missing_out' | 'missing_in' | 'unscheduled'

export type MonthCellKind =
  | 'present'
  | 'late'
  | 'absent'
  | 'missing'
  | 'early'
  | 'extra'
  | 'planned'
  | 'empty'

export interface RecordPunchEvent {
  id: string
  employee_id: string
  event_type: 'in' | 'out'
  recorded_at: string
  method: AttendanceMethod
  admin_note: string | null
}

export interface RecordsRow {
  key: string
  workDate: string
  employeeId: string
  employeeName: string
  crewId: string | null
  crewName: string
  slot: ShiftSlot | null
  plannedLabel: string
  clockInIso: string | null
  clockOutIso: string | null
  clockInHm: string | null
  clockOutHm: string | null
  /** First/primary issue. Combined rows keep `unscheduled` here and list both in `issues`. */
  issue: RecordIssue | null
  issues: RecordIssue[]
  issueLabel: string | null
  cell: MonthCellKind
  needsAction: boolean
}

export interface RecordsHistoryRow {
  id: string
  recordedAt: string
  employeeName: string
  eventType: 'in' | 'out'
  method: AttendanceMethod
  note: string | null
}

export interface RecordsMonthPerson {
  employeeId: string
  employeeName: string
  crewId: string
  crewName: string
  support: boolean
  cells: { workDate: string; cell: MonthCellKind; label: string }[]
  presentDays: number
  plannedDays: number
}

export interface RecordsCrewGroup {
  crewId: string
  crewName: string
  slotLabel: string
  people: RecordsMonthPerson[]
}

export interface RecordsHeadcountDay {
  workDate: string
  dayCount: number | null
  nightCount: number | null
  dayShort: boolean
  nightShort: boolean
}

export interface RecordsMonth {
  monthStartYmd: string
  monthEndYmd: string
  year: number
  month: number
  asOfYmd: string
  crews: Crew[]
  rows: RecordsRow[]
  actionRows: RecordsRow[]
  history: RecordsHistoryRow[]
  groups: RecordsCrewGroup[]
  dates: string[]
  headcount: RecordsHeadcountDay[]
  employees: { id: string; fullName: string; crewId: string | null }[]
}

type MembershipSpan = {
  employee_id: string
  crew_id: string
  valid_from: string
  valid_to: string | null
  full_name: string
}

function embedOne<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null
  return Array.isArray(value) ? (value[0] ?? null) : value
}

export function crewJoLabel(crewName: string): string {
  const letter = matchCrewLetter(crewName)
  return letter ? `${letter}조` : crewName
}

export function monthCellLabel(cell: MonthCellKind): string {
  switch (cell) {
    case 'present':
      return '출'
    case 'late':
      return '지'
    case 'absent':
      return '결'
    case 'missing':
      return '누'
    case 'early':
      return '조'
    case 'extra':
      return '추'
    case 'planned':
      return '예'
    case 'empty':
      return ''
  }
}

export function issueLabel(issue: RecordIssue): string {
  if (issue === 'missing_out') return '퇴근 누락'
  if (issue === 'missing_in') return '출근 누락'
  return '계획 외 출근'
}

export function issueLabels(issues: RecordIssue[]): string | null {
  if (issues.length === 0) return null
  return issues.map(issueLabel).join(' ')
}

export function rowHasIssue(
  row: { issues: RecordIssue[] },
  issue: RecordIssue,
): boolean {
  return row.issues.includes(issue)
}

export function rowNeedsPunchCorrection(row: { issues: RecordIssue[] }): boolean {
  return rowHasIssue(row, 'missing_in') || rowHasIssue(row, 'missing_out')
}

/**
 * 처리 필요 / month-close banner. 계획 외 출근 alone is a label, not work
 * that must be processed. Missing clock-in or clock-out still needs action,
 * including when the same row is also 계획 외 출근.
 */
export function rowNeedsRecordsAction(row: { issues: RecordIssue[] }): boolean {
  return rowNeedsPunchCorrection(row)
}

/** Banner for rows that still need a missing punch filled before month close. */
export function recordsActionBanner(month: number, actionCount: number): string | null {
  if (actionCount <= 0) return null
  return (
    `${month}월 마감 전에 처리할 기록이 ${actionCount}건 있습니다. ` +
    '배정된 근무에 출근 기록이 없으면 정산에서 결원으로 계산됩니다. ' +
    '출근만 있고 퇴근이 없으면 실출근으로 봅니다.'
  )
}

/**
 * Off / closed / unassigned punch-matching window.
 * Evening clock-in (>= 17:00) may close before 07:00 next morning.
 * Daytime punches stay on the CT calendar day.
 */
export function unscheduledWindowEndIso(
  workDate: string,
  clockInIso: string | null,
): string {
  if (clockInIso && chicagoHourFromIso(clockInIso) >= 17) {
    return chicagoLocalToIso(addDaysYmd(workDate, 1), 7, 0, 0)
  }
  return chicagoLocalToIso(addDaysYmd(workDate, 1), 0, 0, 0)
}

function eachYmd(fromYmd: string, toYmd: string): string[] {
  const out: string[] = []
  for (let ymd = fromYmd; ymd <= toYmd; ymd = addDaysYmd(ymd, 1)) out.push(ymd)
  return out
}

function membershipOnDate(
  memberships: MembershipSpan[],
  employeeId: string,
  ymd: string,
): MembershipSpan | null {
  const hits = memberships.filter(
    (m) =>
      m.employee_id === employeeId &&
      m.valid_from <= ymd &&
      (m.valid_to == null || m.valid_to >= ymd),
  )
  hits.sort((a, b) => b.valid_from.localeCompare(a.valid_from))
  return hits[0] ?? null
}

/** First in and the following out inside a shift window. An out with no in is kept. */
export function punchesInWindow(eventsAsc: RecordPunchEvent[]): {
  clockIn: RecordPunchEvent | null
  clockOut: RecordPunchEvent | null
} {
  let clockIn: RecordPunchEvent | null = null
  let clockOut: RecordPunchEvent | null = null
  for (const ev of eventsAsc) {
    if (ev.event_type === 'in') {
      if (!clockIn) clockIn = ev
      continue
    }
    if (!clockOut) clockOut = ev
  }
  return { clockIn, clockOut }
}

/**
 * Clock-in inside the shift window, plus the next clock-out after it.
 * A late clock-out can fall after the padded window and still close the pair.
 * An out that closes an earlier clock-in is not treated as this shift's punch.
 */
export function selectShiftPunches(
  eventsAsc: RecordPunchEvent[],
  windowStartIso: string,
  windowEndIso: string,
  clockOutBeforeIso = windowEndIso,
): { clockIn: RecordPunchEvent | null; clockOut: RecordPunchEvent | null } {
  const clockIn =
    eventsAsc.find(
      (ev) =>
        ev.event_type === 'in' &&
        ev.recorded_at >= windowStartIso &&
        ev.recorded_at < windowEndIso,
    ) ?? null
  if (clockIn) {
    const clockOut =
      eventsAsc.find(
        (ev) =>
          ev.event_type === 'out' &&
          ev.recorded_at > clockIn.recorded_at &&
          ev.recorded_at < clockOutBeforeIso,
      ) ?? null
    return { clockIn, clockOut }
  }

  const orphanOut =
    eventsAsc.find((ev) => {
      if (ev.event_type !== 'out') return false
      if (ev.recorded_at < windowStartIso || ev.recorded_at >= windowEndIso) return false
      return !closesEarlierClockIn(eventsAsc, ev, windowStartIso)
    }) ?? null
  return { clockIn: null, clockOut: orphanOut }
}

/** True when this clock-out closes a clock-in that started before the window. */
function closesEarlierClockIn(
  eventsAsc: RecordPunchEvent[],
  out: RecordPunchEvent,
  windowStartIso: string,
): boolean {
  const priorIn = [...eventsAsc]
    .reverse()
    .find((prev) => prev.event_type === 'in' && prev.recorded_at < out.recorded_at)
  if (!priorIn || priorIn.recorded_at >= windowStartIso) return false
  const closedEarlier = eventsAsc.some(
    (ev) =>
      ev.event_type === 'out' &&
      ev.recorded_at > priorIn.recorded_at &&
      ev.recorded_at < out.recorded_at,
  )
  return !closedEarlier
}

export function classifyRecordsShift(opts: {
  slot: ShiftSlot | null
  workDate: string
  todayYmd: string
  nowIso: string
  clockInIso: string | null
  clockOutIso: string | null
}): { cell: MonthCellKind; issue: RecordIssue | null; issues: RecordIssue[] } {
  const working = opts.slot === 'day' || opts.slot === 'night'
  const hasPunch = Boolean(opts.clockInIso || opts.clockOutIso)
  const result = (
    cell: MonthCellKind,
    issue: RecordIssue | null,
    extraIssues: RecordIssue[] = [],
  ): { cell: MonthCellKind; issue: RecordIssue | null; issues: RecordIssue[] } => ({
    cell,
    issue,
    issues: issue ? [issue, ...extraIssues] : extraIssues,
  })

  if (!working) {
    if (!hasPunch) return result('empty', null)
    const missingOutAfterWindow =
      Boolean(opts.clockInIso) &&
      !opts.clockOutIso &&
      opts.nowIso >= unscheduledWindowEndIso(opts.workDate, opts.clockInIso)
    if (missingOutAfterWindow) {
      return result('extra', 'unscheduled', ['missing_out'])
    }
    return result('extra', 'unscheduled')
  }

  const window = shiftWindowIso(opts.workDate, opts.slot!)
  const windowEnded = window ? opts.nowIso >= window.endIso : opts.workDate < opts.todayYmd

  if (!opts.clockInIso && !opts.clockOutIso) {
    if (!windowEnded) return result('planned', null)
    return result('absent', null)
  }

  if (opts.clockInIso && !opts.clockOutIso) {
    if (!windowEnded) {
      const late = isLateClockIn(opts.clockInIso, opts.slot, opts.workDate)
      return result(late ? 'late' : 'present', null)
    }
    return result('missing', 'missing_out')
  }

  if (!opts.clockInIso && opts.clockOutIso) {
    return result('missing', 'missing_in')
  }

  const hours = hoursBetween(opts.clockInIso!, opts.clockOutIso!)
  if (hours < SETTLEMENT_MIN_PRESENT_HOURS) {
    return result('early', null)
  }
  if (isLateClockIn(opts.clockInIso!, opts.slot, opts.workDate)) {
    return result('late', null)
  }
  return result('present', null)
}

function plannedLabel(slot: ShiftSlot | null): string {
  if (slot === 'day' || slot === 'night') {
    return slotHoursLabel(slot).replace(' – ', '–')
  }
  if (slot === 'off') return '휴일'
  if (slot === 'closed') return '공장휴무'
  return '배정 없음'
}

function predominantSlot(
  crewId: string,
  dates: string[],
  slotByCrewDate: Map<string, ShiftSlot>,
): string {
  let day = 0
  let night = 0
  for (const ymd of dates) {
    const slot = slotByCrewDate.get(`${crewId}|${ymd}`)
    if (slot === 'day') day += 1
    if (slot === 'night') night += 1
  }
  if (day === 0 && night === 0) return '배정 없음'
  if (night > day) return '야간'
  return '주간'
}

export async function loadRecordsMonth(
  monthYmd: string,
  nowIso = new Date().toISOString(),
): Promise<{ data: RecordsMonth | null; error: string | null }> {
  const monthStartYmd = startOfMonthYmd(monthYmd)
  const monthEndYmd = endOfMonthYmd(monthStartYmd)
  const todayYmd = chicagoTodayYmd()
  const { y: year, m: month } = parseYmd(monthStartYmd)
  const dates = eachYmd(monthStartYmd, monthEndYmd)
  const asOfYmd =
    todayYmd < monthStartYmd
      ? monthStartYmd
      : todayYmd > monthEndYmd
        ? monthEndYmd
        : todayYmd

  const [crewsRes, asgRes] = await Promise.all([
    listActiveCrews(),
    // Previous day covers a night shift that started before the month.
    listShiftAssignmentsInRange(addDaysYmd(monthStartYmd, -1), monthEndYmd),
  ])
  if (crewsRes.error) return { data: null, error: crewsRes.error }
  if (asgRes.error) return { data: null, error: asgRes.error }

  const crews = crewsRes.data
  const crewById = new Map(crews.map((c) => [c.id, c]))
  const slotByCrewDate = new Map<string, ShiftSlot>()
  for (const row of asgRes.data) {
    slotByCrewDate.set(`${row.crew_id}|${row.work_date}`, row.slot)
  }
  const closedDates = factoryClosedDatesFromAssignments(asgRes.data)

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
  const nameById = new Map<string, string>()
  for (const m of memberships) nameById.set(m.employee_id, m.full_name)

  const { startIso } = chicagoDayBoundsIso(addDaysYmd(monthStartYmd, -1))
  const endExclusiveIso = chicagoLocalToIso(addDaysYmd(monthEndYmd, 2), 0, 0, 0)

  const eventsByEmployee = new Map<string, RecordPunchEvent[]>()
  const historyEvents: (RecordPunchEvent & { employeeName: string })[] = []

  if (employeeIds.length > 0) {
    const { data: evRows, error: evError } = await supabase
      .from('attendance_events')
      .select('id, employee_id, event_type, recorded_at, method, admin_note')
      .in('employee_id', employeeIds)
      .gte('recorded_at', startIso)
      .lt('recorded_at', endExclusiveIso)
      .order('recorded_at', { ascending: true })

    if (evError) return { data: null, error: evError.message }

    for (const ev of (evRows ?? []) as RecordPunchEvent[]) {
      const list = eventsByEmployee.get(ev.employee_id) ?? []
      list.push(ev)
      eventsByEmployee.set(ev.employee_id, list)
    }
  }

  const rows: RecordsRow[] = []

  for (const employeeId of employeeIds) {
    const events = eventsByEmployee.get(employeeId) ?? []
    for (const workDate of dates) {
      const mem = membershipOnDate(memberships, employeeId, workDate)
      if (!mem) continue
      const crew = crewById.get(mem.crew_id)
      const crewName = crew ? crewJoLabel(crew.name) : '—'
      const rawSlot = slotByCrewDate.get(`${mem.crew_id}|${workDate}`) ?? null
      const slot: ShiftSlot | null = closedDates.has(workDate) ? 'closed' : rawSlot

      let clockIn: RecordPunchEvent | null = null
      let clockOut: RecordPunchEvent | null = null
      if (slot === 'day' || slot === 'night') {
        const window = shiftWindowIso(workDate, slot)
        if (window) {
          // Day clock-outs may land after 19:00; stop before the next day window.
          // Night clock-outs may land after 07:00; stop before that evening.
          const clockOutBefore =
            slot === 'day'
              ? chicagoLocalToIso(addDaysYmd(workDate, 1), 5, 0, 0)
              : chicagoLocalToIso(addDaysYmd(workDate, 1), 17, 0, 0)
          const selected = selectShiftPunches(
            events,
            window.startIso,
            window.endIso,
            clockOutBefore,
          )
          clockIn = selected.clockIn
          clockOut = selected.clockOut
        }
      } else {
        // Off / closed / unassigned. A morning clock-out that closes an earlier
        // clock-in stays with that earlier punch, even if membership starts today.
        const dayStart = chicagoLocalToIso(workDate, 0, 0, 0)
        const nextMorning = chicagoLocalToIso(addDaysYmd(workDate, 1), 7, 0, 0)
        const eveningIn = events.find(
          (ev) =>
            ev.event_type === 'in' &&
            ev.recorded_at >= chicagoLocalToIso(workDate, 17, 0, 0) &&
            ev.recorded_at < chicagoLocalToIso(addDaysYmd(workDate, 1), 0, 0, 0),
        )
        if (eveningIn) {
          clockIn = eveningIn
          clockOut =
            events.find(
              (ev) =>
                ev.event_type === 'out' &&
                ev.recorded_at > eveningIn.recorded_at &&
                ev.recorded_at < nextMorning,
            ) ?? null
        } else {
          const dayEnd = chicagoLocalToIso(addDaysYmd(workDate, 1), 0, 0, 0)
          const dayEvents = events.filter((ev) => {
            if (ev.recorded_at < dayStart || ev.recorded_at >= dayEnd) return false
            if (ev.event_type === 'out') {
              const priorIn = [...events]
                .reverse()
                .find((prev) => prev.event_type === 'in' && prev.recorded_at < ev.recorded_at)
              if (priorIn && priorIn.recorded_at < dayStart) return false
            }
            return true
          })
          const selected = punchesInWindow(dayEvents)
          clockIn = selected.clockIn
          clockOut = selected.clockOut
        }
      }
      const classified = classifyRecordsShift({
        slot,
        workDate,
        todayYmd,
        nowIso,
        clockInIso: clockIn?.recorded_at ?? null,
        clockOutIso: clockOut?.recorded_at ?? null,
      })

      const includeRow =
        classified.issues.length > 0 ||
        clockIn != null ||
        clockOut != null ||
        ((slot === 'day' || slot === 'night') && workDate <= asOfYmd)

      if (!includeRow) continue

      rows.push({
        key: `${employeeId}|${workDate}`,
        workDate,
        employeeId,
        employeeName: nameById.get(employeeId) ?? employeeId.slice(0, 8),
        crewId: mem.crew_id,
        crewName,
        slot,
        plannedLabel: plannedLabel(slot),
        clockInIso: clockIn?.recorded_at ?? null,
        clockOutIso: clockOut?.recorded_at ?? null,
        clockInHm: clockIn ? formatChicagoHm(clockIn.recorded_at) : null,
        clockOutHm: clockOut ? formatChicagoHm(clockOut.recorded_at) : null,
        issue: classified.issue,
        issues: classified.issues,
        issueLabel: issueLabels(classified.issues),
        cell: classified.cell,
        needsAction: rowNeedsRecordsAction({ issues: classified.issues }),
      })
    }
  }

  rows.sort((a, b) => {
    const date = a.workDate.localeCompare(b.workDate)
    if (date !== 0) return date
    return a.employeeName.localeCompare(b.employeeName, 'ko')
  })

  const actionRows = rows.filter((r) => r.needsAction)

  for (const employeeId of employeeIds) {
    for (const ev of eventsByEmployee.get(employeeId) ?? []) {
      const ymd = ev.recorded_at
      if (ev.method !== 'manual' && !ev.admin_note) continue
      historyEvents.push({
        ...ev,
        employeeName: nameById.get(employeeId) ?? employeeId.slice(0, 8),
      })
      void ymd
    }
  }

  const historyEndIso = chicagoLocalToIso(addDaysYmd(monthEndYmd, 1), 8, 0, 0)
  const history: RecordsHistoryRow[] = historyEvents
    .filter((ev) => {
      const day = ev.recorded_at
      return day >= chicagoDayBoundsIso(monthStartYmd).startIso && day < historyEndIso
    })
    .sort((a, b) => b.recorded_at.localeCompare(a.recorded_at))
    .map((ev) => ({
      id: ev.id,
      recordedAt: ev.recorded_at,
      employeeName: ev.employeeName,
      eventType: ev.event_type,
      method: ev.method,
      note: ev.admin_note,
    }))

  const rowByEmpDate = new Map(rows.map((r) => [r.key, r]))

  const groups: RecordsCrewGroup[] = crews.map((crew) => {
    const memberIds = [
      ...new Set(
        memberships
          .filter(
            (m) =>
              m.crew_id === crew.id &&
              m.valid_from <= monthEndYmd &&
              (m.valid_to == null || m.valid_to >= monthStartYmd),
          )
          .map((m) => m.employee_id),
      ),
    ]
    const people: RecordsMonthPerson[] = memberIds
      .map((employeeId) => {
        const cells = dates.map((workDate) => {
          const row = rowByEmpDate.get(`${employeeId}|${workDate}`)
          const mem = membershipOnDate(memberships, employeeId, workDate)
          if (!mem || mem.crew_id !== crew.id) {
            return { workDate, cell: 'empty' as MonthCellKind, label: '' }
          }
          if (row) return { workDate, cell: row.cell, label: monthCellLabel(row.cell) }
          const slot = closedDates.has(workDate)
            ? 'closed'
            : (slotByCrewDate.get(`${crew.id}|${workDate}`) ?? null)
          const classified = classifyRecordsShift({
            slot,
            workDate,
            todayYmd,
            nowIso,
            clockInIso: null,
            clockOutIso: null,
          })
          return {
            workDate,
            cell: classified.cell,
            label: monthCellLabel(classified.cell),
          }
        })
        const presentDays = cells.filter((c) =>
          c.cell === 'present' || c.cell === 'late' || c.cell === 'early' || c.cell === 'missing',
        ).length
        const plannedDays = cells.filter((c) => c.cell !== 'empty' && c.cell !== 'extra').length
        const support = cells.some((c) => c.cell === 'extra')
        return {
          employeeId,
          employeeName: nameById.get(employeeId) ?? employeeId.slice(0, 8),
          crewId: crew.id,
          crewName: crewJoLabel(crew.name),
          support,
          cells,
          presentDays,
          plannedDays,
        }
      })
      .sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'ko'))

    return {
      crewId: crew.id,
      crewName: crewJoLabel(crew.name),
      slotLabel: predominantSlot(crew.id, dates, slotByCrewDate),
      people,
    }
  })

  const headcount: RecordsHeadcountDay[] = dates.map((workDate) => {
    if (workDate > todayYmd) {
      return {
        workDate,
        dayCount: null,
        nightCount: null,
        dayShort: false,
        nightShort: false,
      }
    }
    const dayWindow = shiftWindowIso(workDate, 'day')!
    const nightWindow = shiftWindowIso(workDate, 'night')!
    let dayCount = 0
    let nightCount = 0
    for (const employeeId of employeeIds) {
      const events = eventsByEmployee.get(employeeId) ?? []
      if (events.some((ev) => ev.event_type === 'in' && ev.recorded_at >= dayWindow.startIso && ev.recorded_at < dayWindow.endIso)) {
        dayCount += 1
      }
      if (events.some((ev) => ev.event_type === 'in' && ev.recorded_at >= nightWindow.startIso && ev.recorded_at < nightWindow.endIso)) {
        nightCount += 1
      }
    }
    const closed = closedDates.has(workDate)
    return {
      workDate,
      dayCount,
      nightCount,
      dayShort: !closed && dayCount < RECORDS_HEADCOUNT,
      nightShort: !closed && nightCount < RECORDS_HEADCOUNT,
    }
  })

  const employees = employeeIds
    .map((id) => {
      const mem = membershipOnDate(memberships, id, asOfYmd) ?? memberships.find((m) => m.employee_id === id)
      return {
        id,
        fullName: nameById.get(id) ?? id.slice(0, 8),
        crewId: mem?.crew_id ?? null,
      }
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'ko'))

  return {
    data: {
      monthStartYmd,
      monthEndYmd,
      year,
      month,
      asOfYmd,
      crews,
      rows,
      actionRows,
      history,
      groups,
      dates,
      headcount,
      employees,
    },
    error: null,
  }
}

export function defaultCorrectionLocal(
  row: RecordsRow,
  kind: 'in' | 'out',
): string {
  if (kind === 'in') {
    const hm = row.slot === 'night' ? '18:00' : '06:00'
    return `${row.workDate}T${hm}`
  }
  if (row.slot === 'night') return `${addDaysYmd(row.workDate, 1)}T06:00`
  if (row.clockInIso && chicagoHourFromIso(row.clockInIso) >= 17) {
    return `${addDaysYmd(row.workDate, 1)}T06:00`
  }
  return `${row.workDate}T18:00`
}

export async function saveMissingPunch(opts: {
  row: RecordsRow
  siteId: string
  recordedAtIso: string
  basis: string
  reason: string
}): Promise<string | null> {
  const eventType = rowHasIssue(opts.row, 'missing_in') ? 'in' : 'out'
  const note = `${opts.basis} · ${opts.reason.trim()}`
  const result = await recordDeskPunch({
    employeeId: opts.row.employeeId,
    siteId: opts.siteId,
    eventType,
    recordedAtIso: opts.recordedAtIso,
    adminNote: note,
  })
  return result.error
}

export async function addUnscheduledPunch(opts: {
  employeeId: string
  siteId: string
  clockInIso: string
  clockOutIso: string | null
  reason: string
}): Promise<string | null> {
  const note = `계획 외 출근 · ${opts.reason.trim()}`
  const clockIn = await recordDeskPunch({
    employeeId: opts.employeeId,
    siteId: opts.siteId,
    eventType: 'in',
    recordedAtIso: opts.clockInIso,
    adminNote: note,
  })
  if (clockIn.error) return clockIn.error
  if (!opts.clockOutIso) return null
  const clockOut = await recordDeskPunch({
    employeeId: opts.employeeId,
    siteId: opts.siteId,
    eventType: 'out',
    recordedAtIso: opts.clockOutIso,
    adminNote: note,
  })
  return clockOut.error
}
