import { supabase } from './supabase'
import {
  isFactoryClosedOnDate,
  listActiveCrews,
  listShiftAssignmentsInRange,
  slotLabel,
} from './schedule'
import {
  addDaysYmd,
  chicagoDayBoundsIso,
  chicagoHourFromIso,
  chicagoLocalToIso,
  chicagoTodayYmd,
  chicagoYmdFromIso,
  formatChicagoDateTime,
  hoursBetween,
} from './time'
import { attendanceMethodLabel } from './faceMatch'
import type {
  AttendanceEvent,
  AttendanceEventType,
  AttendanceMethod,
  Crew,
  Profile,
  ShiftSlot,
  Site,
} from '../types/database'

/** Minutes after official shift start before a clock-in counts as late. */
export const LATE_GRACE_MINUTES = 10

export type LiveClockStatus = 'clocked_in' | 'not_in' | 'clocked_out' | 'off'

export interface LiveMemberRow {
  employeeId: string
  fullName: string
  status: LiveClockStatus
  /** True only while clocked in and that clock-in is past the late grace. Clock-out is never late. */
  late: boolean
  lastEventType: AttendanceEventType | null
  lastEventAt: string | null
  siteName: string | null
}

export interface LiveCrewGroup {
  crew: Crew
  slot: ShiftSlot | null
  members: LiveMemberRow[]
}

export interface AdminAttendanceEvent extends AttendanceEvent {
  employee_name?: string
  crew_name?: string | null
}

export interface HoursPairRow {
  employeeId: string
  employeeName: string
  crewName: string | null
  workDateCt: string
  clockInIso: string
  clockOutIso: string | null
  hours: number | null
  siteIn: string | null
  siteOut: string | null
  methodIn: AttendanceMethod
  methodOut: AttendanceMethod | null
  open: boolean
  late: boolean
}

export interface HoursSummaryRow {
  employeeId: string
  employeeName: string
  crewName: string | null
  totalHours: number
  lateCount: number
  pairCount: number
}

function embedOne<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null
  return Array.isArray(value) ? (value[0] ?? null) : value
}

/** Shift window in America/Chicago for event matching (1h early / 1h late pad). */
export function shiftWindowIso(
  workDate: string,
  slot: ShiftSlot,
): { startIso: string; endIso: string } | null {
  if (slot !== 'day' && slot !== 'night') return null
  if (slot === 'day') {
    return {
      startIso: chicagoLocalToIso(workDate, 5, 0, 0),
      endIso: chicagoLocalToIso(workDate, 19, 0, 0),
    }
  }
  // Night 18:00 → 06:00 next day (+1h pad)
  return {
    startIso: chicagoLocalToIso(workDate, 17, 0, 0),
    endIso: chicagoLocalToIso(addDaysYmd(workDate, 1), 7, 0, 0),
  }
}

/** Official shift start wall time (no pad) in America/Chicago. */
export function shiftStartIso(
  workDate: string,
  slot: Extract<ShiftSlot, 'day' | 'night'>,
): string {
  if (slot === 'day') return chicagoLocalToIso(workDate, 6, 0, 0)
  return chicagoLocalToIso(workDate, 18, 0, 0)
}

/** Late when clock-in is more than LATE_GRACE_MINUTES after assigned shift start. */
export function isLateClockIn(
  clockInIso: string,
  slot: ShiftSlot | null | undefined,
  workDate: string,
): boolean {
  if (slot !== 'day' && slot !== 'night') return false
  const startMs = new Date(shiftStartIso(workDate, slot)).getTime()
  const lateAfterMs = startMs + LATE_GRACE_MINUTES * 60_000
  return new Date(clockInIso).getTime() > lateAfterMs
}

/**
 * Live board 지각 applies only to an open clock-in.
 * Clock-out punches never receive a late flag, even after shift end.
 */
export function liveStatusIsLate(opts: {
  status: LiveClockStatus
  clockInIso: string | null | undefined
  slot: ShiftSlot | null | undefined
  workDate: string
}): boolean {
  if (opts.status !== 'clocked_in') return false
  if (!opts.clockInIso) return false
  return isLateClockIn(opts.clockInIso, opts.slot, opts.workDate)
}

/**
 * Walk chronological events. A second `in` before an `out` supersedes the
 * prior open `in` (desk time correction), instead of treating both as shifts.
 */
export function findOpenPunchState(eventsAsc: AttendanceEvent[]): {
  openIn: AttendanceEvent | null
  lastEvent: AttendanceEvent | null
  lastClosedIn: AttendanceEvent | null
  supersededInIds: string[]
} {
  let openIn: AttendanceEvent | null = null
  let lastClosedIn: AttendanceEvent | null = null
  const supersededInIds: string[] = []

  for (const ev of eventsAsc) {
    if (ev.event_type === 'in') {
      if (openIn) supersededInIds.push(openIn.id)
      openIn = ev
      continue
    }
    if (openIn) {
      lastClosedIn = openIn
      openIn = null
    }
  }

  const lastEvent =
    eventsAsc.length > 0 ? eventsAsc[eventsAsc.length - 1]! : null
  return { openIn, lastEvent, lastClosedIn, supersededInIds }
}

function deriveLiveStatus(
  slot: ShiftSlot | null,
  eventsAsc: AttendanceEvent[],
): LiveClockStatus {
  // Desk/QR punches win over schedule: a manual clock-in must show 근무중
  // even when the crew is marked off or the punch sits outside the pad.
  if (eventsAsc.length > 0) {
    const last = eventsAsc[eventsAsc.length - 1]
    return last.event_type === 'in' ? 'clocked_in' : 'clocked_out'
  }
  if (slot === 'off' || slot === 'closed') return 'off'
  return 'not_in'
}

type EventRow = {
  id: string
  employee_id: string
  site_id: string
  event_type: AttendanceEventType
  recorded_at: string
  method: AttendanceMethod
  qr_token_id: string | null
  user_agent: string | null
  admin_note: string | null
  created_at: string
  sites: { name: string } | { name: string }[] | null
}

function mapEventRow(row: EventRow): AttendanceEvent {
  const siteEmbed = embedOne(row.sites)
  return {
    id: row.id,
    employee_id: row.employee_id,
    site_id: row.site_id,
    event_type: row.event_type,
    recorded_at: row.recorded_at,
    method: row.method,
    qr_token_id: row.qr_token_id,
    user_agent: row.user_agent,
    admin_note: row.admin_note,
    created_at: row.created_at,
    site_name: siteEmbed?.name,
  }
}

const EVENT_SELECT =
  'id, employee_id, site_id, event_type, recorded_at, method, qr_token_id, user_agent, admin_note, created_at, sites(name)'

/** CT day window used by live status (midnight → 07:00 next day). */
function liveDayWindowIso(workDate: string): {
  startIso: string
  endIso: string
} {
  return {
    startIso: chicagoLocalToIso(workDate, 0, 0, 0),
    endIso: chicagoLocalToIso(addDaysYmd(workDate, 1), 7, 0, 0),
  }
}

/**
 * Fetch window for desk punch edit matching around a target recorded_at.
 * Wider than a single calendar day when the target is a night-shift spill
 * (before 07:00 CT) or an evening night clock-in (from 17:00 CT).
 */
export function deskPunchFetchWindowIso(recordedAtIso: string): {
  startIso: string
  endExclusiveIso: string
} {
  const ymd = chicagoYmdFromIso(recordedAtIso)
  const hour = chicagoHourFromIso(recordedAtIso)

  // Early morning: night shift of the previous work date (17:00 prev → 07:00).
  if (hour < 7) {
    return {
      startIso: chicagoLocalToIso(addDaysYmd(ymd, -1), 17, 0, 0),
      endExclusiveIso: chicagoLocalToIso(ymd, 7, 0, 0),
    }
  }

  // Evening night clock-in: include next morning so an existing night out
  // can be re-edited — still filtered by isSameDeskShiftWindow before mutate.
  if (hour >= 17) {
    return {
      startIso: chicagoLocalToIso(ymd, 17, 0, 0),
      endExclusiveIso: chicagoLocalToIso(addDaysYmd(ymd, 1), 7, 0, 0),
    }
  }

  // Daytime desk edit: strict CT calendar day (no next-morning spill).
  return chicagoDayBoundsIso(ymd)
}

/**
 * Whether a candidate event belongs to the same desk-edit shift/day bucket as
 * the target recorded_at. Prevents yesterday afternoon edits from updating or
 * deleting today's early open punch that liveDayWindowIso would otherwise
 * include (spill until 07:00 next day).
 *
 * - Same CT calendar day always matches.
 * - Night shift may cross midnight: previous evening (≥17:00) ↔ early morning
 *   (<07:00). Clock-in edits before 17:00 never cross into the next calendar day.
 */
export function isSameDeskShiftWindow(
  candidateIso: string,
  targetIso: string,
  eventType: AttendanceEventType,
): boolean {
  const targetYmd = chicagoYmdFromIso(targetIso)
  const candidateYmd = chicagoYmdFromIso(candidateIso)
  if (candidateYmd === targetYmd) return true

  const targetHour = chicagoHourFromIso(targetIso)
  const candidateHour = chicagoHourFromIso(candidateIso)

  // Target is early-morning night spill → may match previous evening punch
  // (open night `in` when correcting an early `out` / re-clock-in).
  if (
    targetHour < 7 &&
    candidateYmd === addDaysYmd(targetYmd, -1) &&
    candidateHour >= 17
  ) {
    return true
  }

  // Evening night `out` may match next-morning spill (<07:00). Clock-in must
  // not — otherwise today's early day-shift open punch would be rewritten when
  // adding yesterday's night/day `in`.
  if (
    eventType === 'out' &&
    targetHour >= 17 &&
    candidateYmd === addDaysYmd(targetYmd, 1) &&
    candidateHour < 7
  ) {
    return true
  }

  return false
}

export function liveStatusLabel(status: LiveClockStatus): string {
  switch (status) {
    case 'clocked_in':
      return '근무중'
    case 'clocked_out':
      return '퇴근'
    case 'not_in':
      return '미출근'
    case 'off':
      return '휴무'
  }
}

/** Status column text. 지각 is appended only for a late clock-in (근무중). */
export function liveStatusDisplayLabel(
  status: LiveClockStatus,
  late: boolean,
): string {
  const base = liveStatusLabel(status)
  if (status === 'clocked_in' && late) return `${base} · 지각`
  return base
}

export async function listActiveEmployees(): Promise<{
  data: Pick<Profile, 'id' | 'full_name' | 'is_active' | 'role'>[]
  error: string | null
}> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, is_active, role')
    .eq('role', 'employee')
    .eq('is_active', true)
    .order('full_name')

  if (error) return { data: [], error: error.message }
  return {
    data: (data ?? []) as Pick<Profile, 'id' | 'full_name' | 'is_active' | 'role'>[],
    error: null,
  }
}

export interface DeskPunchResult {
  data: AttendanceEvent | null
  error: string | null
  /** True when an existing open punch was updated instead of inserting. */
  replaced: boolean
}

async function deleteAttendanceEventsByIds(
  ids: string[],
): Promise<string | null> {
  if (ids.length === 0) return null
  const { error } = await supabase
    .from('attendance_events')
    .delete()
    .in('id', ids)
  return error?.message ?? null
}

async function updateAttendanceEvent(
  eventId: string,
  patch: {
    siteId: string
    recordedAtIso: string
    adminNote: string | null
    userAgent: string | null
  },
): Promise<{ data: AttendanceEvent | null; error: string | null }> {
  const { data, error } = await supabase
    .from('attendance_events')
    .update({
      site_id: patch.siteId,
      recorded_at: patch.recordedAtIso,
      method: 'manual' satisfies AttendanceMethod,
      qr_token_id: null,
      user_agent: patch.userAgent,
      admin_note: patch.adminNote,
    })
    .eq('id', eventId)
    .select(EVENT_SELECT)
    .single()

  if (error) return { data: null, error: error.message }
  return { data: mapEventRow(data as unknown as EventRow), error: null }
}

/**
 * Admin/master desk punch: insert attendance_events like QR clock
 * (event_type in|out) with method=manual and editable recorded_at.
 *
 * If the employee already has an open clock-in *for the same shift/day window*
 * as recorded_at and admin punches 출근 again, UPDATEs that open row (and drops
 * superseded duplicate `in` events in that window only) instead of inserting a
 * second clock-in. Same for re-punching 퇴근 while already out that day.
 * Past-day edits never mutate another calendar day's live punches.
 */
export async function recordDeskPunch(opts: {
  employeeId: string
  siteId: string
  eventType: AttendanceEventType
  recordedAtIso: string
  adminNote?: string | null
}): Promise<DeskPunchResult> {
  const ua =
    typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 512) : null
  const note = opts.adminNote ?? null
  if (opts.eventType === 'in') {
    const closed = await isFactoryClosedOnDate(chicagoYmdFromIso(opts.recordedAtIso))
    if (closed.error) {
      return { data: null, error: closed.error, replaced: false }
    }
    if (closed.closed) {
      return {
        data: null,
        error: '공장이 휴무인 날에는 출근할 수 없습니다.',
        replaced: false,
      }
    }
  }
  const { startIso, endExclusiveIso } = deskPunchFetchWindowIso(
    opts.recordedAtIso,
  )

  const existingRes = await listEventsInIsoRange(startIso, endExclusiveIso, {
    employeeIds: [opts.employeeId],
  })
  if (existingRes.error) {
    return { data: null, error: existingRes.error, replaced: false }
  }

  // Scope open-punch / supersede detection to the target shift/day only.
  // liveDayWindowIso spills to 07:00 next day — that wrongly treated today's
  // early open `in` as yesterday's punch to UPDATE/DELETE.
  const scoped = existingRes.data.filter((ev) =>
    isSameDeskShiftWindow(ev.recorded_at, opts.recordedAtIso, opts.eventType),
  )

  const { openIn, lastEvent, supersededInIds } = findOpenPunchState(scoped)

  // Re-clock-in while already in → edit open punch time (preferred UX).
  if (opts.eventType === 'in' && openIn) {
    const orphanIds = supersededInIds.filter((id) => id !== openIn.id)
    const delError = await deleteAttendanceEventsByIds(orphanIds)
    if (delError) return { data: null, error: delError, replaced: false }

    const updated = await updateAttendanceEvent(openIn.id, {
      siteId: opts.siteId,
      recordedAtIso: opts.recordedAtIso,
      adminNote: '데스크 시간 수정',
      userAgent: ua,
    })
    if (updated.error) {
      return { data: null, error: updated.error, replaced: false }
    }
    return { data: updated.data, error: null, replaced: true }
  }

  // Re-clock-out while already out → edit last out time.
  if (
    opts.eventType === 'out' &&
    !openIn &&
    lastEvent &&
    lastEvent.event_type === 'out'
  ) {
    const updated = await updateAttendanceEvent(lastEvent.id, {
      siteId: opts.siteId,
      recordedAtIso: opts.recordedAtIso,
      adminNote: '데스크 시간 수정',
      userAgent: ua,
    })
    if (updated.error) {
      return { data: null, error: updated.error, replaced: false }
    }
    return { data: updated.data, error: null, replaced: true }
  }

  // Drop any superseded duplicate `in` rows before pairing a new out.
  if (opts.eventType === 'out' && supersededInIds.length > 0) {
    const delError = await deleteAttendanceEventsByIds(supersededInIds)
    if (delError) return { data: null, error: delError, replaced: false }
  }

  const { data, error } = await supabase
    .from('attendance_events')
    .insert({
      employee_id: opts.employeeId,
      site_id: opts.siteId,
      event_type: opts.eventType,
      recorded_at: opts.recordedAtIso,
      method: 'manual' satisfies AttendanceMethod,
      qr_token_id: null,
      user_agent: ua,
      admin_note: note,
    })
    .select(EVENT_SELECT)
    .single()

  if (error) return { data: null, error: error.message, replaced: false }
  return {
    data: mapEventRow(data as unknown as EventRow),
    error: null,
    replaced: false,
  }
}

export async function listMembershipsOnDate(onYmd: string): Promise<{
  data: {
    crew_id: string
    employee_id: string
    full_name: string
    is_active: boolean
  }[]
  error: string | null
}> {
  const { data, error } = await supabase
    .from('crew_memberships')
    .select(
      'crew_id, employee_id, valid_from, valid_to, profiles(id, full_name, is_active, role)',
    )
    .lte('valid_from', onYmd)
    .or(`valid_to.is.null,valid_to.gte.${onYmd}`)

  if (error) return { data: [], error: error.message }

  type Row = {
    crew_id: string
    employee_id: string
    profiles:
      | { id: string; full_name: string; is_active: boolean; role: string }
      | { id: string; full_name: string; is_active: boolean; role: string }[]
      | null
  }

  const rows: {
    crew_id: string
    employee_id: string
    full_name: string
    is_active: boolean
  }[] = []

  for (const raw of (data ?? []) as unknown as Row[]) {
    const profile = embedOne(raw.profiles)
    if (!profile || profile.role !== 'employee' || !profile.is_active) continue
    rows.push({
      crew_id: raw.crew_id,
      employee_id: raw.employee_id,
      full_name: profile.full_name,
      is_active: profile.is_active,
    })
  }

  rows.sort((a, b) => a.full_name.localeCompare(b.full_name))
  return { data: rows, error: null }
}

async function listEventsInIsoRange(
  startIso: string,
  endExclusiveIso: string,
  opts?: { employeeIds?: string[]; siteId?: string },
): Promise<{ data: AttendanceEvent[]; error: string | null }> {
  let query = supabase
    .from('attendance_events')
    .select(EVENT_SELECT)
    .gte('recorded_at', startIso)
    .lt('recorded_at', endExclusiveIso)
    .order('recorded_at', { ascending: true })

  if (opts?.employeeIds && opts.employeeIds.length > 0) {
    query = query.in('employee_id', opts.employeeIds)
  }
  if (opts?.siteId) {
    query = query.eq('site_id', opts.siteId)
  }

  const { data, error } = await query
  if (error) return { data: [], error: error.message }

  const rows = ((data ?? []) as unknown as EventRow[]).map(mapEventRow)
  return { data: rows, error: null }
}

export async function loadLiveStatus(
  workDate = chicagoTodayYmd(),
): Promise<{ data: LiveCrewGroup[]; error: string | null }> {
  const [crewsRes, asgRes, memRes] = await Promise.all([
    listActiveCrews(),
    listShiftAssignmentsInRange(workDate, workDate),
    listMembershipsOnDate(workDate),
  ])

  if (crewsRes.error) return { data: [], error: crewsRes.error }
  if (asgRes.error) return { data: [], error: asgRes.error }
  if (memRes.error) return { data: [], error: memRes.error }

  const slotByCrew = new Map<string, ShiftSlot>()
  for (const row of asgRes.data) {
    slotByCrew.set(row.crew_id, row.slot)
  }

  const members = memRes.data
  const employeeIds = [...new Set(members.map((m) => m.employee_id))]

  // Live day window: CT midnight → 07:00 next day (covers day + night spill).
  // Prefer this over the tighter shift pad so desk punches always refresh status.
  const { startIso, endIso } = liveDayWindowIso(workDate)

  let events: AttendanceEvent[] = []
  if (employeeIds.length > 0) {
    const eventsRes = await listEventsInIsoRange(startIso, endIso, { employeeIds })
    if (eventsRes.error) return { data: [], error: eventsRes.error }
    events = eventsRes.data
  }

  const eventsByEmployee = new Map<string, AttendanceEvent[]>()
  for (const ev of events) {
    const list = eventsByEmployee.get(ev.employee_id) ?? []
    list.push(ev)
    eventsByEmployee.set(ev.employee_id, list)
  }

  const groups: LiveCrewGroup[] = crewsRes.data.map((crew) => {
    const slot = slotByCrew.get(crew.id) ?? null
    const crewMembers = members.filter((m) => m.crew_id === crew.id)

    const rows: LiveMemberRow[] = crewMembers.map((m) => {
      const all = eventsByEmployee.get(m.employee_id) ?? []
      const status = deriveLiveStatus(slot, all)
      const { openIn, lastEvent } = findOpenPunchState(all)
      // 지각 is a clock-in rule only. After 퇴근 the live row is never late.
      const late = liveStatusIsLate({
        status,
        clockInIso: openIn?.recorded_at ?? null,
        slot,
        workDate,
      })
      return {
        employeeId: m.employee_id,
        fullName: m.full_name,
        status,
        late,
        lastEventType: openIn ? 'in' : (lastEvent?.event_type ?? null),
        lastEventAt: openIn?.recorded_at ?? lastEvent?.recorded_at ?? null,
        siteName: openIn?.site_name ?? lastEvent?.site_name ?? null,
      }
    })

    return { crew, slot, members: rows }
  })

  return { data: groups, error: null }
}

export async function listAdminHistory(filters: {
  fromYmd: string
  toYmd: string
  employeeId?: string
  crewId?: string
  siteId?: string
}): Promise<{ data: AdminAttendanceEvent[]; error: string | null }> {
  const { startIso } = chicagoDayBoundsIso(filters.fromYmd)
  const { endExclusiveIso } = chicagoDayBoundsIso(filters.toYmd)

  let employeeIds: string[] | undefined
  if (filters.employeeId) {
    employeeIds = [filters.employeeId]
  } else if (filters.crewId) {
    const { data: memRows, error: memError } = await supabase
      .from('crew_memberships')
      .select('employee_id, valid_from, valid_to')
      .eq('crew_id', filters.crewId)
      .lte('valid_from', filters.toYmd)
      .or(`valid_to.is.null,valid_to.gte.${filters.fromYmd}`)

    if (memError) return { data: [], error: memError.message }
    employeeIds = [...new Set((memRows ?? []).map((r) => r.employee_id as string))]
    if (employeeIds.length === 0) return { data: [], error: null }
  }

  const eventsRes = await listEventsInIsoRange(startIso, endExclusiveIso, {
    employeeIds,
    siteId: filters.siteId,
  })
  if (eventsRes.error) return { data: [], error: eventsRes.error }

  const ids = [...new Set(eventsRes.data.map((e) => e.employee_id))]
  const nameById = new Map<string, string>()
  const crewByEmployee = new Map<string, string>()

  if (ids.length > 0) {
    const { data: profiles, error: profileError } = await supabase
      .from('profiles')
      .select('id, full_name')
      .in('id', ids)
    if (profileError) return { data: [], error: profileError.message }
    for (const p of profiles ?? []) {
      nameById.set(p.id as string, p.full_name as string)
    }

    const { data: memRows, error: memError } = await supabase
      .from('crew_memberships')
      .select('employee_id, crew_id, valid_from, valid_to, crew:crews(name)')
      .in('employee_id', ids)
      .lte('valid_from', filters.toYmd)
      .or(`valid_to.is.null,valid_to.gte.${filters.fromYmd}`)
      .order('valid_from', { ascending: false })

    if (memError) return { data: [], error: memError.message }

    type MemRow = {
      employee_id: string
      crew:
        | { name: string }
        | { name: string }[]
        | null
    }
    for (const raw of (memRows ?? []) as unknown as MemRow[]) {
      if (crewByEmployee.has(raw.employee_id)) continue
      const crew = embedOne(raw.crew)
      if (crew?.name) crewByEmployee.set(raw.employee_id, crew.name)
    }
  }

  // Newest first for history UI
  const rows: AdminAttendanceEvent[] = [...eventsRes.data]
    .sort((a, b) => b.recorded_at.localeCompare(a.recorded_at))
    .map((e) => ({
      ...e,
      employee_name: nameById.get(e.employee_id) ?? e.employee_id.slice(0, 8),
      crew_name: crewByEmployee.get(e.employee_id) ?? null,
    }))

  return { data: rows, error: null }
}

/** Pair chronological in→out punches per employee into worked intervals. */
export function pairInOutEvents(
  eventsAsc: AdminAttendanceEvent[],
): HoursPairRow[] {
  const byEmployee = new Map<string, AdminAttendanceEvent[]>()
  for (const ev of eventsAsc) {
    const list = byEmployee.get(ev.employee_id) ?? []
    list.push(ev)
    byEmployee.set(ev.employee_id, list)
  }

  const pairs: HoursPairRow[] = []

  for (const [, list] of byEmployee) {
    const sorted = [...list].sort((a, b) => a.recorded_at.localeCompare(b.recorded_at))
    let openIn: AdminAttendanceEvent | null = null

    for (const ev of sorted) {
      if (ev.event_type === 'in') {
        // Consecutive `in` supersedes the prior open punch (desk time edit).
        // Do not emit an orphan open row — that caused Live vs Export mismatch.
        openIn = ev
        continue
      }

      // out
      if (openIn) {
        pairs.push({
          employeeId: openIn.employee_id,
          employeeName: openIn.employee_name ?? openIn.employee_id.slice(0, 8),
          crewName: openIn.crew_name ?? null,
          workDateCt: chicagoYmdFromIso(openIn.recorded_at),
          clockInIso: openIn.recorded_at,
          clockOutIso: ev.recorded_at,
          hours: hoursBetween(openIn.recorded_at, ev.recorded_at),
          siteIn: openIn.site_name ?? null,
          siteOut: ev.site_name ?? null,
          methodIn: openIn.method,
          methodOut: ev.method,
          open: false,
          late: false,
        })
        openIn = null
      }
      // orphan out ignored for hours
    }

    if (openIn) {
      pairs.push({
        employeeId: openIn.employee_id,
        employeeName: openIn.employee_name ?? openIn.employee_id.slice(0, 8),
        crewName: openIn.crew_name ?? null,
        workDateCt: chicagoYmdFromIso(openIn.recorded_at),
        clockInIso: openIn.recorded_at,
        clockOutIso: null,
        hours: null,
        siteIn: openIn.site_name ?? null,
        siteOut: null,
        methodIn: openIn.method,
        methodOut: null,
        open: true,
        late: false,
      })
    }
  }

  pairs.sort((a, b) => {
    const name = a.employeeName.localeCompare(b.employeeName)
    if (name !== 0) return name
    return a.clockInIso.localeCompare(b.clockInIso)
  })

  return pairs
}

export function summarizeHours(pairs: HoursPairRow[]): HoursSummaryRow[] {
  const map = new Map<string, HoursSummaryRow>()
  for (const p of pairs) {
    const row = map.get(p.employeeId) ?? {
      employeeId: p.employeeId,
      employeeName: p.employeeName,
      crewName: p.crewName,
      totalHours: 0,
      lateCount: 0,
      pairCount: 0,
    }
    if (!p.open) {
      row.totalHours = Math.round((row.totalHours + (p.hours ?? 0)) * 10) / 10
      row.pairCount += 1
    }
    if (p.late) row.lateCount += 1
    if (!row.crewName && p.crewName) row.crewName = p.crewName
    map.set(p.employeeId, row)
  }
  return [...map.values()].sort((a, b) => a.employeeName.localeCompare(b.employeeName))
}

function csvEscape(value: string | number | null | undefined): string {
  const s = value == null ? '' : String(value)
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

export function buildAttendanceCsv(opts: {
  fromYmd: string
  toYmd: string
  pairs: HoursPairRow[]
  summary: HoursSummaryRow[]
}): string {
  const lines: string[] = []
  lines.push(`Factory Attendance export`)
  lines.push(`Timezone,${APP_TIMEZONE_LABEL}`)
  lines.push(`Period (CT),${opts.fromYmd},${opts.toYmd}`)
  lines.push('')
  lines.push('Hours summary')
  lines.push(['Employee', 'Crew', 'Paired shifts', 'Total hours', 'Late count'].join(','))
  for (const s of opts.summary) {
    lines.push(
      [
        csvEscape(s.employeeName),
        csvEscape(s.crewName),
        s.pairCount,
        s.totalHours,
        s.lateCount,
      ].join(','),
    )
  }
  lines.push('')
  lines.push('In/out detail')
  lines.push(
    [
      'Employee',
      'Crew',
      'Work date (CT)',
      'Clock in (CT)',
      'Clock out (CT)',
      'Hours',
      'Site in',
      'Site out',
      'Method in',
      'Method out',
      'Open',
    ].join(','),
  )
  for (const p of opts.pairs) {
    lines.push(
      [
        csvEscape(p.employeeName),
        csvEscape(p.crewName),
        p.workDateCt,
        csvEscape(formatChicagoDateTime(p.clockInIso)),
        p.clockOutIso ? csvEscape(formatChicagoDateTime(p.clockOutIso)) : '',
        p.hours == null ? '' : p.hours,
        csvEscape(p.siteIn),
        csvEscape(p.siteOut),
        attendanceMethodLabel(p.methodIn),
        p.methodOut ? attendanceMethodLabel(p.methodOut) : '',
        p.open ? 'yes' : 'no',
      ].join(','),
    )
  }
  // UTF-8 BOM so Excel on Windows detects encoding cleanly
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

const APP_TIMEZONE_LABEL = 'America/Chicago'

export function downloadTextFile(filename: string, contents: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([contents], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

type MembershipSpan = {
  employee_id: string
  crew_id: string
  valid_from: string
  valid_to: string | null
}

function crewIdOnDate(
  memberships: MembershipSpan[],
  employeeId: string,
  ymd: string,
): string | null {
  for (const m of memberships) {
    if (m.employee_id !== employeeId) continue
    if (m.valid_from > ymd) continue
    if (m.valid_to != null && m.valid_to < ymd) continue
    return m.crew_id
  }
  return null
}

/**
 * Prefer the assigned day/night slot on the clock-in calendar date.
 * If that day has no working slot, attribute early-morning punches to
 * the previous day's night shift when the punch falls in its window.
 */
export function resolveAssignedShiftForClockIn(
  employeeId: string,
  clockInIso: string,
  workDateCt: string,
  memberships: MembershipSpan[],
  slotByCrewDate: Map<string, ShiftSlot>,
): { workDate: string; slot: Extract<ShiftSlot, 'day' | 'night'> } | null {
  const crewToday = crewIdOnDate(memberships, employeeId, workDateCt)
  if (crewToday) {
    const slot = slotByCrewDate.get(`${crewToday}|${workDateCt}`)
    if (slot === 'day' || slot === 'night') {
      return { workDate: workDateCt, slot }
    }
  }

  const prev = addDaysYmd(workDateCt, -1)
  const crewPrev = crewIdOnDate(memberships, employeeId, prev)
  if (!crewPrev) return null
  const prevSlot = slotByCrewDate.get(`${crewPrev}|${prev}`)
  if (prevSlot !== 'night') return null
  const window = shiftWindowIso(prev, 'night')
  if (!window) return null
  if (clockInIso >= window.startIso && clockInIso < window.endIso) {
    return { workDate: prev, slot: 'night' }
  }
  return null
}

function applyLateFlags(
  pairs: HoursPairRow[],
  memberships: MembershipSpan[],
  slotByCrewDate: Map<string, ShiftSlot>,
): HoursPairRow[] {
  return pairs.map((p) => {
    const assigned = resolveAssignedShiftForClockIn(
      p.employeeId,
      p.clockInIso,
      p.workDateCt,
      memberships,
      slotByCrewDate,
    )
    const late = assigned
      ? isLateClockIn(p.clockInIso, assigned.slot, assigned.workDate)
      : false
    return { ...p, late }
  })
}

export async function buildExportFromFilters(filters: {
  fromYmd: string
  toYmd: string
  employeeId?: string
  crewId?: string
  siteId?: string
}): Promise<{
  csv: string | null
  pairs: HoursPairRow[]
  summary: HoursSummaryRow[]
  error: string | null
}> {
  const { data, error } = await listAdminHistory(filters)
  if (error) return { csv: null, pairs: [], summary: [], error }

  // Pair needs ascending; listAdminHistory returns newest-first
  const asc = [...data].sort((a, b) => a.recorded_at.localeCompare(b.recorded_at))
  let pairs = pairInOutEvents(asc)

  const employeeIds = [...new Set(pairs.map((p) => p.employeeId))]
  if (employeeIds.length > 0) {
    const fromPrev = addDaysYmd(filters.fromYmd, -1)
    const [asgRes, memRes] = await Promise.all([
      listShiftAssignmentsInRange(fromPrev, filters.toYmd),
      supabase
        .from('crew_memberships')
        .select('employee_id, crew_id, valid_from, valid_to')
        .in('employee_id', employeeIds)
        .lte('valid_from', filters.toYmd)
        .or(`valid_to.is.null,valid_to.gte.${fromPrev}`),
    ])

    if (asgRes.error) return { csv: null, pairs: [], summary: [], error: asgRes.error }
    if (memRes.error) {
      return { csv: null, pairs: [], summary: [], error: memRes.error.message }
    }

    const slotByCrewDate = new Map<string, ShiftSlot>()
    for (const row of asgRes.data) {
      slotByCrewDate.set(`${row.crew_id}|${row.work_date}`, row.slot)
    }

    const memberships = (memRes.data ?? []) as MembershipSpan[]
    pairs = applyLateFlags(pairs, memberships, slotByCrewDate)
  }

  const summary = summarizeHours(pairs)
  const csv = buildAttendanceCsv({
    fromYmd: filters.fromYmd,
    toYmd: filters.toYmd,
    pairs,
    summary,
  })
  return { csv, pairs, summary, error: null }
}

export { slotLabel }
export type { Site }
