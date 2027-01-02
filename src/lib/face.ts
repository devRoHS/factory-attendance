import { supabase } from './supabase'
import { isFactoryClosedOnDate } from './schedule'
import { chicagoTodayYmd } from './time'
import { parseFaceEmbedding } from './faceMatch'
import {
  kioskFaceError,
  localeFromFaceErrorDetail,
} from './kioskCopy'
import { normalizeLocale } from './i18n'
import type {
  AttendanceEventType,
  ClockResult,
  ProfileLocale,
} from '../types/database'

export interface FaceClockResult extends ClockResult {
  full_name: string
  /** Matched employee locale. EN kiosk copy is Spanish; missing values stay KR. */
  locale?: ProfileLocale
}

export interface FaceEnrollmentRow {
  employee_id: string
  enrolled_at: string
}

function faceRpcErrorMessage(error: { message: string }): string {
  const msg = error.message || 'Request failed'
  if (/face not recognized/i.test(msg)) return '등록된 얼굴과 일치하지 않습니다. QR로 출퇴근하거나 다시 시도하세요.'
  if (/ambiguous face match/i.test(msg)) return '얼굴이 여러 등록자와 비슷합니다. QR로 출퇴근하세요.'
  if (/invalid face embedding/i.test(msg)) return '얼굴 정보를 읽지 못했습니다. 다시 촬영하세요.'
  if (/already clocked/i.test(msg)) return '같은 출퇴근이 방금 기록되었습니다. 잠시 후 다시 시도하세요.'
  if (/not authorized/i.test(msg)) return '권한이 없습니다.'
  if (/site not found/i.test(msg)) return '현장이 없거나 비활성입니다.'
  if (/factory closed/i.test(msg)) return '공장이 휴무인 날에는 출근할 수 없습니다.'
  if (/employees only/i.test(msg)) return '얼굴 등록은 직원 계정만 가능합니다.'
  if (/inactive/i.test(msg)) return '비활성 계정은 얼굴을 등록할 수 없습니다.'
  if (/employee not found/i.test(msg)) return '직원을 찾을 수 없습니다.'
  if (/employee required/i.test(msg)) return '직원을 선택하세요.'
  if (/event_type required/i.test(msg) || /identify_face/i.test(msg)) {
    return '얼굴 출퇴근 SQL이 아직 적용되지 않았습니다. QR로 출퇴근하세요.'
  }
  return msg
}

export interface FaceIdentifyResult {
  employee_id: string
  full_name: string
  /** Matched employee locale. EN kiosk copy is Spanish; missing values stay KR. */
  locale?: ProfileLocale
}

export async function identifyFace(
  embedding: number[],
): Promise<{
  data: FaceIdentifyResult | null
  error: string | null
  locale: ProfileLocale | null
}> {
  const parsed = parseFaceEmbedding(embedding)
  if (!parsed) {
    return {
      data: null,
      error: kioskFaceError('invalid face embedding', null),
      locale: null,
    }
  }

  const { data, error } = await supabase.rpc('identify_face', {
    p_embedding: parsed,
  })
  if (error) {
    const locale = localeFromFaceErrorDetail(error.details)
    return {
      data: null,
      error: kioskFaceError(error.message || 'Request failed', locale),
      locale,
    }
  }
  const row = data as FaceIdentifyResult | null
  const locale = row?.locale ? normalizeLocale(row.locale) : null
  if (!row?.employee_id) {
    return {
      data: null,
      error: kioskFaceError('face not recognized', locale),
      locale,
    }
  }
  return {
    data: { ...row, locale: locale ?? undefined },
    error: null,
    locale,
  }
}

export async function listFaceEnrollment(): Promise<{
  data: FaceEnrollmentRow[]
  error: string | null
}> {
  const { data, error } = await supabase.rpc('list_face_enrollment')
  if (error) return { data: [], error: faceRpcErrorMessage(error) }
  return { data: (data ?? []) as FaceEnrollmentRow[], error: null }
}

export async function enrollFaceTemplate(
  employeeId: string,
  embedding: number[],
): Promise<{ data: { employee_id: string; full_name: string } | null; error: string | null }> {
  const parsed = parseFaceEmbedding(embedding)
  if (!parsed) return { data: null, error: '얼굴 정보를 읽지 못했습니다. 다시 촬영하세요.' }

  const { data, error } = await supabase.rpc('enroll_face_template', {
    p_employee_id: employeeId,
    p_embedding: parsed,
  })
  if (error) return { data: null, error: faceRpcErrorMessage(error) }
  const row = data as { employee_id?: string; full_name?: string } | null
  if (!row?.employee_id) return { data: null, error: '얼굴 등록 응답이 올바르지 않습니다.' }
  return {
    data: { employee_id: row.employee_id, full_name: row.full_name ?? '' },
    error: null,
  }
}

export async function clearFaceTemplate(
  employeeId: string,
): Promise<{ error: string | null }> {
  const { error } = await supabase.rpc('clear_face_template', {
    p_employee_id: employeeId,
  })
  if (error) return { error: faceRpcErrorMessage(error) }
  return { error: null }
}

export async function clockWithFace(
  embedding: number[],
  siteId: string,
  eventType: AttendanceEventType,
  localeHint: ProfileLocale | null = null,
): Promise<{
  data: FaceClockResult | null
  error: string | null
  locale: ProfileLocale | null
}> {
  const parsed = parseFaceEmbedding(embedding)
  if (!parsed) {
    return {
      data: null,
      error: kioskFaceError('invalid face embedding', localeHint),
      locale: localeHint,
    }
  }

  // Factory-closed still blocks `in` on the client and in SQL. Clock-out stays allowed.
  if (eventType === 'in') {
    const closed = await isFactoryClosedOnDate(chicagoTodayYmd())
    if (closed.error) {
      return { data: null, error: closed.error, locale: localeHint }
    }
    if (closed.closed) {
      return {
        data: null,
        error: kioskFaceError('factory closed', localeHint),
        locale: localeHint,
      }
    }
  }

  const { data, error } = await supabase.rpc('clock_with_face', {
    p_embedding: parsed,
    p_event_type: eventType,
    p_site_id: siteId,
  })
  if (error) {
    const locale = localeFromFaceErrorDetail(error.details)
    return {
      data: null,
      error: kioskFaceError(error.message || 'Request failed', locale),
      locale,
    }
  }
  const row = data as FaceClockResult
  const locale = row?.locale ? normalizeLocale(row.locale) : null
  return {
    data: row ? { ...row, locale: locale ?? undefined } : null,
    error: null,
    locale,
  }
}
