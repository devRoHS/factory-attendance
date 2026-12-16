import { useEffect, useState } from 'react'
import { AdminShell } from '../components/AdminShell'
import { downloadBlob } from '../lib/exportWorkbook'
import {
  buildMonthlySettlement,
  buildSettlementXlsx,
  settlementXlsxFilename,
  capacityFootnote,
  formatVacancyDate,
  formatDollars,
  isSettlementMonthClosed,
  loadSettlementUnitPrice,
  presentFootnote,
  saveSettlementUnitPrice,
  setSettlementMonthClosed,
  shortCrewLabel,
  type MonthlySettlement,
} from '../lib/settlement'
import {
  addMonthsYmd,
  chicagoTodayYmd,
  formatYearMonthKo,
  startOfMonthYmd,
} from '../lib/time'

export function AdminSettlementPage() {
  const [monthStart, setMonthStart] = useState(() =>
    startOfMonthYmd(chicagoTodayYmd()),
  )
  const [settlement, setSettlement] = useState<MonthlySettlement | null>(null)
  const [unitPrice, setUnitPrice] = useState<string>(() => {
    const saved = loadSettlementUnitPrice()
    return saved == null ? '' : String(saved)
  })
  const [closed, setClosed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  const unitPriceNum = (() => {
    if (unitPrice.trim() === '') return null
    const n = Number(unitPrice.replace(/,/g, ''))
    return Number.isFinite(n) && n >= 0 ? n : null
  })()

  useEffect(() => {
    let cancelled = false
    const monthClosed = isSettlementMonthClosed(monthStart)
    void buildMonthlySettlement(monthStart, { closed: monthClosed }).then(
      ({ data, error: loadError }) => {
        if (cancelled) return
        setClosed(monthClosed)
        setLoading(false)
        setError(loadError)
        setStatus(null)
        setSettlement(loadError ? null : data)
      },
    )
    return () => {
      cancelled = true
    }
  }, [monthStart])

  function beginMonthLoad(nextMonth: string) {
    setError(null)
    setStatus(null)
    if (nextMonth === monthStart) {
      // Same month — effect won't re-run; refresh in place.
      setLoading(true)
      const monthClosed = isSettlementMonthClosed(nextMonth)
      void buildMonthlySettlement(nextMonth, { closed: monthClosed }).then(
        ({ data, error: loadError }) => {
          setClosed(monthClosed)
          setLoading(false)
          setError(loadError)
          setSettlement(loadError ? null : data)
        },
      )
      return
    }
    setLoading(true)
    setMonthStart(nextMonth)
  }

  function shiftMonth(delta: number) {
    beginMonthLoad(addMonthsYmd(monthStart, delta))
  }

  function onUnitPriceBlur() {
    saveSettlementUnitPrice(unitPriceNum)
  }

  async function onDownloadExcel() {
    if (!settlement) return
    setError(null)
    try {
      saveSettlementUnitPrice(unitPriceNum)
      const blob = await buildSettlementXlsx({
        settlement,
        unitPrice: unitPriceNum,
      })
      const filename = settlementXlsxFilename(settlement.monthStartYmd)
      downloadBlob(filename, blob)
      setStatus(`${filename} 다운로드 완료.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '엑셀 생성에 실패했습니다.')
    }
  }

  function onConfirmClose() {
    if (!settlement) return
    if (closed) {
      setSettlementMonthClosed(monthStart, false)
      setClosed(false)
      setStatus('월 마감을 해제했습니다. (브라우저에만 저장)')
      void buildMonthlySettlement(monthStart, { closed: false }).then(
        ({ data, error: loadError }) => {
          if (loadError) {
            setError(loadError)
            return
          }
          setSettlement(data)
        },
      )
      return
    }
    const ok = window.confirm(
      `${formatYearMonthKo(settlement.year, settlement.month)} 정산을 마감·확정할까요?\n` +
        '확정 표시는 이 브라우저에만 저장됩니다. (서버 잠금 없음)',
    )
    if (!ok) return
    setSettlementMonthClosed(monthStart, true)
    setClosed(true)
    setStatus('월 마감 · 확정 완료. (브라우저에만 저장)')
    void buildMonthlySettlement(monthStart, { closed: true }).then(
      ({ data, error: loadError }) => {
        if (loadError) {
          setError(loadError)
          return
        }
        setSettlement(data)
      },
    )
  }

  const deduction =
    settlement && unitPriceNum != null
      ? settlement.vacancyPersonDays * unitPriceNum
      : null

  return (
    <AdminShell>
      <div className="adm-page">
        <div className="adm-page-head">
          <div>
            <h1>
              월 정산
              {settlement
                ? ` · ${formatYearMonthKo(settlement.year, settlement.month)}`
                : ''}
            </h1>
            <p className="muted">
              교대당 정원 4명 · America/Chicago · 스케줄 + 실출근 기준
            </p>
          </div>
          <div className="adm-page-actions">
            <div className="settle-month-nav" role="group" aria-label="월 선택">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => shiftMonth(-1)}
                disabled={loading}
              >
                이전달
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  beginMonthLoad(startOfMonthYmd(chicagoTodayYmd()))
                }
                disabled={loading}
              >
                이번달
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => shiftMonth(1)}
                disabled={loading}
              >
                다음달
              </button>
            </div>
            <button
              type="button"
              className="btn-secondary"
              disabled={loading || !settlement}
              onClick={() => void onDownloadExcel()}
            >
              Excel 다운로드
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={loading || !settlement}
              onClick={onConfirmClose}
            >
              {closed ? '마감 해제' : '월 마감 · 확정'}
            </button>
          </div>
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
        {loading && <p className="muted">정산 집계 중…</p>}

        {settlement && !loading && (
          <>
            <div className="adm-stat-grid">
              <div className="adm-stat-card">
                <small>월 정원 인일</small>
                <b>{settlement.expectedPersonDays}</b>
                <span className="adm-stat-note">
                  {capacityFootnote(settlement)}
                </span>
              </div>
              <div className="adm-stat-card">
                <small>실출근 인일</small>
                <b>{settlement.presentPersonDays}</b>
                <span className="adm-stat-note">
                  {presentFootnote(settlement)}
                </span>
              </div>
              <div className="adm-stat-card">
                <small>결원 인일</small>
                <b className="adm-stat-danger">
                  {settlement.vacancyPersonDays}
                </b>
              </div>
              <div className="adm-stat-card settle-rate-card">
                <small>공제 산정</small>
                <b className="adm-stat-deduction">
                  {deduction == null
                    ? `${settlement.vacancyPersonDays} × 1인일 단가`
                    : formatDollars(deduction)}
                </b>
                <label className="settle-rate-field">
                  <span>1인일 단가 (계약 기준, 달러)</span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    inputMode="decimal"
                    placeholder="예: 300달러"
                    value={unitPrice}
                    disabled={closed}
                    onChange={(e) => setUnitPrice(e.target.value)}
                    onBlur={onUnitPriceBlur}
                  />
                </label>
              </div>
            </div>

            <section className="adm-table-card" aria-labelledby="crew-summary-h">
              <h2 id="crew-summary-h" className="adm-table-title">
                조별 요약
              </h2>
              <div className="adm-table-scroll">
                <div className="adm-grid-row settle-crew-grid adm-grid-head">
                  <span>조</span>
                  <span>구분</span>
                  <span>근무일수</span>
                  <span>정원 인일</span>
                  <span>실출근</span>
                  <span>결원</span>
                </div>
                {settlement.crewSummaries.map((c) => (
                  <div
                    key={c.crewId}
                    className="adm-grid-row settle-crew-grid"
                  >
                    <span>{c.crewName}</span>
                    <span>{c.slotLabel}</span>
                    <span>{c.workDays}일</span>
                    <span>{c.expectedPersonDays}</span>
                    <span>{c.presentPersonDays}</span>
                    <span>{c.vacancyPersonDays}</span>
                  </div>
                ))}
              </div>
            </section>

            <section
              className="adm-table-card"
              aria-labelledby="employee-days-h"
            >
              <h2 id="employee-days-h" className="adm-table-title">
                직원별 근무일수
              </h2>
              <div className="adm-table-scroll">
                <div className="adm-grid-row settle-employee-grid adm-grid-head">
                  <span>직원</span>
                  <span>조</span>
                  <span>근무일수</span>
                </div>
                {settlement.employeeDays.length === 0 ? (
                  <p className="muted settle-empty">
                    배정된 직원이 없습니다.
                  </p>
                ) : (
                  settlement.employeeDays.map((emp) => (
                    <div
                      key={emp.employeeId}
                      className="adm-grid-row settle-employee-grid"
                    >
                      <span>{emp.employeeName}</span>
                      <span>{emp.crewName}</span>
                      <span>{emp.workDays}일</span>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section
              className="adm-table-card"
              aria-labelledby="vacancy-shifts-h"
            >
              <h2 id="vacancy-shifts-h" className="adm-table-title">
                결원 발생 교대
              </h2>
              <div className="adm-table-scroll">
                <div className="adm-grid-row settle-vacancy-grid adm-grid-head">
                  <span>날짜</span>
                  <span>조</span>
                  <span>구분</span>
                  <span>정원</span>
                  <span>실출근</span>
                  <span>결원</span>
                  <span>사유</span>
                  <span>출근자</span>
                </div>
                {settlement.vacancyShifts.length === 0 ? (
                  <p className="muted settle-empty">
                    이 달 결원 교대가 없습니다.
                  </p>
                ) : (
                  settlement.vacancyShifts.map((row) => (
                    <div
                      key={`${row.crewId || 'unscheduled'}-${row.workDate}-${row.slot}`}
                      className="adm-grid-row settle-vacancy-grid"
                    >
                      <span>{formatVacancyDate(row.workDate)}</span>
                      <span>{shortCrewLabel(row.crewName)}</span>
                      <span>{row.slotLabel}</span>
                      <span>{row.expected}</span>
                      <span>{row.present}</span>
                      <span>{row.vacancy}</span>
                      <span>{row.reason}</span>
                      <span className="settle-duty-names">{row.dutyLabel}</span>
                    </div>
                  ))
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </AdminShell>
  )
}
