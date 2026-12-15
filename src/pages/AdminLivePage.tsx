import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useAuth } from '../contexts/AuthContext'
import {
  liveStatusLabel,
  loadLiveStatus,
  type LiveCrewGroup,
  type LiveClockStatus,
} from '../lib/attendance'
import { roleLabelKo } from '../lib/roles'
import { slotHoursLabel, slotLabel } from '../lib/schedule'
import { chicagoTodayYmd, formatChicagoDateTime } from '../lib/time'
import { APP_TIMEZONE } from '../types/database'

function statusClass(status: LiveClockStatus): string {
  switch (status) {
    case 'clocked_in':
      return 'live-status live-in'
    case 'clocked_out':
      return 'live-status live-out'
    case 'not_in':
      return 'live-status live-missing'
    case 'off':
      return 'live-status live-off'
  }
}

export function AdminLivePage() {
  const { profile } = useAuth()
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

  const totals = groups.reduce(
    (acc, g) => {
      for (const m of g.members) {
        if (m.status === 'clocked_in') acc.in += 1
        else if (m.status === 'clocked_out') acc.out += 1
        else if (m.status === 'not_in') acc.missing += 1
        else acc.off += 1
      }
      return acc
    },
    { in: 0, out: 0, missing: 0, off: 0 },
  )

  return (
    <AppShell title="실시간 현황" roleLabel={roleLabelKo(profile?.role)}>
      <p className="back-link">
        <Link to="/admin">← 관리자 홈</Link>
      </p>

      <section className="panel">
        <h2>오늘 · 조별</h2>
        <p className="muted">
          달력일 <strong>{workDate}</strong> ({APP_TIMEZONE}). 오늘 스케줄 슬롯
          (Day 06–18 / Night 18–06)과 출결 이벤트로 상태를 표시합니다.
        </p>

        <div className="schedule-toolbar">
          <div className="btn-row">
            <button type="button" className="btn-secondary" disabled={loading} onClick={() => void onRefresh()}>
              {loading ? '새로고침 중…' : '새로고침'}
            </button>
          </div>
          <p className="muted" style={{ margin: 0 }}>
            {refreshedAt ? `Updated ${formatChicagoDateTime(refreshedAt)}` : null}
            {!loading && groups.length > 0 ? (
              <>
                {' '}
                · In {totals.in} · Out {totals.out} · Not in {totals.missing}
                {totals.off ? ` · Off ${totals.off}` : ''}
              </>
            ) : null}
          </p>
        </div>

        {error && (
          <p className="banner banner-error" role="alert">
            {error}
          </p>
        )}
        {loading && <p className="muted">Loading live status…</p>}

        {!loading && groups.length === 0 && !error && (
          <p className="banner banner-warn">No active crews. Run seed SQL for Crew A–D.</p>
        )}

        {!loading &&
          groups.map((group) => (
            <div key={group.crew.id} className="live-crew-block">
              <div className="live-crew-head">
                <h3>{group.crew.name}</h3>
                <span className={`slot-badge slot-${group.slot ?? 'empty'}`}>
                  {slotLabel(group.slot)}
                </span>
                <span className="muted">{slotHoursLabel(group.slot)}</span>
              </div>

              {group.members.length === 0 ? (
                <p className="muted">No active members on this crew for today.</p>
              ) : (
                <div className="data-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">Employee</th>
                        <th scope="col">Status</th>
                        <th scope="col">Last event</th>
                        <th scope="col">Site</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.members.map((m) => (
                        <tr key={m.employeeId}>
                          <td>{m.fullName}</td>
                          <td>
                            <span className={statusClass(m.status)}>{liveStatusLabel(m.status)}</span>
                          </td>
                          <td>
                            {m.lastEventAt ? (
                              <>
                                <span className={`event-type event-${m.lastEventType}`}>
                                  {m.lastEventType}
                                </span>{' '}
                                {formatChicagoDateTime(m.lastEventAt)}
                              </>
                            ) : (
                              <span className="muted">—</span>
                            )}
                          </td>
                          <td>{m.siteName ?? <span className="muted">—</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
      </section>
    </AppShell>
  )
}
