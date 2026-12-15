import { Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { canWriteAdmin, roleLabelKo } from '../lib/roles'
import { APP_TIMEZONE } from '../types/database'
import { AppShell } from '../components/AppShell'

export function AdminHomePage() {
  const { profile } = useAuth()
  const canWrite = canWriteAdmin(profile?.role)

  return (
    <AppShell title="관리자" roleLabel={roleLabelKo(profile?.role)}>
      <section className="panel">
        <h2>안녕하세요{profile ? `, ${profile.full_name}` : ''}</h2>
        <p className="muted">
          조·스케줄·출결을 관리합니다. 업무일 기준:{' '}
          <strong>{APP_TIMEZONE}</strong>.
          {!canWrite && (
            <>
              {' '}
              <strong>조회 전용</strong> — 변경은 Master만 가능합니다.
            </>
          )}
        </p>
        <nav className="admin-nav">
          <Link to="/admin/employees">계정</Link>
          <Link to="/admin/live">실시간 현황</Link>
          <Link to="/admin/history">이력</Link>
          <Link to="/admin/export">엑셀 / CSV 내보내기</Link>
          <Link to="/admin/schedule">스케줄 편집</Link>
          <Link to="/admin/crews">조 배정</Link>
          <Link to="/admin/qr">QR 키오스크</Link>
        </nav>
        <ul className="placeholder-list">
          <li>계정 — 직원·관리자 로그인 발급 (키오스크 제외){!canWrite ? ' · 조회만' : ''}</li>
          <li>실시간 현황 — 오늘(CT) 조 / 주간·야간</li>
          <li>이력 — 직원·조·현장·기간 필터</li>
          <li>내보내기 — 기간별 출퇴근·시간 요약 CSV</li>
          <li>스케줄 편집 — 4조 × 주간 day/night/off{!canWrite ? ' · 조회만' : ''}</li>
          <li>조 배정 — 인원 이동{!canWrite ? ' · 조회만' : ''}</li>
          <li>입구 폰용 전체화면 회전 QR{!canWrite ? ' · 발급은 Master/키오스크' : ''}</li>
        </ul>
        <p className="muted">
          직원 계정은 <Link to="/admin/employees">계정</Link>에서 발급합니다
          (자가 가입 없음). 키오스크 계정은 Supabase Dashboard에서 만듭니다 —
          README 참고.
        </p>
      </section>
    </AppShell>
  )
}
