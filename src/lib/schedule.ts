import { supabase } from './supabase'
import type { Crew, ShiftAssignment, ShiftSlot } from '../types/database'
import { addDaysYmd, chicagoTodayYmd } from './time'

export interface CrewMembershipRow {
  id: string
  crew_id: string
  employee_id: string
  valid_from: string
  valid_to: string | null
  crew?: Pick<Crew, 'id' | 'name' | 'sort_order'> | null
}

export interface MyScheduleToday {
  crew: Crew | null
  membership: CrewMembershipRow | null
  workDate: string
  slot: ShiftSlot | null
  assignment: ShiftAssignment | null
}

export async function listActiveCrews(): Promise<{ data: Crew[]; error: string | null }> {
  const { data, error } = await supabase
    .from('crews')
    .select('id, name, sort_order, is_active')
    .eq('is_active', true)
    .order('sort_order')
    .order('name')

  if (error) return { data: [], error: error.message }
  return { data: (data ?? []) as Crew[], error: null }
}

export async function listShiftAssignmentsInRange(
  fromYmd: string,
  toYmd: string,
  crewIds?: string[],
): Promise<{ data: ShiftAssignment[]; error: string | null }> {
  let query = supabase
    .from('shift_assignments')
    .select('id, crew_id, work_date, slot, created_at, updated_at')
    .gte('work_date', fromYmd)
    .lte('work_date', toYmd)
    .order('work_date')

  if (crewIds && crewIds.length > 0) {
    query = query.in('crew_id', crewIds)
  }

  const { data, error } = await query
  if (error) return { data: [], error: error.message }
  return { data: (data ?? []) as ShiftAssignment[], error: null }
}

export type SlotDraft = ShiftSlot | null

export const FACTORY_CLOSED_SLOT: ShiftSlot = 'closed'

export function isFactoryClosedSlot(
  slot: ShiftSlot | null | undefined,
): boolean {
  return slot === FACTORY_CLOSED_SLOT
}

/** Dates where any crew cell is 공장휴무. One crew is enough to close the factory. */
export function factoryClosedDatesFromAssignments(
  rows: { work_date: string; slot: ShiftSlot | null | undefined }[],
): Set<string> {
  const dates = new Set<string>()
  for (const row of rows) {
    if (isFactoryClosedSlot(row.slot)) dates.add(row.work_date)
  }
  return dates
}

/**
 * If any crew on a date is 공장휴무, paint every crew on that date closed.
 * Saving then applies a factory-closed day, not one crew's day off.
 */
export function applyFactoryClosedToGrid(options: {
  grid: Record<string, SlotDraft>
  crewIds: string[]
  dates: string[]
  cellKey: (crewId: string, workDate: string) => string
}): Record<string, SlotDraft> {
  const { grid, crewIds, dates, cellKey } = options
  const next = { ...grid }
  for (const workDate of dates) {
    const closed = crewIds.some((crewId) =>
      isFactoryClosedSlot(next[cellKey(crewId, workDate)]),
    )
    if (!closed) continue
    for (const crewId of crewIds) {
      next[cellKey(crewId, workDate)] = FACTORY_CLOSED_SLOT
    }
  }
  return next
}

export function applyFactoryClosedToRows(
  rows: { crew_id: string; work_date: string; slot: SlotDraft }[],
  crewIds: string[],
): { crew_id: string; work_date: string; slot: SlotDraft }[] {
  const closedDates = factoryClosedDatesFromAssignments(rows)
  if (closedDates.size === 0) return rows.map((r) => ({ ...r }))

  const byKey = new Map<string, { crew_id: string; work_date: string; slot: SlotDraft }>()
  for (const row of rows) {
    byKey.set(`${row.crew_id}|${row.work_date}`, { ...row })
  }
  for (const workDate of closedDates) {
    for (const crewId of crewIds) {
      byKey.set(`${crewId}|${workDate}`, {
        crew_id: crewId,
        work_date: workDate,
        slot: FACTORY_CLOSED_SLOT,
      })
    }
  }
  return [...byKey.values()]
}

/**
 * Within a fixed date list (current week/month view), shift crew slots from
 * `fromYmd` onward by `pushDays`. Days that would land outside `dates` are
 * dropped (counted in `truncated`). Does not mutate `grid`.
 */
export function pushAssignmentsInView(options: {
  grid: Record<string, SlotDraft>
  crewIds: string[]
  dates: string[]
  fromYmd: string
  pushDays: number
  cellKey: (crewId: string, workDate: string) => string
}): { grid: Record<string, SlotDraft>; truncated: number } {
  const { grid, crewIds, dates, fromYmd, pushDays, cellKey } = options
  if (pushDays <= 0 || dates.length === 0) {
    return { grid: { ...grid }, truncated: 0 }
  }

  const dateSet = new Set(dates)
  const affected = dates.filter((d) => d >= fromYmd)
  const next = { ...grid }

  type Snap = { crewId: string; date: string; slot: SlotDraft }
  const snapshots: Snap[] = []
  for (const crewId of crewIds) {
    for (const d of affected) {
      snapshots.push({ crewId, date: d, slot: grid[cellKey(crewId, d)] ?? null })
    }
  }

  for (const crewId of crewIds) {
    for (const d of affected) {
      next[cellKey(crewId, d)] = null
    }
  }

  let truncated = 0
  for (const snap of snapshots) {
    if (snap.slot === null) continue
    const newDate = addDaysYmd(snap.date, pushDays)
    if (!dateSet.has(newDate)) {
      truncated += 1
      continue
    }
    next[cellKey(snap.crewId, newDate)] = snap.slot
  }

  return { grid: next, truncated }
}

/** Clear every crew×date cell in the given view dates (draft only). */
export function clearAssignmentsInView(options: {
  grid: Record<string, SlotDraft>
  crewIds: string[]
  dates: string[]
  cellKey: (crewId: string, workDate: string) => string
}): Record<string, SlotDraft> {
  const { grid, crewIds, dates, cellKey } = options
  const next = { ...grid }
  for (const crewId of crewIds) {
    for (const d of dates) {
      next[cellKey(crewId, d)] = null
    }
  }
  return next
}

/** Upsert painted cells; delete cleared (null) cells for the given crew×dates. */
export async function saveShiftAssignments(
  rows: { crew_id: string; work_date: string; slot: SlotDraft }[],
): Promise<{ error: string | null }> {
  const crewIds = [...new Set(rows.map((r) => r.crew_id))]
  const expanded = applyFactoryClosedToRows(rows, crewIds)
  const toUpsert = expanded.filter(
    (r): r is { crew_id: string; work_date: string; slot: ShiftSlot } => r.slot !== null,
  )
  const toClear = expanded.filter((r) => r.slot === null)

  if (toUpsert.length > 0) {
    const { error } = await supabase.from('shift_assignments').upsert(
      toUpsert.map((r) => ({
        crew_id: r.crew_id,
        work_date: r.work_date,
        slot: r.slot,
      })),
      { onConflict: 'crew_id,work_date' },
    )
    if (error) return { error: friendlyShiftSaveError(error.message) }
  }

  for (const row of toClear) {
    const { error } = await supabase
      .from('shift_assignments')
      .delete()
      .eq('crew_id', row.crew_id)
      .eq('work_date', row.work_date)
    if (error) return { error: friendlyShiftSaveError(error.message) }
  }

  return { error: null }
}

function friendlyShiftSaveError(message: string): string {
  if (/invalid input value for enum shift_slot/i.test(message)) {
    return '공장휴무를 저장하려면 Supabase SQL Editor에서 supabase/migrations/20251216000013_factory_closed_slot.sql 을 먼저 실행하세요.'
  }
  return message
}

/** True when any visible assignment on this CT date is 공장휴무. */
export async function isFactoryClosedOnDate(
  workDate: string,
): Promise<{ closed: boolean; error: string | null }> {
  const { data, error } = await listShiftAssignmentsInRange(workDate, workDate)
  if (error) return { closed: false, error }
  return {
    closed: factoryClosedDatesFromAssignments(data).has(workDate),
    error: null,
  }
}

export async function getMyActiveMembership(
  onYmd = chicagoTodayYmd(),
): Promise<{ data: CrewMembershipRow | null; error: string | null }> {
  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError) return { data: null, error: userError.message }
  const uid = userData.user?.id
  if (!uid) return { data: null, error: 'Not signed in.' }

  const { data, error } = await supabase
    .from('crew_memberships')
    .select(
      'id, crew_id, employee_id, valid_from, valid_to, crew:crews(id, name, sort_order, is_active)',
    )
    .eq('employee_id', uid)
    .lte('valid_from', onYmd)
    .or(`valid_to.is.null,valid_to.gte.${onYmd}`)
    .order('valid_from', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) return { data: null, error: error.message }
  if (!data) return { data: null, error: null }

  const raw = data as unknown as CrewMembershipRow & {
    crew: Crew | Crew[] | null
  }
  const crew = Array.isArray(raw.crew) ? raw.crew[0] ?? null : raw.crew

  return {
    data: {
      id: raw.id,
      crew_id: raw.crew_id,
      employee_id: raw.employee_id,
      valid_from: raw.valid_from,
      valid_to: raw.valid_to,
      crew: crew
        ? { id: crew.id, name: crew.name, sort_order: crew.sort_order }
        : null,
    },
    error: null,
  }
}

export async function getMyScheduleToday(): Promise<{
  data: MyScheduleToday
  error: string | null
}> {
  const workDate = chicagoTodayYmd()
  const { data: membership, error: memError } = await getMyActiveMembership(workDate)
  if (memError) {
    return {
      data: { crew: null, membership: null, workDate, slot: null, assignment: null },
      error: memError,
    }
  }

  if (!membership) {
    return {
      data: { crew: null, membership: null, workDate, slot: null, assignment: null },
      error: null,
    }
  }

  const crew: Crew | null = membership.crew
    ? {
        id: membership.crew.id,
        name: membership.crew.name,
        sort_order: membership.crew.sort_order,
        is_active: true,
      }
    : null

  const { data: assignments, error: asgError } = await listShiftAssignmentsInRange(
    workDate,
    workDate,
    [membership.crew_id],
  )
  if (asgError) {
    return {
      data: { crew, membership, workDate, slot: null, assignment: null },
      error: asgError,
    }
  }

  const assignment = assignments[0] ?? null
  return {
    data: {
      crew,
      membership,
      workDate,
      slot: assignment?.slot ?? null,
      assignment,
    },
    error: null,
  }
}

export async function getMyWeekSchedule(
  mondayYmd: string,
): Promise<{
  data: {
    membership: CrewMembershipRow | null
    crew: Crew | null
    assignments: ShiftAssignment[]
  }
  error: string | null
}> {
  const { data: membership, error: memError } = await getMyActiveMembership()
  if (memError) {
    return { data: { membership: null, crew: null, assignments: [] }, error: memError }
  }
  if (!membership) {
    return { data: { membership: null, crew: null, assignments: [] }, error: null }
  }

  const sunday = addDaysYmd(mondayYmd, 6)

  const { data: assignments, error } = await listShiftAssignmentsInRange(
    mondayYmd,
    sunday,
    [membership.crew_id],
  )
  if (error) {
    return {
      data: {
        membership,
        crew: membership.crew
          ? {
              id: membership.crew.id,
              name: membership.crew.name,
              sort_order: membership.crew.sort_order,
              is_active: true,
            }
          : null,
        assignments: [],
      },
      error,
    }
  }

  return {
    data: {
      membership,
      crew: membership.crew
        ? {
            id: membership.crew.id,
            name: membership.crew.name,
            sort_order: membership.crew.sort_order,
            is_active: true,
          }
        : null,
      assignments,
    },
    error: null,
  }
}

export function slotLabel(slot: ShiftSlot | null | undefined): string {
  if (!slot) return '미정'
  if (slot === 'day') return '주간'
  if (slot === 'night') return '야간'
  if (slot === 'closed') return '공장휴무'
  return '휴일'
}

/** Short badge letter for week strip (주/야/휴/공). */
export function slotShortLabel(slot: ShiftSlot | null | undefined): string {
  if (slot === 'day') return '주'
  if (slot === 'night') return '야'
  if (slot === 'off') return '휴'
  if (slot === 'closed') return '공'
  return '—'
}

export function slotHoursLabel(slot: ShiftSlot | null | undefined): string {
  if (slot === 'day') return '06:00 – 18:00'
  if (slot === 'night') return '18:00 – 06:00'
  if (slot === 'off') return '휴일'
  if (slot === 'closed') return '공장휴무'
  return '배정 없음'
}
