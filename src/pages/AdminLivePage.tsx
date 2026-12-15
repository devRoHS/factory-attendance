import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AdminShell } from '../components/AdminShell'
import { useAuth } from '../contexts/AuthContext'
import {
  liveStatusLabel,
  loadLiveStatus,
  recordDeskPunch,
  type LiveClockStatus,
  type LiveCrewGroup,
  type LiveMemberRow,
} from '../lib/attendance'
import { listActiveSites } from '../lib/clock'
import { canDeskPunch } from '../lib/roles'
import { slotHoursLabel, slotLabel } from '../lib/schedule'
import {
  chicagoDatetimeLocalToIso,
  chicagoNowDatetimeLocal,
  chicagoTodayYmd,
  formatChicagoDateTime,
  formatChicagoHm,
  formatYmdKoLong,
} from '../lib/time'
import { type AttendanceEventType, type Site } from '../types/database'

function statusClass(status: LiveClockStatus, late: boolean): string {
  if (late && (status === 'clocked_in' || status === 'clocked_out')) {
    return 'pill-status pill-warn'
  }
  switch (status) {
    case 'clocked_in':
      return 'pill-status pill-ok'
    case 'clocked_out':
      return 'pill-status pill-off'
    case 'not_in':
      return 'pill-status pill-absent'
    case 'off':
      return 'pill-status pill-off'
  }
}

function statusLabel(status: LiveClockStatus, late: boolean): string {
  const base = liveStatusLabel(status)
  if (late && (status === 'clocked_in' || status === 'clocked_out')) {
    return `${base} · 지각`
  }
  return base
}

type FlatRow = LiveMemberRow & {
  crewId: string
  crewName: string
  slot: LiveCrewGroup['slot']
}

export function AdminLivePage() {
  const { profile } = useAuth()
  const allowPunch = canDeskPunch(profile?.role)

  const [workDate] = useState(() => chicagoTodayYmd())
  const [groups, setGroups] = useState<LiveCrewGroup[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshedAt, setRefreshedAt] = useState<string | null>(null)

  const [sites, setSites] = useState<Site[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [siteId, setSiteId] = useState('')
  const [recordedLocal, setRecordedLocal] = useState(() => chicagoNowDatetimeLocal())
  const [punching, setPunching] = useState<AttendanceEventType | null>(null)
  const [punchError, setPunchError] = useState<string | null>(null)
  const [punchOk, setPunchOk] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void loadLiveStatus(workDate).then(({ data, error: loadError }) => {
      if (cancelled) return
      setLoading(false)
      if (loadError) {
        setError(loadError)
        setGroups([])
        return
      }
      setGroups(data)
      setRefreshedAt(new Date().toISOString())
    })
    return () => {
      cancelled = true
    }
  }, [workDate])

  useEffect(() => {
    if (!allowPunch) return
    let cancelled = false
    void listActiveSites().then(({ data, error: siteError }) => {
      if (cancelled) return
      if (siteError) {
        setPunchError(siteError)
        return
      }
      setSites(data)
      if (data.length > 0) {
        setSiteId((prev) => prev || data[0].id)
      }
    })
    return () => {
      cancelled = true
    }
  }, [allowPunch])

  async function refreshLive(opts?: { soft?: boolean }) {
    if (!opts?.soft) {
      setLoading(true)
      setError(null)
    }
    const { data, error: loadError } = await loadLiveStatus(workDate)
    if (!opts?.soft) setLoading(false)
    if (loadError) {
      setError(loadError)
      if (!opts?.soft) setGroups([])
      return
    }
    setGroups(data)
    setRefreshedAt(new Date().toISOString())
  }

  async function onRefresh() {
    await refreshLive()
  }

  function toggleSelected(employeeId: string) {
    setSelectedIds((prev) =>
      prev.includes(employeeId)
        ? prev.filter((id) => id !== employeeId)
        : [...prev, employeeId],
    )
    setPunchError(null)
    setPunchOk(null)
  }

  function addSelected(employeeId: string) {
    if (!employeeId) return
    setSelectedIds((prev) =>
      prev.includes(employeeId) ? prev : [...prev, employeeId],
    )
    setPunchError(null)
    setPunchOk(null)
  }

  function removeSelected(employeeId: string) {
    setSelectedIds((prev) => prev.filter((id) => id !== employeeId))
    setPunchError(null)
    setPunchOk(null)
  }

  function clearSelected() {
    setSelectedIds([])
    setPunchError(null)
    setPunchOk(null)
  }

  async function onPunch(eventType: AttendanceEventType) {
    setPunchError(null)
    setPunchOk(null)
    if (selectedIds.length === 0) {
      setPunchError('직원을 선택하세요. (표에서 여러 명 선택 가능)')
      return
    }
    if (!siteId) {
      setPunchError('현장을 선택하세요.')
      return
    }
    if (!recordedLocal.trim()) {
      setPunchError('기록 시각을 입력하세요.')
      return
    }

    let recordedAtIso: string
    try {
      recordedAtIso = chicagoDatetimeLocalToIso(recordedLocal)
    } catch {
      setPunchError('기록 시각 형식이 올바르지 않습니다.')
      return
    }

    const label = eventType === 'in' ? '출근' : '퇴근'
    const nameById = new Map(flat.map((m) => [m.employeeId, m.fullName]))

    setPunching(eventType)
    const results = await Promise.all(
      selectedIds.map((employeeId) =>
        recordDeskPunch({
          employeeId,
          siteId,
          eventType,
          recordedAtIso,
          adminNote: '데스크 수동 기록',
        }).then((res) => ({ employeeId, ...res })),
      ),
    )
    setPunching(null)

    const failed = results.filter((r) => r.error)
    const ok = results.filter((r) => !r.error)

    if (failed.length > 0 && ok.length === 0) {
      setPunchError(failed[0]?.error ?? '기록에 실패했습니다.')
      return
    }

    if (failed.length > 0) {
      const failNames = failed
        .map((r) => nameById.get(r.employeeId) ?? r.employeeId.slice(0, 8))
        .join(', ')
      setPunchError(`${failNames} 기록 실패: ${failed[0]?.error}`)
    }

    const okNames = ok
      .map((r) => nameById.get(r.employeeId) ?? r.employeeId.slice(0, 8))
      .join(', ')
    const sampleIso = ok[0]?.data?.recorded_at ?? recordedAtIso
    const replacedCount = ok.filter((r) => r.replaced).length
    const actionVerb =
      replacedCount === ok.length
        ? '시간 수정됨'
        : replacedCount > 0
          ? '기록·수정됨'
          : '기록됨'
    setPunchOk(
      ok.length === 1
        ? `${okNames} · ${label} ${actionVerb} (${formatChicagoDateTime(sampleIso)})`
        : `${ok.length}명 ${label} ${actionVerb} · ${okNames} (${formatChicagoDateTime(sampleIso)})`,
    )
    setRecordedLocal(chicagoNowDatetimeLocal())
    // Soft refresh keeps the table mounted so status updates in place.
    await refreshLive({ soft: true })
  }

  const flat: FlatRow[] = groups.flatMap((g) =>
    g.members.map((m) => ({
      ...m,
      crewId: g.crew.id,
      crewName: g.crew.name,
      slot: g.slot,
    })),
  )

  const totals = flat.reduce(
    (acc, m) => {
      if (m.status === 'clocked_in') acc.in += 1
      else if (m.status === 'clocked_out') acc.out += 1
      else if (m.status === 'not_in') acc.missing += 1
      else acc.off += 1
      return acc
    },
    { in: 0, out: 0, missing: 0, off: 0 },
  )

  const employeeOptions = [...flat]
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'ko'))
    .filter(
      (m, i, arr) => arr.findIndex((x) => x.employeeId === m.employeeId) === i,
    )

  const selectedNames = selectedIds.map(
    (id) => employeeOptions.find((m) => m.employeeId === id)?.fullName ?? id.slice(0, 8),
  )

  return (
    <AdminShell>
      <div className="adm-page">
        <div className="adm-page-head">
          <div>
            <h1>실시간 출결 현황</h1>
            <p className="muted">
              {formatYmdKoLong(workDate)}
              {refreshedAt ? ` · ${formatChicagoHm(refreshedAt)} 기준` : ''}
            </p>
          </div>
          <div className="adm-page-actions">
            <button
              type="button"
              className="btn-secondary"
              disabled={loading}
              onClick={() => void onRefresh()}
            >
              {loading ? '새로고침 중…' : '새로고침'}
            </button>
            <Link to="/admin/export" className="btn-secondary btn-linkish">
              Excel 다운로드
            </Link>
          </div>
        </div>

        <div className="adm-stat-grid">
          <div className="adm-stat-card">
            <small>근무중</small>
            <b>{totals.in}</b>
          </div>
          <div className="adm-stat-card">
            <small>퇴근</small>
            <b style={{ color: '#7A4A00' }}>{totals.out}</b>
          </div>
          <div className="adm-stat-card">
            <small>미출근</small>
            <b style={{ color: '#8A1C12' }}>{totals.missing}</b>
          </div>
          <div className="adm-stat-card">
            <small>근무 전 · 휴무</small>
            <b>{totals.off}</b>
          </div>
        </div>

        {allowPunch && (
          <section className="panel desk-punch-panel" aria-labelledby="desk-punch-heading">
            <h2 id="desk-punch-heading">데스크 출퇴근</h2>
            <p className="muted">
              표에서 여러 명을 선택하거나 아래에서 추가한 뒤 출근·퇴근을 기록합니다.
              이미 같은 날(또는 야간 교대)에 출근·퇴근이 있으면 같은 버튼을 다시 눌러
              그 기록만 수정합니다. 다른 날짜를 고치려면 기록 시각을 그날을 맞춘 뒤
              출근·퇴근 — 오늘 실시간 출근은 바뀌지 않습니다.
            </p>

            <div className="filter-grid desk-punch-grid">
              <label>
                직원 추가
                <select
                  value=""
                  onChange={(e) => {
                    addSelected(e.target.value)
                    e.target.value = ''
                  }}
                >
                  <option value="">직원 추가…</option>
                  {employeeOptions.map((m) => (
                    <option key={m.employeeId} value={m.employeeId}>
                      {m.fullName}
                      {m.crewName ? ` · ${m.crewName}` : ''}
                      {selectedIds.includes(m.employeeId) ? ' ✓' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                현장
                <select
                  value={siteId}
                  onChange={(e) => setSiteId(e.target.value)}
                  disabled={sites.length === 0}
                >
                  {sites.length === 0 ? (
                    <option value="">현장 없음</option>
                  ) : (
                    sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))
                  )}
                </select>
              </label>
              <label className="desk-punch-datetime">
                기록 시각 (CT)
                <input
                  type="datetime-local"
                  value={recordedLocal}
                  onChange={(e) => setRecordedLocal(e.target.value)}
                  required
                />
              </label>
              <div className="filter-actions desk-punch-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setRecordedLocal(chicagoNowDatetimeLocal())}
                >
                  지금으로
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={punching !== null}
                  onClick={() => void onPunch('in')}
                >
                  {punching === 'in'
                    ? '기록 중…'
                    : selectedIds.length > 1
                      ? `${selectedIds.length}명 출근`
                      : '출근'}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={punching !== null}
                  onClick={() => void onPunch('out')}
                >
                  {punching === 'out'
                    ? '기록 중…'
                    : selectedIds.length > 1
                      ? `${selectedIds.length}명 퇴근`
                      : '퇴근'}
                </button>
                {selectedIds.length > 0 && (
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={punching !== null}
                    onClick={clearSelected}
                  >
                    선택 해제
                  </button>
                )}
              </div>
            </div>

            {selectedIds.length > 0 && (
              <div className="desk-punch-selected" aria-live="polite">
                <span className="muted">
                  {selectedIds.length}명 선택:
                </span>
                <ul className="desk-punch-chips">
                  {selectedIds.map((id, i) => (
                    <li key={id}>
                      <button
                        type="button"
                        className="desk-punch-chip"
                        onClick={() => removeSelected(id)}
                        title="선택 해제"
                      >
                        {selectedNames[i]}
                        <span aria-hidden="true"> ×</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {punchError && (
              <p className="banner banner-error" role="alert">
                {punchError}
              </p>
            )}
            {punchOk && (
              <p className="banner banner-success" role="status">
                {punchOk}
              </p>
            )}
          </section>
        )}

        {error && (
          <p className="banner banner-error" role="alert">
            {error}
          </p>
        )}
        {loading && <p className="muted">실시간 현황 불러오는 중…</p>}

        {!loading && flat.length === 0 && !error && (
          <p className="banner banner-warn">활성 조가 없습니다. 시드 SQL로 조 A–D를 확인하세요.</p>
        )}

        {!loading && flat.length > 0 && (
          <div className="adm-table-card">
            <div className="adm-table-scroll">
              <div
                className={`adm-grid-row adm-grid-head${allowPunch ? ' adm-grid-row-punch' : ''}`}
              >
                <span>이름</span>
                <span>근무조</span>
                <span>예정</span>
                <span>출근</span>
                <span>상태</span>
                <span>확인</span>
                {allowPunch && <span>선택</span>}
              </div>
              {flat.map((m) => {
                const isSelected = selectedIds.includes(m.employeeId)
                return (
                  <div
                    key={`${m.crewId}-${m.employeeId}`}
                    className={`adm-grid-row${allowPunch ? ' adm-grid-row-punch' : ''}${
                      isSelected ? ' adm-grid-row-selected' : ''
                    }`}
                  >
                    <span>{m.fullName}</span>
                    <span>
                      {m.crewName}
                      {m.slot ? ` · ${slotLabel(m.slot)}` : ''}
                    </span>
                    <span>{m.slot ? slotHoursLabel(m.slot) : '—'}</span>
                    <span>
                      {m.lastEventType === 'in' && m.lastEventAt
                        ? formatChicagoHm(m.lastEventAt)
                        : '—'}
                    </span>
                    <span className={statusClass(m.status, m.late)}>
                      {statusLabel(m.status, m.late)}
                    </span>
                    <span className="muted">{m.siteName ?? '—'}</span>
                    {allowPunch && (
                      <span>
                        <button
                          type="button"
                          className={`btn-secondary desk-punch-pick${
                            isSelected ? ' desk-punch-pick-on' : ''
                          }`}
                          onClick={() => {
                            toggleSelected(m.employeeId)
                            setRecordedLocal(chicagoNowDatetimeLocal())
                          }}
                        >
                          {isSelected ? '선택됨' : '선택'}
                        </button>
                      </span>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </AdminShell>
  )
}
