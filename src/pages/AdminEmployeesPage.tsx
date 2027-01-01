import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AdminShell } from '../components/AdminShell'
import { useAuth } from '../contexts/AuthContext'
import {
  createStaffAccount,
  listCrewOptions,
  listStaffDirectory,
  type CreateAccountResult,
  type ProvisionableRole,
  type StaffDirectoryRow,
} from '../lib/employees'
import { canAccessAccounts } from '../lib/roles'
import { listFaceEnrollment } from '../lib/face'
import { FaceEnrollPanel } from '../components/FaceEnrollPanel'
import { APP_TIMEZONE, type ProfileLocale } from '../types/database'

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

/** Master-only Accounts page — create employee/admin with KR|EN locale. */
export function AdminEmployeesPage() {
  const { profile } = useAuth()
  const canWrite = canAccessAccounts(profile?.role)
  const [rows, setRows] = useState<StaffDirectoryRow[]>([])
  const [crews, setCrews] = useState<{ id: string; name: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [directoryFailed, setDirectoryFailed] = useState(false)
  const [created, setCreated] = useState<CreateAccountResult | null>(null)

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<ProvisionableRole>('employee')
  const [locale, setLocale] = useState<ProfileLocale>('KR')
  const [crewId, setCrewId] = useState('')
  const [enrolledAtById, setEnrolledAtById] = useState<Record<string, string>>({})
  const [enrollTarget, setEnrollTarget] = useState<StaffDirectoryRow | null>(null)

  async function reload() {
    setLoading(true)
    setError(null)
    setDirectoryFailed(false)
    const [dir, crewRes, faceRes] = await Promise.all([
      listStaffDirectory(),
      listCrewOptions(),
      listFaceEnrollment(),
    ])
    setLoading(false)
    if (dir.error) {
      setError(dir.error)
      setDirectoryFailed(true)
      setRows([])
    } else {
      setRows(dir.data)
    }
    if (crewRes.error) {
      setError((prev) => prev ?? crewRes.error)
    } else {
      setCrews(crewRes.data)
    }
    if (faceRes.error) {
      setError((prev) => prev ?? faceRes.error)
      setEnrolledAtById({})
    } else {
      const next: Record<string, string> = {}
      for (const row of faceRes.data) next[row.employee_id] = row.enrolled_at
      setEnrolledAtById(next)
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
      locale,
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
    setLocale('KR')
    await reload()
  }

  return (
    <AdminShell>
      <section className="panel">
        <h2>Create account</h2>
        <p className="muted">
          Creates a Supabase Auth login with the <strong>email</strong> you
          enter. Role is <strong>직원</strong> (employee) or{' '}
          <strong>관리자</strong> (admin) — kiosk stays Dashboard-only. Choose{' '}
          <strong>KR</strong> or <strong>EN</strong> for that user’s UI
          language. Share email + temporary password off-band. Master accounts
          are not created here — promote via SQL.
        </p>

        <form onSubmit={onSubmit} className="stack employee-create-form">
          <label>
            Display name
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
            Email / login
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
              Full email as typed on the login screen. No domain is appended.
            </span>
          </label>
          <label>
            Temporary password
            <input
              type="text"
              autoComplete="new-password"
              spellCheck={false}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
              disabled={submitting}
              placeholder="Share once, then ask them to keep it private"
            />
          </label>
          <fieldset className="role-fieldset">
            <legend>Role</legend>
            <label className="role-option">
              <input
                type="radio"
                name="role"
                value="employee"
                checked={role === 'employee'}
                onChange={() => setRole('employee')}
                disabled={submitting}
              />
              직원 (employee)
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
              관리자 (admin)
            </label>
          </fieldset>
          <fieldset className="role-fieldset">
            <legend>Nationality / locale</legend>
            <label className="role-option">
              <input
                type="radio"
                name="locale"
                value="KR"
                checked={locale === 'KR'}
                onChange={() => setLocale('KR')}
                disabled={submitting}
              />
              KR — Korean UI
            </label>
            <label className="role-option">
              <input
                type="radio"
                name="locale"
                value="EN"
                checked={locale === 'EN'}
                onChange={() => setLocale('EN')}
                disabled={submitting}
              />
              EN — English UI
            </label>
            <span className="field-hint">
              Stored on <code>profiles.locale</code>. Existing users without a
              value default to KR.
            </span>
          </fieldset>
          {role === 'employee' && (
            <label>
              Crew (optional)
              <select
                value={crewId}
                onChange={(e) => setCrewId(e.target.value)}
                disabled={submitting}
              >
                <option value="">Unassigned — set later under 조 배정</option>
                {crews.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <span className="field-hint">
                Membership starts today ({APP_TIMEZONE}) when selected.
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
              {submitting ? 'Creating…' : 'Create account'}
            </button>
          </div>
        </form>

        {created && (
          <div className="banner banner-success credentials-once" role="status">
            <p className="success-label">Account created — copy now</p>
            <p className="muted" style={{ marginTop: 0 }}>
              Shown once. The password is not stored in the directory.
            </p>
            <dl className="cred-dl">
              <div>
                <dt>Name</dt>
                <dd>{created.full_name}</dd>
              </div>
              <div>
                <dt>Role</dt>
                <dd>{directoryRoleLabel(created.role)}</dd>
              </div>
              <div>
                <dt>Locale</dt>
                <dd>{created.locale}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>
                  <code>{created.email}</code>
                </dd>
              </div>
              <div>
                <dt>Temporary password</dt>
                <dd>
                  <code>{created.temporary_password}</code>
                </dd>
              </div>
              {created.crew_name && (
                <div>
                  <dt>Crew</dt>
                  <dd>{created.crew_name}</dd>
                </div>
              )}
            </dl>
            <button
              type="button"
              className="btn-secondary btn-compact"
              onClick={() => setCreated(null)}
            >
              Dismiss
            </button>
          </div>
        )}
      </section>

      {enrollTarget && enrollTarget.role === 'employee' && (
        <FaceEnrollPanel
          employeeId={enrollTarget.id}
          employeeName={enrollTarget.full_name}
          enrolledAt={enrolledAtById[enrollTarget.id] ?? null}
          onDone={() => {
            void reload()
          }}
          onCancel={() => setEnrollTarget(null)}
        />
      )}

      <section className="panel panel-spaced">
        <div className="schedule-toolbar">
          <h2 style={{ margin: 0 }}>Staff directory</h2>
          <div className="btn-row">
            <button
              type="button"
              className="btn-secondary"
              disabled={loading}
              onClick={() => void reload()}
            >
              {loading ? 'Loading…' : 'Refresh'}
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
          직원 · 관리자 · Master (키오스크 제외). Move crews under{' '}
          <Link to="/admin/crews">조 배정</Link>.
        </p>

        {loading && <p className="muted">Loading directory…</p>}
        {!loading && directoryFailed && (
          <p className="banner banner-warn">
            Staff directory failed to load. 얼굴 등록 appears after the list
            loads. Fix the error above, then tap Refresh.
          </p>
        )}
        {!loading && !directoryFailed && rows.length === 0 && (
          <p className="banner banner-warn">
            No staff profiles yet. Deploy the Edge Function, apply the locale
            migration, then create accounts here.
          </p>
        )}
        {!loading && rows.length > 0 && (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Locale</th>
                  <th>Crew</th>
                  <th>Active</th>
                  <th>얼굴</th>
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
                    <td>{row.locale}</td>
                    <td>
                      {row.role === 'employee'
                        ? (row.crew_name ?? '미배정')
                        : '—'}
                    </td>
                    <td>{row.is_active ? '예' : '아니오'}</td>
                    <td>
                      {row.role === 'employee' && row.is_active ? (
                        <button
                          type="button"
                          className="btn-secondary btn-compact"
                          onClick={() => setEnrollTarget(row)}
                        >
                          {enrolledAtById[row.id] ? '재등록' : '등록'}
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AdminShell>
  )
}
