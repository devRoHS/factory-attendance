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
import {
  APP_TIMEZONE,
  type AttendanceEventType,
  type Site,
} from '../types/database'

function statusClass(status: LiveClockStatus): string {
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

type FlatRow = LiveMemberRow & {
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
  const [employeeId, setEmployeeId] = useState('')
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

  async function refreshLive() {
    setLoading(true)
    setError(null)
    const { data, error: loadError } = await loadLiveStatus(workDate)
    setLoading(false)
    if (loadError) {
      setError(loadError)
      setGroups([])
      return
    }
    setGroups(data)
    setRefreshedAt(new Date().toISOString())
  }

  async function onRefresh() {
    await refreshLive()
  }

  async function onPunch(eventType: AttendanceEventType) {
    setPunchError(null)
    setPunchOk(null)
    if (!employeeId) {
      setPunchError('직원을 선택하세요.')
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

    const name =
      flat.find((m) => m.employeeId === employeeId)?.fullName ?? '선택한 직원'
    const label = eventType === 'in' ? '출근' : '퇴근'

    setPunching(eventType)
    const { data, error: saveError } = await recordDeskPunch({
      employeeId,
      siteId,
      eventType,
      recordedAtIso,
      adminNote: '데스크 수동 기록',
    })
    setPunching(null)

    if (saveError) {
      setPunchError(saveError)
      return
    }

    setPunchOk(
      `${name} · ${label} 기록됨 (${formatChicagoDateTime(data?.recorded_at ?? recordedAtIso)})`,
    )
    setRecordedLocal(chicagoNowDatetimeLocal())
    await refreshLive()
  }

  const flat: FlatRow[] = groups.flatMap((g) =>
    g.members.map((m) => ({
      ...m,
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
              직원 선택 후 출근·퇴근을 기록합니다. 시각은{' '}
              <strong>{APP_TIMEZONE}</strong> 기준이며 기본값은 현재 시각입니다. QR
              스캔과 같은 출퇴근 이벤트로 저장됩니다 (방법: 수동).
            </p>

            <div className="filter-grid desk-punch-grid">
              <label>
                직원
                <select
                  value={employeeId}
                  onChange={(e) => {
                    setEmployeeId(e.target.value)
                    setPunchError(null)
                    setPunchOk(null)
                  }}
                >
                  <option value="">직원 선택…</option>
                  {employeeOptions.map((m) => (
                    <option key={m.employeeId} value={m.employeeId}>
                      {m.fullName}
                      {m.crewName ? ` · ${m.crewName}` : ''}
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
              <label>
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
                  {punching === 'in' ? '기록 중…' : '출근'}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={punching !== null}
                  onClick={() => void onPunch('out')}
                >
                  {punching === 'out' ? '기록 중…' : '퇴근'}
                </button>
              </div>
            </div>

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
              {flat.map((m) => (
                <div
                  key={m.employeeId}
                  className={`adm-grid-row${allowPunch ? ' adm-grid-row-punch' : ''}${
                    employeeId === m.employeeId ? ' adm-grid-row-selected' : ''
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
                  <span className={statusClass(m.status)}>{liveStatusLabel(m.status)}</span>
                  <span className="muted">{m.siteName ?? '—'}</span>
                  {allowPunch && (
                    <span>
                      <button
                        type="button"
                        className="btn-secondary desk-punch-pick"
                        onClick={() => {
                          setEmployeeId(m.employeeId)
                          setRecordedLocal(chicagoNowDatetimeLocal())
                          setPunchError(null)
                          setPunchOk(null)
                        }}
                      >
                        {employeeId === m.employeeId ? '선택됨' : '선택'}
                      </button>
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </AdminShell>
  )
}
