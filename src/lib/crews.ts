import { supabase } from './supabase'
import { listActiveCrews } from './schedule'
import { listActiveEmployees } from './attendance'
import { addDaysYmd, chicagoTodayYmd } from './time'
import type { Crew, Profile } from '../types/database'

export type EmployeeBrief = Pick<Profile, 'id' | 'full_name' | 'is_active' | 'role'>

export interface ActiveMembership {
  id: string
  crew_id: string
  employee_id: string
  valid_from: string
  valid_to: string | null
  full_name: string
}

export interface CrewMembershipBoard {
  asOf: string
  crews: Crew[]
  byCrew: Record<string, ActiveMembership[]>
  unassigned: EmployeeBrief[]
}

function embedOne<T>(value: T | T[] | null | undefined): T | null {
  if (value == null) return null
  return Array.isArray(value) ? (value[0] ?? null) : value
}

/** Active memberships on a CT calendar date (valid_from ≤ date ≤ valid_to or open). */
export async function listActiveMembershipsOnDate(
  onYmd = chicagoTodayYmd(),
): Promise<{ data: ActiveMembership[]; error: string | null }> {
  const { data, error } = await supabase
    .from('crew_memberships')
    .select(
      'id, crew_id, employee_id, valid_from, valid_to, profiles(id, full_name, is_active, role)',
    )
    .lte('valid_from', onYmd)
    .or(`valid_to.is.null,valid_to.gte.${onYmd}`)

  if (error) return { data: [], error: error.message }

  type Row = {
    id: string
    crew_id: string
    employee_id: string
    valid_from: string
    valid_to: string | null
    profiles:
      | { id: string; full_name: string; is_active: boolean; role: string }
      | { id: string; full_name: string; is_active: boolean; role: string }[]
      | null
  }

  const rows: ActiveMembership[] = []
  for (const raw of (data ?? []) as unknown as Row[]) {
    const profile = embedOne(raw.profiles)
    if (!profile || profile.role !== 'employee' || !profile.is_active) continue
    rows.push({
      id: raw.id,
      crew_id: raw.crew_id,
      employee_id: raw.employee_id,
      valid_from: raw.valid_from,
      valid_to: raw.valid_to,
      full_name: profile.full_name,
    })
  }

  rows.sort((a, b) => a.full_name.localeCompare(b.full_name))
  return { data: rows, error: null }
}

export async function loadCrewMembershipBoard(
  onYmd = chicagoTodayYmd(),
): Promise<{ data: CrewMembershipBoard | null; error: string | null }> {
  const [crewsRes, membersRes, employeesRes] = await Promise.all([
    listActiveCrews(),
    listActiveMembershipsOnDate(onYmd),
    listActiveEmployees(),
  ])

  if (crewsRes.error) return { data: null, error: crewsRes.error }
  if (membersRes.error) return { data: null, error: membersRes.error }
  if (employeesRes.error) return { data: null, error: employeesRes.error }

  const byCrew: Record<string, ActiveMembership[]> = {}
  for (const crew of crewsRes.data) {
    byCrew[crew.id] = []
  }
  const assignedIds = new Set<string>()
  for (const m of membersRes.data) {
    assignedIds.add(m.employee_id)
    if (!byCrew[m.crew_id]) byCrew[m.crew_id] = []
    byCrew[m.crew_id].push(m)
  }

  const unassigned = employeesRes.data.filter((e) => !assignedIds.has(e.id))

  return {
    data: {
      asOf: onYmd,
      crews: crewsRes.data,
      byCrew,
      unassigned,
    },
    error: null,
  }
}

/**
 * End any membership covering `onYmd` so a new open row can start that day.
 * Same-day rows (valid_from = onYmd) are deleted; earlier opens get valid_to = yesterday.
 */
async function endMembershipsCoveringDate(
  employeeId: string,
  onYmd: string,
): Promise<{ error: string | null }> {
  const { data, error } = await supabase
    .from('crew_memberships')
    .select('id, valid_from, valid_to')
    .eq('employee_id', employeeId)
    .lte('valid_from', onYmd)
    .or(`valid_to.is.null,valid_to.gte.${onYmd}`)

  if (error) return { error: error.message }

  const yesterday = addDaysYmd(onYmd, -1)

  for (const row of data ?? []) {
    if (row.valid_from === onYmd) {
      const { error: delError } = await supabase
        .from('crew_memberships')
        .delete()
        .eq('id', row.id)
      if (delError) return { error: delError.message }
      continue
    }

    const { error: updError } = await supabase
      .from('crew_memberships')
      .update({ valid_to: yesterday })
      .eq('id', row.id)
    if (updError) return { error: updError.message }
  }

  return { error: null }
}

/** Assign or move an employee to a crew effective `onYmd` (America/Chicago). */
export async function assignEmployeeToCrew(
  employeeId: string,
  crewId: string,
  onYmd = chicagoTodayYmd(),
): Promise<{ error: string | null }> {
  const { data: current, error: currentError } = await listActiveMembershipsOnDate(onYmd)
  if (currentError) return { error: currentError }

  const existing = current.find((m) => m.employee_id === employeeId)
  if (existing?.crew_id === crewId) return { error: null }

  const ended = await endMembershipsCoveringDate(employeeId, onYmd)
  if (ended.error) return ended

  const { error } = await supabase.from('crew_memberships').insert({
    crew_id: crewId,
    employee_id: employeeId,
    valid_from: onYmd,
    valid_to: null,
  })
  if (error) return { error: error.message }
  return { error: null }
}

/** End active membership so the employee is unassigned as of `onYmd`. */
export async function unassignEmployee(
  employeeId: string,
  onYmd = chicagoTodayYmd(),
): Promise<{ error: string | null }> {
  return endMembershipsCoveringDate(employeeId, onYmd)
}
