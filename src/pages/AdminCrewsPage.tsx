import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useAuth } from '../contexts/AuthContext'
import {
  assignEmployeeToCrew,
  loadCrewMembershipBoard,
  unassignEmployee,
  type ActiveMembership,
  type CrewMembershipBoard,
} from '../lib/crews'
import { canWriteAdmin, roleLabelKo } from '../lib/roles'
import { chicagoTodayYmd } from '../lib/time'
import { APP_TIMEZONE, type Crew } from '../types/database'

export function AdminCrewsPage() {
  const { profile } = useAuth()
  const canWrite = canWriteAdmin(profile?.role)
  const [asOf] = useState(() => chicagoTodayYmd())
  const [board, setBoard] = useState<CrewMembershipBoard | null>(null)
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  async function reload() {
    setLoading(true)
    setError(null)
    const { data, error: loadError } = await loadCrewMembershipBoard(asOf)
    setLoading(false)
    if (loadError) {
      setError(loadError)
      setBoard(null)
      return
    }
    setBoard(data)
  }

  useEffect(() => {
    let cancelled = false
    void loadCrewMembershipBoard(asOf).then(({ data, error: loadError }) => {
      if (cancelled) return
      setLoading(false)
      if (loadError) {
        setError(loadError)
        setBoard(null)
        return
      }
      setBoard(data)
    })
    return () => {
      cancelled = true
    }
  }, [asOf])

  async function onMove(employeeId: string, fullName: string, crewId: string) {
    if (!canWrite || !crewId) return
    setBusyId(employeeId)
    setError(null)
    setStatus(null)
    const { error: moveError } = await assignEmployeeToCrew(employeeId, crewId, asOf)
    setBusyId(null)
    if (moveError) {
      setError(moveError)
      return
    }
    const crewName = board?.crews.find((c) => c.id === crewId)?.name ?? 'crew'
    setStatus(`${fullName} → ${crewName} 이동 (${asOf} 기준).`)
    await reload()
  }

  async function onUnassign(employeeId: string, fullName: string) {
    if (!canWrite) return
    const ok = window.confirm(
      `${fullName}을(를) 오늘(${asOf}) 기준으로 조에서 해제할까요? 재배정 전까지 미배정으로 표시됩니다.`,
    )
    if (!ok) return
    setBusyId(employeeId)
    setError(null)
    setStatus(null)
    const { error: unassignError } = await unassignEmployee(employeeId, asOf)
    setBusyId(null)
    if (unassignError) {
      setError(unassignError)
      return
    }
    setStatus(`${fullName} 조 해제 (${asOf} 기준).`)
    await reload()
  }

  const crews = board?.crews ?? []
  const unassigned = board?.unassigned ?? []
  const memberCount = crews.reduce((n, c) => n + (board?.byCrew[c.id]?.length ?? 0), 0)

  return (
    <AppShell title="조 배정" roleLabel={roleLabelKo(profile?.role)}>
      <p className="back-link">
        <Link to="/admin">← 관리자 홈</Link>
      </p>

      <section className="panel">
        <h2>조 멤버십</h2>
        <p className="muted">
          인원을 조 간에 이동합니다. 변경 기준일 <strong>{asOf}</strong> (
          {APP_TIMEZONE}): 이전 멤버십은 어제 CT에 종료, 새 행은 오늘부터. 스케줄
          편집(조 × 날짜 day/night/off)과는 별개입니다.
          {!canWrite && (
            <>
              {' '}
              <strong>조회 전용</strong> (Master만 배정·이동 가능).
            </>
          )}
        </p>

        <div className="schedule-toolbar">
          <div className="btn-row">
            <button
              type="button"
              className="btn-secondary"
              disabled={loading || busyId !== null}
              onClick={() => void reload()}
            >
              {loading ? '불러오는 중…' : '새로고침'}
            </button>
          </div>
          <p className="muted" style={{ margin: 0 }}>
            {!loading && board
              ? `배정 ${memberCount} · 미배정 ${unassigned.length} · 조 ${crews.length}`
              : null}
          </p>
        </div>

        {error && (
          <p className="banner banner-error" role="alert">
            {error}
          </p>
        )}
        {status && (
          <p className="banner banner-success" role="status">
            {status}
          </p>
        )}
        {loading && <p className="muted">멤버십 불러오는 중…</p>}
        {!loading && crews.length === 0 && (
          <p className="banner banner-warn">
            활성 조가 없습니다. SQL Editor에서 <code>supabase/seed.sql</code> (Crew A–D)를
            실행하세요.
          </p>
        )}

        {!loading &&
          crews.map((crew) => (
            <CrewBlock
              key={crew.id}
              crew={crew}
              members={board?.byCrew[crew.id] ?? []}
              crews={crews}
              busyId={busyId}
              canWrite={canWrite}
              onMove={onMove}
              onUnassign={onUnassign}
            />
          ))}

        {!loading && (
          <div className="live-crew-block">
            <div className="live-crew-head">
              <h3>미배정</h3>
              <span className="pill">{unassigned.length}</span>
            </div>
            {unassigned.length === 0 ? (
              <p className="muted">모든 활성 직원이 조에 배정되어 있습니다.</p>
            ) : (
              <ul className="crew-member-list">
                {unassigned.map((emp) => (
                  <li key={emp.id} className="crew-member-row">
                    <span className="crew-member-name">{emp.full_name}</span>
                    {canWrite ? (
                      <label className="crew-member-action">
                        <span className="visually-hidden">
                          {emp.full_name} 조 배정
                        </span>
                        <select
                          className="slot-select"
                          value=""
                          disabled={busyId === emp.id}
                          onChange={(e) => {
                            const crewId = e.target.value
                            if (!crewId) return
                            void onMove(emp.id, emp.full_name, crewId)
                          }}
                        >
                          <option value="">배정…</option>
                          {crews.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    </AppShell>
  )
}

function CrewBlock({
  crew,
  members,
  crews,
  busyId,
  canWrite,
  onMove,
  onUnassign,
}: {
  crew: Crew
  members: ActiveMembership[]
  crews: Crew[]
  busyId: string | null
  canWrite: boolean
  onMove: (employeeId: string, fullName: string, crewId: string) => void
  onUnassign: (employeeId: string, fullName: string) => void
}) {
  const otherCrews = crews.filter((c) => c.id !== crew.id)

  return (
    <div className="live-crew-block">
      <div className="live-crew-head">
        <h3>{crew.name}</h3>
        <span className="pill">{members.length}</span>
      </div>
      {members.length === 0 ? (
        <p className="muted">멤버 없음.</p>
      ) : (
        <ul className="crew-member-list">
          {members.map((m) => (
            <li key={m.id} className="crew-member-row">
              <span className="crew-member-name">{m.full_name}</span>
              {canWrite ? (
                <div className="crew-member-actions">
                  <label className="crew-member-action">
                    <span className="visually-hidden">{m.full_name} 이동</span>
                    <select
                      className="slot-select"
                      value=""
                      disabled={busyId === m.employee_id}
                      onChange={(e) => {
                        const crewId = e.target.value
                        if (!crewId) return
                        void onMove(m.employee_id, m.full_name, crewId)
                      }}
                    >
                      <option value="">이동…</option>
                      {otherCrews.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="btn-secondary btn-compact"
                    disabled={busyId === m.employee_id}
                    onClick={() => void onUnassign(m.employee_id, m.full_name)}
                  >
                    해제
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
