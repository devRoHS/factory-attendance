import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AdminShell } from '../components/AdminShell'
import {
  liveStatusLabel,
  loadLiveStatus,
  type LiveClockStatus,
  type LiveCrewGroup,
  type LiveMemberRow,
} from '../lib/attendance'
import { slotHoursLabel, slotLabel } from '../lib/schedule'
import { chicagoTodayYmd, formatChicagoHm, formatYmdKoLong } from '../lib/time'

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
  const [workDate] = useState(() => chicagoTodayYmd())
  const [groups, setGroups] = useState<LiveCrewGroup[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshedAt, setRefreshedAt] = useState<string | null>(null)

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

  async function onRefresh() {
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
            <Link to="/admin/qr" className="btn-primary btn-linkish">
              사무실 QR 화면 열기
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
              <div className="adm-grid-row adm-grid-head">
                <span>이름</span>
                <span>근무조</span>
                <span>예정</span>
                <span>출근</span>
                <span>상태</span>
                <span>확인</span>
              </div>
              {flat.map((m) => (
                <div key={m.employeeId} className="adm-grid-row">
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
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </AdminShell>
  )
}
