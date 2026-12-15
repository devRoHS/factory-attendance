import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useAuth } from '../contexts/AuthContext'
import {
  createStaffAccount,
  listCrewOptions,
  listStaffDirectory,
  type CreateAccountResult,
  type ProvisionableRole,
  type StaffDirectoryRow,
} from '../lib/employees'
import { canWriteAdmin, roleLabelKo } from '../lib/roles'
import { APP_TIMEZONE } from '../types/database'

function directoryRoleLabel(role: string): string {
  switch (role) {
    case 'master':
      return 'Master'
    case 'admin':
      return '관리자'
    case 'employee':
      return '직원'
    default:
      return role
  }
}

export function AdminEmployeesPage() {
  const { profile } = useAuth()
  const canWrite = canWriteAdmin(profile?.role)
  const [rows, setRows] = useState<StaffDirectoryRow[]>([])
  const [crews, setCrews] = useState<{ id: string; name: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<CreateAccountResult | null>(null)

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<ProvisionableRole>('employee')
  const [crewId, setCrewId] = useState('')

  async function reload() {
    setLoading(true)
    setError(null)
    const [dir, crewRes] = await Promise.all([
      listStaffDirectory(),
      listCrewOptions(),
    ])
    setLoading(false)
    if (dir.error) {
      setError(dir.error)
      setRows([])
    } else {
      setRows(dir.data)
    }
    if (crewRes.error) {
      setError((prev) => prev ?? crewRes.error)
    } else {
      setCrews(crewRes.data)
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!canWrite) return
    setSubmitting(true)
    setError(null)
    setCreated(null)
    const { data, error: createError } = await createStaffAccount({
      fullName,
      email,
      password,
      role,
      crewId: role === 'employee' ? crewId || null : null,
    })
    setSubmitting(false)
    if (createError || !data) {
      setError(createError ?? 'Create failed')
      return
    }
    setCreated(data)
    setFullName('')
    setEmail('')
    setPassword('')
    setCrewId('')
    setRole('employee')
    await reload()
  }

  return (
    <AppShell title="계정" roleLabel={roleLabelKo(profile?.role)}>
      <p className="back-link">
        <Link to="/admin">← 관리자 홈</Link>
      </p>

      {canWrite ? (
        <section className="panel">
          <h2>계정 만들기</h2>
          <p className="muted">
            입력한 <strong>이메일</strong>로 Supabase Auth 로그인을 만듭니다.
            역할은 <strong>직원</strong> 또는 <strong>관리자</strong> (키오스크는
            Dashboard 전용). 이메일·임시 비밀번호를 오프라인으로 전달하세요.
            Master 계정은 UI에서 만들지 않습니다 — SQL로 승격하세요.
          </p>

          <form onSubmit={onSubmit} className="stack employee-create-form">
            <label>
              표시 이름
              <input
                type="text"
                autoComplete="off"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                disabled={submitting}
                placeholder="예: 김민수"
              />
            </label>
            <label>
              이메일 / 로그인
              <input
                type="email"
                autoComplete="off"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={submitting}
                placeholder="예: minsoo@example.com"
              />
              <span className="field-hint">
                로그인 화면에 입력할 전체 이메일을 쓰세요. 도메인을 자동으로
                붙이지 않습니다.
              </span>
            </label>
            <label>
              임시 비밀번호
              <input
                type="text"
                autoComplete="new-password"
                spellCheck={false}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                disabled={submitting}
                placeholder="한 번 공유 후 개인 보관 요청"
              />
            </label>
            <fieldset className="role-fieldset">
              <legend>역할</legend>
              <label className="role-option">
                <input
                  type="radio"
                  name="role"
                  value="employee"
                  checked={role === 'employee'}
                  onChange={() => setRole('employee')}
                  disabled={submitting}
                />
                직원
              </label>
              <label className="role-option">
                <input
                  type="radio"
                  name="role"
                  value="admin"
                  checked={role === 'admin'}
                  onChange={() => {
                    setRole('admin')
                    setCrewId('')
                  }}
                  disabled={submitting}
                />
                관리자
              </label>
            </fieldset>
            {role === 'employee' && (
              <label>
                조 (선택)
                <select
                  value={crewId}
                  onChange={(e) => setCrewId(e.target.value)}
                  disabled={submitting}
                >
                  <option value="">미배정 — 나중에 조 배정에서 설정</option>
                  {crews.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <span className="field-hint">
                  선택 시 멤버십은 오늘({APP_TIMEZONE})부터 시작됩니다.
                </span>
              </label>
            )}

            {error && (
              <p className="banner banner-error" role="alert">
                {error}
              </p>
            )}

            <div className="btn-row">
              <button type="submit" className="btn-primary" disabled={submitting}>
                {submitting ? '만드는 중…' : '계정 만들기'}
              </button>
            </div>
          </form>

          {created && (
            <div className="banner banner-success credentials-once" role="status">
              <p className="success-label">계정 생성됨 — 지금 복사하세요</p>
              <p className="muted" style={{ marginTop: 0 }}>
                여기 한 번만 표시됩니다. 비밀번호는 목록에 저장되지 않습니다.
              </p>
              <dl className="cred-dl">
                <div>
                  <dt>이름</dt>
                  <dd>{created.full_name}</dd>
                </div>
                <div>
                  <dt>역할</dt>
                  <dd>{directoryRoleLabel(created.role)}</dd>
                </div>
                <div>
                  <dt>이메일</dt>
                  <dd>
                    <code>{created.email}</code>
                  </dd>
                </div>
                <div>
                  <dt>임시 비밀번호</dt>
                  <dd>
                    <code>{created.temporary_password}</code>
                  </dd>
                </div>
                {created.crew_name && (
                  <div>
                    <dt>조</dt>
                    <dd>{created.crew_name}</dd>
                  </div>
                )}
              </dl>
              <button
                type="button"
                className="btn-secondary btn-compact"
                onClick={() => setCreated(null)}
              >
                닫기
              </button>
            </div>
          )}
        </section>
      ) : (
        <section className="panel">
          <h2>계정 · 권한 조회</h2>
          <p className="muted">
            조회 전용입니다. 계정 생성·역할 변경은 Master만 할 수 있습니다.
          </p>
          {error && (
            <p className="banner banner-error" role="alert">
              {error}
            </p>
          )}
        </section>
      )}

      <section className={`panel ${canWrite ? 'panel-spaced' : 'panel-spaced'}`}>
        <div className="schedule-toolbar">
          <h2 style={{ margin: 0 }}>직원 디렉터리</h2>
          <div className="btn-row">
            <button
              type="button"
              className="btn-secondary"
              disabled={loading}
              onClick={() => void reload()}
            >
              {loading ? '불러오는 중…' : '새로고침'}
            </button>
            <Link
              to="/admin/crews"
              className="btn-secondary"
              style={{ textDecoration: 'none' }}
            >
              조 배정
            </Link>
          </div>
        </div>
        <p className="muted">
          직원·관리자·Master (키오스크 제외). 조 이동은{' '}
          <Link to="/admin/crews">조 배정</Link>에서.
        </p>

        {loading && <p className="muted">디렉터리 불러오는 중…</p>}
        {!loading && rows.length === 0 && (
          <p className="banner banner-warn">
            직원 프로필이 없습니다. Edge Function 배포·디렉터리 SQL 적용 후
            Master가 계정을 만드세요.
          </p>
        )}
        {!loading && rows.length > 0 && (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>이름</th>
                  <th>이메일</th>
                  <th>역할</th>
                  <th>조</th>
                  <th>활성</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.full_name}</td>
                    <td>
                      <code>{row.email || '—'}</code>
                    </td>
                    <td>{directoryRoleLabel(row.role)}</td>
                    <td>
                      {row.role === 'employee'
                        ? (row.crew_name ?? '미배정')
                        : '—'}
                    </td>
                    <td>{row.is_active ? '예' : '아니오'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppShell>
  )
}
