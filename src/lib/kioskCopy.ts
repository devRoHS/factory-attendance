import type { AttendanceEventType, ProfileLocale } from '../types/database'
import { normalizeLocale } from './i18n'

/** Kiosk display language. EN employees read Spanish on the entrance screen. */
export type KioskLang = 'KR' | 'ES'

export function kioskLangFromLocale(
  locale: string | null | undefined,
): KioskLang {
  return normalizeLocale(locale) === 'EN' ? 'ES' : 'KR'
}

/** Parse `locale=KR|EN` from a clock_with_face error DETAIL, if present. */
export function localeFromFaceErrorDetail(
  details: string | null | undefined,
): ProfileLocale | null {
  if (!details) return null
  const match = /(?:^|\b)locale=(KR|EN)\b/.exec(details)
  return match ? (match[1] as ProfileLocale) : null
}

export function kioskPunchLabel(
  lang: KioskLang,
  eventType: AttendanceEventType,
): string {
  if (lang === 'ES') {
    return eventType === 'in' ? 'Entrada registrada' : 'Salida registrada'
  }
  return eventType === 'in' ? '출근 완료' : '퇴근 완료'
}

/** Kiosk 출근 / 퇴근 button. Unknown locale stays bilingual. */
export function kioskPunchButtonLabel(
  lang: KioskLang | null,
  eventType: AttendanceEventType,
): string {
  if (lang === 'ES') return eventType === 'in' ? 'Entrada' : 'Salida'
  if (lang === 'KR') return eventType === 'in' ? '출근' : '퇴근'
  return eventType === 'in' ? '출근 · Entrada' : '퇴근 · Salida'
}

const copy = {
  waiting: {
    KR: '다음 사람을 기다리는 중…',
    ES: 'Esperando a la siguiente persona…',
  },
  lookThenChoose: {
    KR: '등록된 직원이 카메라를 보면 출근과 퇴근 버튼이 나타납니다. 버튼을 눌러 기록합니다. 사진은 저장하지 않습니다.',
    ES: 'Cuando un empleado registrado mira a la cámara, aparecen Entrada y Salida. Pulse un botón para registrar. No se guardan fotos.',
  },
  choosePunch: {
    KR: '출근 또는 퇴근을 누르세요. 5초 안에 누르지 않으면 카메라로 돌아갑니다.',
    ES: 'Pulse Entrada o Salida. Si no pulsa en 5 segundos, vuelve la cámara.',
  },
  confirmSeconds: {
    KR: '남은 시간',
    ES: 'Tiempo restante',
  },
  checking: { KR: '확인 중…', ES: 'Comprobando…' },
  alignFace: {
    KR: '얼굴을 카메라 정면에 맞춰 주세요.',
    ES: 'Coloque el rostro frente a la cámara.',
  },
  modelsLoading: {
    KR: '얼굴 인식 준비 중…',
    ES: 'Preparando el reconocimiento facial…',
  },
  modelsFailed: {
    KR: '얼굴 인식 모델을 불러오지 못했습니다. 네트워크를 확인하세요.',
    ES: 'No se pudieron cargar los modelos de reconocimiento facial. Compruebe la red.',
  },
  cameraPermission: {
    KR: '카메라 권한이 필요합니다. 브라우저에서 카메라를 허용하세요.',
    ES: 'Se necesita permiso de cámara. Permita la cámara en el navegador.',
  },
  cameraMissing: {
    KR: '카메라를 찾을 수 없습니다. QR 출퇴근을 사용하세요.',
    ES: 'No se encontró la cámara. Use el registro QR.',
  },
  cameraOpenFailed: {
    KR: '카메라를 열 수 없습니다.',
    ES: 'No se pudo abrir la cámara.',
  },
  captureFailed: {
    KR: '촬영에 실패했습니다.',
    ES: 'No se pudo capturar el rostro.',
  },
  switchCamera: { KR: '카메라 전환', ES: 'Cambiar cámara' },
  punchFailed: {
    KR: '얼굴 출퇴근에 실패했습니다.',
    ES: 'No se pudo registrar la asistencia facial.',
  },
  notRecognized: {
    KR: '등록된 얼굴과 일치하지 않습니다. QR로 출퇴근하거나 다시 시도하세요.',
    ES: 'El rostro no coincide con un empleado registrado. Use el QR o inténtelo de nuevo.',
  },
  ambiguous: {
    KR: '얼굴이 여러 등록자와 비슷합니다. QR로 출퇴근하세요.',
    ES: 'El rostro se parece a más de un empleado registrado. Use el QR.',
  },
  invalidEmbedding: {
    KR: '얼굴 정보를 읽지 못했습니다. 다시 촬영하세요.',
    ES: 'No se pudo leer el rostro. Capture de nuevo.',
  },
  alreadyClocked: {
    KR: '같은 출퇴근이 방금 기록되었습니다. 잠시 후 다시 시도하세요.',
    ES: 'Esta entrada o salida acaba de registrarse. Espere un momento e inténtelo de nuevo.',
  },
  factoryClosed: {
    KR: '공장이 휴무인 날에는 출근할 수 없습니다.',
    ES: 'No se puede registrar la entrada en un día de cierre de fábrica.',
  },
  notAuthorized: { KR: '권한이 없습니다.', ES: 'No tiene permiso.' },
  siteMissing: {
    KR: '현장이 없거나 비활성입니다.',
    ES: 'El sitio no existe o está inactivo.',
  },
  sqlMissing: {
    KR: '얼굴 출퇴근 SQL이 아직 적용되지 않았습니다. QR로 출퇴근하세요.',
    ES: 'Aún no está aplicado el SQL de asistencia facial. Use el QR.',
  },
} as const

export type KioskCopyKey = keyof typeof copy

export function kioskText(
  key: KioskCopyKey,
  lang: KioskLang | null,
): string {
  if (lang === 'ES') return copy[key].ES
  if (lang === 'KR') return copy[key].KR
  return `${copy[key].KR}\n${copy[key].ES}`
}

/** Map an identify_face / clock_with_face / camera error to kiosk copy. Unknown locale stays bilingual. */
export function kioskFaceError(
  raw: string,
  locale: ProfileLocale | null,
): string {
  const lang = locale ? kioskLangFromLocale(locale) : null
  if (
    /identify_face/i.test(raw) ||
    /could not find the function/i.test(raw) ||
    /event_type required/i.test(raw) ||
    /출퇴근 SQL/.test(raw)
  ) {
    return kioskText('sqlMissing', lang)
  }
  if (/face not recognized/i.test(raw) || /등록된 얼굴과 일치하지 않습니다/.test(raw)) {
    return kioskText('notRecognized', lang)
  }
  if (/ambiguous face match/i.test(raw) || /여러 등록자/.test(raw)) {
    return kioskText('ambiguous', lang)
  }
  if (/invalid face embedding/i.test(raw) || /얼굴 정보를 읽지 못했습니다/.test(raw)) {
    return kioskText('invalidEmbedding', lang)
  }
  if (/already clocked/i.test(raw) || /같은 출퇴근이 방금/.test(raw)) {
    return kioskText('alreadyClocked', lang)
  }
  if (/factory closed/i.test(raw) || /공장이 휴무/.test(raw)) {
    return kioskText('factoryClosed', lang)
  }
  if (/not authorized/i.test(raw) || /권한이 없습니다/.test(raw)) {
    return kioskText('notAuthorized', lang)
  }
  if (/site not found/i.test(raw) || /현장이 없거나/.test(raw)) {
    return kioskText('siteMissing', lang)
  }
  if (/NotAllowed|Permission/i.test(raw) || /카메라 권한/.test(raw)) {
    return kioskText('cameraPermission', lang)
  }
  if (/NotFound|DevicesNotFound/i.test(raw) || /카메라를 찾을 수 없습니다/.test(raw)) {
    return kioskText('cameraMissing', lang)
  }
  if (/얼굴 인식 모델을 불러오지/.test(raw)) {
    return kioskText('modelsFailed', lang)
  }
  if (/카메라를 열 수 없습니다/.test(raw)) {
    return kioskText('cameraOpenFailed', lang)
  }
  if (raw.trim()) return lang ? raw : `${raw}`
  return kioskText('punchFailed', lang)
}

/** Idle dim stays on until a face is seen or a punch is in progress. Camera stays live. */
export function kioskScreenShouldDim(opts: {
  facePresent: boolean
  busy: boolean
  showingResult: boolean
}): boolean {
  return !opts.facePresent && !opts.busy && !opts.showingResult
}
