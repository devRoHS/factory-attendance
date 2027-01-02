import { describe, expect, it } from 'vitest'
import {
  kioskFaceError,
  kioskLangFromLocale,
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
