import type { Crew, ShiftSlot } from '../types/database'
import { addDaysYmd, daysBetweenYmd, datesInInclusiveRange } from './time'
import type { SlotDraft } from './schedule'

/** Four Dupont-style crews painted by the 3-day AB / CD rotation. */
export type CrewLetter = 'A' | 'B' | 'C' | 'D'

/** Which pair works the first 3-day block starting at the anchor date. */
export type StartingPair = 'AB' | 'CD'

export const ROTATION_CYCLE_DAYS = 6

export const CREW_LETTERS: CrewLetter[] = ['A', 'B', 'C', 'D']

/**
 * Match seed-style names ("Crew A", "A조", "조 A") to a letter.
 * Falls back to null when the name is ambiguous.
 */
export function matchCrewLetter(name: string): CrewLetter | null {
  const trimmed = name.trim()
  const patterns = [
    /(?:^|[\s_-])([ABCD])(?:\s*조)?$/i,
    /^([ABCD])(?:\s|$)/i,
    /^Crew\s*([ABCD])\b/i,
    /([ABCD])\s*조/,
    /^조\s*([ABCD])\b/i,
  ]
  for (const re of patterns) {
    const m = trimmed.match(re)
    if (m?.[1]) return m[1].toUpperCase() as CrewLetter
  }
  return null
}

/**
 * Map A–D → crew id. Prefers name letter; if any letter is missing,
 * fill remaining by sort_order (1→A … 4→D).
 */
export function resolveCrewLetterIds(
  crews: Pick<Crew, 'id' | 'name' | 'sort_order'>[],
): { ids: Record<CrewLetter, string>; error: string | null } {
  const ids = {} as Partial<Record<CrewLetter, string>>
  const used = new Set<string>()

  for (const crew of crews) {
    const letter = matchCrewLetter(crew.name)
    if (!letter || ids[letter]) continue
    ids[letter] = crew.id
    used.add(crew.id)
  }

  const missing = CREW_LETTERS.filter((l) => !ids[l])
  if (missing.length > 0) {
    const leftovers = [...crews]
      .filter((c) => !used.has(c.id))
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
    for (let i = 0; i < missing.length && i < leftovers.length; i++) {
      ids[missing[i]] = leftovers[i].id
      used.add(leftovers[i].id)
    }
  }

  for (const letter of CREW_LETTERS) {
    if (!ids[letter]) {
      return {
        ids: ids as Record<CrewLetter, string>,
        error: '조 A–D 네 개가 필요합니다. 시드(Crew A–D)를 확인하세요.',
      }
    }
  }

  return { ids: ids as Record<CrewLetter, string>, error: null }
}

/** Slots for one calendar day offset from the rotation anchor (0-based). */
export function slotsForDayOffset(
  dayOffset: number,
  startingPair: StartingPair,
): Record<CrewLetter, ShiftSlot> {
  const phase = ((dayOffset % ROTATION_CYCLE_DAYS) + ROTATION_CYCLE_DAYS) % ROTATION_CYCLE_DAYS
  const abWorking =
    startingPair === 'AB' ? phase < 3 : phase >= 3

  if (abWorking) {
    return { A: 'day', B: 'night', C: 'off', D: 'off' }
  }
  return { A: 'off', B: 'off', C: 'day', D: 'night' }
}

export interface RotationFillRow {
  crew_id: string
  work_date: string
  slot: ShiftSlot
}

/**
 * Generate shift_assignments rows for [fromYmd, toYmd] inclusive using the
 * 3-day alternating AB / CD pattern anchored at `anchorYmd`.
 */
export function generateRotationAssignments(options: {
  crews: Pick<Crew, 'id' | 'name' | 'sort_order'>[]
  fromYmd: string
  toYmd: string
  anchorYmd: string
  startingPair: StartingPair
}): { rows: RotationFillRow[]; error: string | null } {
  const { crews, fromYmd, toYmd, anchorYmd, startingPair } = options
  if (fromYmd > toYmd) {
    return { rows: [], error: '시작일이 종료일보다 늦습니다.' }
  }

  const { ids, error } = resolveCrewLetterIds(crews)
  if (error) return { rows: [], error }

  const rows: RotationFillRow[] = []
  for (const workDate of datesInInclusiveRange(fromYmd, toYmd)) {
    const offset = daysBetweenYmd(anchorYmd, workDate)
    const slots = slotsForDayOffset(offset, startingPair)
    for (const letter of CREW_LETTERS) {
      rows.push({
        crew_id: ids[letter],
        work_date: workDate,
        slot: slots[letter],
      })
    }
  }
  return { rows, error: null }
}

/** Apply generated rows onto a crew|date → SlotDraft grid map. */
export function applyRotationToGrid(
  grid: Record<string, SlotDraft>,
  rows: RotationFillRow[],
  cellKey: (crewId: string, workDate: string) => string,
): Record<string, SlotDraft> {
  const next = { ...grid }
  for (const row of rows) {
    next[cellKey(row.crew_id, row.work_date)] = row.slot
  }
  return next
}

/** Short Korean summary of the pattern for the admin UI. */
export function rotationPatternSummaryKo(startingPair: StartingPair): string {
  if (startingPair === 'AB') {
    return '1–3일: A 주간 · B 야간 (C·D 휴일) → 4–6일: C 주간 · D 야간 (A·B 휴일) → 반복'
  }
  return '1–3일: C 주간 · D 야간 (A·B 휴일) → 4–6일: A 주간 · B 야간 (C·D 휴일) → 반복'
}

/** Next calendar date after a full cycle (for previews). */
export function rotationCycleEndYmd(anchorYmd: string): string {
  return addDaysYmd(anchorYmd, ROTATION_CYCLE_DAYS - 1)
}
