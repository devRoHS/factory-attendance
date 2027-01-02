import { describe, expect, it } from 'vitest'
import {
  kioskFaceError,
  kioskLangFromLocale,
  kioskPunchButtonLabel,
  kioskPunchLabel,
  kioskScreenShouldDim,
  kioskText,
  localeFromFaceErrorDetail,
} from './kioskCopy'

describe('kioskLangFromLocale', () => {
  it('shows Spanish for EN employees and Korean otherwise', () => {
    expect(kioskLangFromLocale('EN')).toBe('ES')
    expect(kioskLangFromLocale('KR')).toBe('KR')
    expect(kioskLangFromLocale(null)).toBe('KR')
  })
})

describe('kioskPunchLabel', () => {
  it('uses Entrada registrada / Salida registrada for Spanish', () => {
    expect(kioskPunchLabel('ES', 'in')).toBe('Entrada registrada')
    expect(kioskPunchLabel('ES', 'out')).toBe('Salida registrada')
  })

  it('keeps Korean punch results for KR employees', () => {
    expect(kioskPunchLabel('KR', 'in')).toBe('출근 완료')
    expect(kioskPunchLabel('KR', 'out')).toBe('퇴근 완료')
  })
})

describe('kioskPunchButtonLabel', () => {
  it('shows Korean buttons for KR employees and Spanish for EN employees', () => {
    expect(kioskPunchButtonLabel('KR', 'in')).toBe('출근')
    expect(kioskPunchButtonLabel('KR', 'out')).toBe('퇴근')
    expect(kioskPunchButtonLabel('ES', 'in')).toBe('Entrada')
    expect(kioskPunchButtonLabel('ES', 'out')).toBe('Salida')
  })

  it('keeps unknown-person buttons bilingual', () => {
    expect(kioskPunchButtonLabel(null, 'in')).toBe('출근 · Entrada')
    expect(kioskPunchButtonLabel(null, 'out')).toBe('퇴근 · Salida')
  })
})

describe('localeFromFaceErrorDetail', () => {
  it('reads locale from clock_with_face DETAIL', () => {
    expect(localeFromFaceErrorDetail('locale=EN')).toBe('EN')
    expect(localeFromFaceErrorDetail('locale=KR')).toBe('KR')
    expect(localeFromFaceErrorDetail('')).toBeNull()
    expect(localeFromFaceErrorDetail(null)).toBeNull()
  })
})

describe('kioskFaceError', () => {
  it('shows Spanish status lines after an EN match', () => {
    expect(kioskFaceError('already clocked in recently', 'EN')).toBe(
      'Esta entrada o salida acaba de registrarse. Espere un momento e inténtelo de nuevo.',
    )
    expect(kioskFaceError('factory closed', 'EN')).toBe(
      'No se puede registrar la entrada en un día de cierre de fábrica.',
    )
    expect(kioskText('checking', 'ES')).toBe('Comprobando…')
  })

  it('keeps Korean status lines after a KR match', () => {
    expect(kioskFaceError('already clocked out recently', 'KR')).toBe(
      '같은 출퇴근이 방금 기록되었습니다. 잠시 후 다시 시도하세요.',
    )
    expect(kioskFaceError('factory closed', 'KR')).toBe(
      '공장이 휴무인 날에는 출근할 수 없습니다.',
    )
  })

  it('keeps unmatched errors bilingual while the person is unknown', () => {
    const unrecognized = kioskFaceError('face not recognized', null)
    expect(unrecognized).toContain('등록된 얼굴과 일치하지 않습니다')
    expect(unrecognized).toContain('El rostro no coincide')
    const ambiguous = kioskFaceError('ambiguous face match', null)
    expect(ambiguous).toContain('여러 등록자')
    expect(ambiguous).toContain('más de un empleado')
    const camera = kioskFaceError('NotAllowedError: Permission denied', null)
    expect(camera).toContain('카메라 권한')
    expect(camera).toContain('permiso de cámara')
  })

  it('asks for the confirm-punch SQL when identify_face is missing', () => {
    const missing = kioskFaceError(
      'Could not find the function public.identify_face(p_embedding) in the schema cache',
      null,
    )
    expect(missing).toContain('얼굴 출퇴근 SQL이 아직 적용되지 않았습니다')
    expect(missing).toContain('SQL de asistencia facial')
  })
})

describe('kiosk confirm copy', () => {
  it('keeps the waiting prompt bilingual and the choose prompt localized', () => {
    const waiting = kioskText('lookThenChoose', null)
    expect(waiting).toContain('출근과 퇴근 버튼')
    expect(waiting).toContain('Entrada y Salida')
    expect(kioskText('choosePunch', 'KR')).toContain('출근 또는 퇴근')
    expect(kioskText('choosePunch', 'ES')).toContain('Pulse Entrada o Salida')
    expect(kioskPunchButtonLabel(null, 'in')).toContain('출근')
    expect(kioskPunchButtonLabel(null, 'out')).toContain('퇴근')
  })
})

describe('kioskScreenShouldDim', () => {
  it('dims only while idle, and stays bright for a face, punch, or result', () => {
    expect(
      kioskScreenShouldDim({
        facePresent: false,
        busy: false,
        showingResult: false,
      }),
    ).toBe(true)
    expect(
      kioskScreenShouldDim({
        facePresent: true,
        busy: false,
        showingResult: false,
      }),
    ).toBe(false)
    expect(
      kioskScreenShouldDim({
        facePresent: false,
        busy: true,
        showingResult: false,
      }),
    ).toBe(false)
    expect(
      kioskScreenShouldDim({
        facePresent: false,
        busy: false,
        showingResult: true,
      }),
    ).toBe(false)
  })
})
