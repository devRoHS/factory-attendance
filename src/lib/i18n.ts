import type { ShiftSlot } from '../types/database'

/** Profile-stored UI locale. Existing rows without a value default to KR. */
export type UiLocale = 'KR' | 'EN'

export function normalizeLocale(value: string | null | undefined): UiLocale {
  return value === 'EN' ? 'EN' : 'KR'
}

const enWeekdayLong = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]
const enWeekdayShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const enMonth = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

const koWeekdayLong = [
  '일요일',
  '월요일',
  '화요일',
  '수요일',
  '목요일',
  '금요일',
  '토요일',
]
const koWeekdayShort = ['일', '월', '화', '수', '목', '금', '토']

type MessageKey =
  | 'navHome'
  | 'navSchedule'
  | 'navHistory'
  | 'navAria'
  | 'session'
  | 'extend'
  | 'signOut'
  | 'hello'
  | 'helloNamed'
  | 'todayShift'
  | 'loading'
  | 'noCrew'
  | 'qrToken'
  | 'qrPlaceholder'
  | 'clockIn'
  | 'clockingIn'
  | 'clockOut'
  | 'clockingOut'
  | 'qrHint'
  | 'tokenRequired'
  | 'clockInDone'
  | 'clockOutDone'
  | 'weekSchedule'
  | 'recentAttendance'
  | 'noAttendanceYet'
  | 'clockInShort'
  | 'clockOutShort'
  | 'working'
  | 'inProgress'
  | 'ok'
  | 'beforeWork'
  | 'offWork'
  | 'onDuty'
  | 'mySchedule'
  | 'scheduleHint'
  | 'prevWeek'
  | 'thisWeek'
  | 'nextWeek'
  | 'noActiveCrew'
  | 'crew'
  | 'today'
  | 'myHistory'
  | 'prevMonth'
  | 'nextMonth'
  | 'workedDays'
  | 'totalHours'
  | 'late'
  | 'daysUnit'
  | 'timesUnit'
  | 'noMonthAttendance'
  | 'historyFootnote'
  | 'slotDay'
  | 'slotNight'
  | 'slotOff'
  | 'slotClosed'
  | 'slotTbd'
  | 'slotNone'
  | 'slotShortDay'
  | 'slotShortNight'
  | 'slotShortOff'
  | 'slotShortClosed'

const messages: Record<UiLocale, Record<MessageKey, string>> = {
  KR: {
    navHome: '홈',
    navSchedule: '스케줄',
    navHistory: '내 기록',
    navAria: '직원 메뉴',
    session: '세션',
    extend: '연장',
    signOut: '로그아웃',
    hello: '안녕하세요',
    helloNamed: '{name}님, 안녕하세요',
    todayShift: '오늘 근무',
    loading: '불러오는 중…',
    noCrew: '조 배정 없음',
    qrToken: 'QR 토큰',
    qrPlaceholder: '입구 QR 토큰 붙여넣기',
    clockIn: 'QR 스캔하고 출근',
    clockingIn: '출근 처리 중…',
    clockOut: '퇴근하기',
    clockingOut: '퇴근 처리 중…',
    qrHint: '사무실 화면의 QR을 스캔하면 기록됩니다',
    tokenRequired: '입구 화면의 QR 토큰을 입력하거나 붙여 넣으세요.',
    clockInDone: '출근 완료',
    clockOutDone: '퇴근 완료',
    weekSchedule: '이번 주 스케줄',
    recentAttendance: '최근 출결',
    noAttendanceYet: '출결 기록이 아직 없습니다.',
    clockInShort: '출근',
    clockOutShort: '퇴근',
    working: '근무중',
    inProgress: '진행중',
    ok: '정상',
    beforeWork: '출근 전',
    offWork: '퇴근',
    onDuty: '근무중',
    mySchedule: '내 스케줄',
    scheduleHint: '선택한 주의 조 스케줄 ({tz}).',
    prevWeek: '← 이전 주',
    thisWeek: '이번 주',
    nextWeek: '다음 주 →',
    noActiveCrew: '아직 활성 조에 없습니다. 관리자에게 조 배정을 요청하세요.',
    crew: '조',
    today: '오늘',
    myHistory: '내 출결 기록',
    prevMonth: '이전 달',
    nextMonth: '다음 달',
    workedDays: '근무일',
    totalHours: '총 근무',
    late: '지각',
    daysUnit: '일',
    timesUnit: '회',
    noMonthAttendance: '이달 출결 기록이 없습니다.',
    historyFootnote: '기록이 다르면 관리자에게 수정을 요청하세요.',
    slotDay: '주간',
    slotNight: '야간',
    slotOff: '휴일',
    slotClosed: '공장휴무',
    slotTbd: '미정',
    slotNone: '배정 없음',
    slotShortDay: '주',
    slotShortNight: '야',
    slotShortOff: '휴',
    slotShortClosed: '공',
  },
  EN: {
    navHome: 'Home',
    navSchedule: 'Schedule',
    navHistory: 'My records',
    navAria: 'Employee menu',
    session: 'Session',
    extend: 'Extend',
    signOut: 'Sign out',
    hello: 'Hello',
    helloNamed: 'Hello, {name}',
    todayShift: 'Today’s shift',
    loading: 'Loading…',
    noCrew: 'No crew assigned',
    qrToken: 'QR token',
    qrPlaceholder: 'Paste entrance QR token',
    clockIn: 'Scan QR to clock in',
    clockingIn: 'Clocking in…',
    clockOut: 'Clock out',
    clockingOut: 'Clocking out…',
    qrHint: 'Scan the office QR to record attendance',
    tokenRequired: 'Enter or paste the entrance QR token.',
    clockInDone: 'Clocked in',
    clockOutDone: 'Clocked out',
    weekSchedule: 'This week',
    recentAttendance: 'Recent attendance',
    noAttendanceYet: 'No attendance records yet.',
    clockInShort: 'In',
    clockOutShort: 'Out',
    working: 'On duty',
    inProgress: 'In progress',
    ok: 'OK',
    beforeWork: 'Not clocked in',
    offWork: 'Clocked out',
    onDuty: 'On duty',
    mySchedule: 'My schedule',
    scheduleHint: 'Crew schedule for the selected week ({tz}).',
    prevWeek: '← Previous week',
    thisWeek: 'This week',
    nextWeek: 'Next week →',
    noActiveCrew: 'You are not on an active crew. Ask an admin to assign you.',
    crew: 'Crew',
    today: 'Today',
    myHistory: 'My attendance',
    prevMonth: 'Previous month',
    nextMonth: 'Next month',
    workedDays: 'Days worked',
    totalHours: 'Total hours',
    late: 'Late',
    daysUnit: 'd',
    timesUnit: '×',
    noMonthAttendance: 'No attendance this month.',
    historyFootnote: 'If a record looks wrong, ask an admin to correct it.',
    slotDay: 'Day',
    slotNight: 'Night',
    slotOff: 'Off',
    slotClosed: 'Factory closed',
    slotTbd: 'TBD',
    slotNone: 'Unassigned',
    slotShortDay: 'D',
    slotShortNight: 'N',
    slotShortOff: 'Off',
    slotShortClosed: 'C',
  },
}

export function t(
  locale: UiLocale,
  key: MessageKey,
  vars?: Record<string, string>,
): string {
  let text = messages[locale][key] ?? messages.KR[key]
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, v)
    }
  }
  return text
}

export function slotLabelI18n(
  locale: UiLocale,
  slot: ShiftSlot | null | undefined,
): string {
  if (!slot) return t(locale, 'slotTbd')
  if (slot === 'day') return t(locale, 'slotDay')
  if (slot === 'night') return t(locale, 'slotNight')
  if (slot === 'closed') return t(locale, 'slotClosed')
  return t(locale, 'slotOff')
}

export function slotShortLabelI18n(
  locale: UiLocale,
  slot: ShiftSlot | null | undefined,
): string {
  if (slot === 'day') return t(locale, 'slotShortDay')
  if (slot === 'night') return t(locale, 'slotShortNight')
  if (slot === 'off') return t(locale, 'slotShortOff')
  if (slot === 'closed') return t(locale, 'slotShortClosed')
  return '—'
}

export function slotHoursLabelI18n(
  locale: UiLocale,
  slot: ShiftSlot | null | undefined,
): string {
  if (slot === 'day') return '06:00 – 18:00'
  if (slot === 'night') return '18:00 – 06:00'
  if (slot === 'off') return t(locale, 'slotOff')
  if (slot === 'closed') return t(locale, 'slotClosed')
  return t(locale, 'slotNone')
}

function parseYmdParts(ymd: string): { y: number; m: number; d: number; dow: number } {
  const [ys, ms, ds] = ymd.split('-')
  const y = Number(ys)
  const m = Number(ms)
  const d = Number(ds)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return { y, m, d, dow }
}

/** Long calendar label for employee greeting / headers. */
export function formatYmdLongI18n(locale: UiLocale, ymd: string): string {
  const { m, d, dow } = parseYmdParts(ymd)
  if (locale === 'EN') {
    return `${enWeekdayLong[dow]}, ${enMonth[m - 1]} ${d}`
  }
  return `${m}월 ${d}일 ${koWeekdayLong[dow]}`
}

/** Short day row label. */
export function formatYmdShortI18n(locale: UiLocale, ymd: string): string {
  const { m, d, dow } = parseYmdParts(ymd)
  if (locale === 'EN') {
    return `${m}/${d} ${enWeekdayShort[dow]}`
  }
  return `${m}/${d} ${koWeekdayShort[dow]}`
}

export function formatYearMonthI18n(
  locale: UiLocale,
  year: number,
  month: number,
): string {
  if (locale === 'EN') {
    return `${enMonth[month - 1]} ${year}`
  }
  return `${year}년 ${month}월`
}

/** Mon–Sun short weekday labels for the week strip. */
export function weekdayShortFromMonday(locale: UiLocale): string[] {
  if (locale === 'EN') {
    return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  }
  return ['월', '화', '수', '목', '금', '토', '일']
}
