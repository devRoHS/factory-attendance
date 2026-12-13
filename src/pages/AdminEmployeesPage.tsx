import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import {
  createStaffAccount,
  listCrewOptions,
  listStaffDirectory,
  type CreateAccountResult,
  type ProvisionableRole,
  type StaffDirectoryRow,
} from '../lib/employees'
import { APP_TIMEZONE } from '../types/database'

export function AdminEmployeesPage() {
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
    <AppShell title="Accounts" roleLabel="Admin">
      <p className="back-link">
        <Link to="/admin">← Admin home</Link>
      </p>

      <section className="panel">
        <h2>Create account</h2>
        <p className="muted">
          Creates a Supabase Auth login with the <strong>email you type</strong>{' '}
          (full address). Choose <strong>employee</strong> or{' '}
          <strong>admin</strong> (kiosk stays Dashboard-only). Give the email
          and temporary password to the person off-band.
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
              placeholder="e.g. Kim Minsoo"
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
              placeholder="e.g. minsoo@example.com"
            />
            <span className="field-hint">
              Use the full email the person will type on the login page. No
              domain is added for you.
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
              placeholder="Share once, then ask them to keep private"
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
              Employee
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
              Admin
            </label>
          </fieldset>
          {role === 'employee' && (
            <label>
              Crew (optional)
              <select
                value={crewId}
                onChange={(e) => setCrewId(e.target.value)}
                disabled={submitting}
              >
                <option value="">Unassigned — set later on Crews</option>
                {crews.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <span className="field-hint">
                If chosen, membership starts today ({APP_TIMEZONE}).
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
              Shown once here. Password is not stored in this list.
            </p>
            <dl className="cred-dl">
              <div>
                <dt>Name</dt>
                <dd>{created.full_name}</dd>
              </div>
              <div>
                <dt>Role</dt>
                <dd>{created.role}</dd>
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
              Manage crews
            </Link>
          </div>
        </div>
        <p className="muted">
          Employees and admins (not kiosk). Move employees between crews on{' '}
          <Link to="/admin/crews">Crew membership</Link>.
        </p>

        {loading && <p className="muted">Loading directory…</p>}
        {!loading && rows.length === 0 && (
          <p className="banner banner-warn">
            No staff profiles yet. Create one above (after deploying the Edge
            Function and running the directory SQL).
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
                  <th>Crew</th>
                  <th>Active</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.full_name}</td>
                    <td>
                      <code>{row.email || '—'}</code>
                    </td>
                    <td>{row.role}</td>
                    <td>
                      {row.role === 'employee'
                        ? (row.crew_name ?? 'Unassigned')
                        : '—'}
                    </td>
                    <td>{row.is_active ? 'Yes' : 'No'}</td>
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
