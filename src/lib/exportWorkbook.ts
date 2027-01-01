import type ExcelJS from 'exceljs'
import type { HoursPairRow, HoursSummaryRow } from './attendance'
import { formatChicagoDateTime } from './time'
import { attendanceMethodLabel } from './faceMatch'
import logoUrl from '../assets/hyundai-movex-ci.png'

/** HYUNDAI MOVEX wordmark blue from CI */
const BRAND_BLUE = '004097'
/** Very light blue zebra tint (not purple) */
const ZEBRA_BLUE = 'E8F0FA'
const BORDER_COLOR = 'B0BEC8'
const HEADER_FONT = 'Calibri'
const BODY_FONT = 'Calibri'

export const EXCEL_BRAND_BLUE = BRAND_BLUE
export const EXCEL_HEADER_FONT = HEADER_FONT
export const EXCEL_BODY_FONT = BODY_FONT
export const EXCEL_APP_TIMEZONE_LABEL = 'America/Chicago'

export const excelThinBorder: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: `FF${BORDER_COLOR}` } },
  left: { style: 'thin', color: { argb: `FF${BORDER_COLOR}` } },
  bottom: { style: 'thin', color: { argb: `FF${BORDER_COLOR}` } },
  right: { style: 'thin', color: { argb: `FF${BORDER_COLOR}` } },
}

const headerFill: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: `FF${BRAND_BLUE}` },
}

const zebraFill: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: `FF${ZEBRA_BLUE}` },
}

const labelFill: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' },
}

let logoBufferPromise: Promise<ArrayBuffer> | null = null

function loadLogoBuffer(): Promise<ArrayBuffer> {
  if (!logoBufferPromise) {
    logoBufferPromise = fetch(logoUrl).then(async (res) => {
      if (!res.ok) throw new Error('Failed to load HYUNDAI MOVEX logo')
      return res.arrayBuffer()
    })
  }
  return logoBufferPromise
}

export function styleHeaderRow(row: ExcelJS.Row, colCount: number) {
  row.height = 22
  row.font = {
    name: HEADER_FONT,
    bold: true,
    color: { argb: 'FFFFFFFF' },
    size: 11,
  }
  row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c)
    cell.fill = headerFill
    cell.border = excelThinBorder
  }
}

export function styleDataCell(
  cell: ExcelJS.Cell,
  opts: {
    align: 'left' | 'center' | 'right'
    zebra: boolean
    bold?: boolean
  },
) {
  cell.border = excelThinBorder
  cell.font = {
    name: BODY_FONT,
    size: 10,
    bold: opts.bold ?? false,
    color: { argb: 'FF1A1A1A' },
  }
  cell.alignment = { vertical: 'middle', horizontal: opts.align }
  if (opts.zebra) cell.fill = zebraFill
}

/** Label | value rows used in settlement summary KPIs */
export function styleMetricRow(
  row: ExcelJS.Row,
  label: string,
  value: string | number,
) {
  row.height = 18
  const labelCell = row.getCell(1)
  labelCell.value = label
  labelCell.border = excelThinBorder
  labelCell.fill = labelFill
  labelCell.font = {
    name: BODY_FONT,
    size: 10,
    bold: true,
    color: { argb: 'FF1A1A1A' },
  }
  labelCell.alignment = { vertical: 'middle', horizontal: 'left' }

  const valueCell = row.getCell(2)
  valueCell.value = value
  valueCell.border = excelThinBorder
  valueCell.font = {
    name: BODY_FONT,
    size: 10,
    color: { argb: 'FF1A1A1A' },
  }
  valueCell.alignment = {
    vertical: 'middle',
    horizontal: typeof value === 'number' ? 'right' : 'left',
  }
}

export function autofitColumns(sheet: ExcelJS.Worksheet, min = 10, max = 28) {
  sheet.columns.forEach((col) => {
    let longest = min
    col.eachCell?.({ includeEmpty: true }, (cell) => {
      const v = cell.value
      const text =
        v == null
          ? ''
          : typeof v === 'object' && v !== null && 'text' in v
            ? String((v as { text: string }).text)
            : String(v)
      longest = Math.max(longest, Math.min(max, text.length + 2))
    })
    col.width = longest
  })
}

export async function addBrandBanner(
  workbook: ExcelJS.Workbook,
  sheet: ExcelJS.Worksheet,
  opts: {
    fromYmd: string
    toYmd: string
    title: string
    mergeCols?: number
    /** Settlement workbooks omit timezone text; attendance exports keep it. */
    includeTimezone?: boolean
  },
) {
  const logo = await loadLogoBuffer()
  const imageId = workbook.addImage({
    buffer: logo,
    extension: 'png',
  })

  const mergeCols = opts.mergeCols ?? 4

  // Logo row + title/meta rows above table content
  sheet.getRow(1).height = 36
  sheet.getRow(2).height = 18
  sheet.getRow(3).height = 18
  sheet.mergeCells(1, 1, 1, mergeCols)
  sheet.mergeCells(2, 1, 2, mergeCols)
  sheet.mergeCells(3, 1, 3, mergeCols)

  sheet.addImage(imageId, {
    tl: { col: 0, row: 0 },
    ext: { width: 300, height: 30 },
  })

  const titleCell = sheet.getCell(2, 1)
  titleCell.value = opts.title
  titleCell.font = {
    name: HEADER_FONT,
    bold: true,
    size: 14,
    color: { argb: `FF${BRAND_BLUE}` },
  }
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' }

  const metaCell = sheet.getCell(3, 1)
  const includeTimezone = opts.includeTimezone !== false
  metaCell.value = includeTimezone
    ? `시간대: ${EXCEL_APP_TIMEZONE_LABEL}  ·  기간 (CT): ${opts.fromYmd} → ${opts.toYmd}`
    : `기간: ${opts.fromYmd} → ${opts.toYmd}`
  metaCell.font = {
    name: BODY_FONT,
    size: 10,
    color: { argb: 'FF455A64' },
  }
  metaCell.alignment = { vertical: 'middle', horizontal: 'left' }
}

/**
 * Build a branded .xlsx workbook: logo, blue headers, borders, zebra rows.
 * Sheet 1 = hours summary (지각횟수); Sheet 2 = in/out detail.
 * Column/sheet titles are Korean. ExcelJS loads on demand to keep the bundle lean.
 */
export async function buildAttendanceXlsx(opts: {
  fromYmd: string
  toYmd: string
  pairs: HoursPairRow[]
  summary: HoursSummaryRow[]
}): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'HYUNDAI MOVEX Factory Attendance'
  workbook.created = new Date()

  // --- Hours summary ---
  const summarySheet = workbook.addWorksheet('시간 요약', {
    views: [{ state: 'frozen', ySplit: 5 }],
  })
  await addBrandBanner(workbook, summarySheet, {
    fromYmd: opts.fromYmd,
    toYmd: opts.toYmd,
    title: '근태 · 시간 요약',
  })

  const summaryHeaders = ['직원', '조', '완료 근무', '총 시간', '지각횟수']
  const summaryHeaderRow = summarySheet.getRow(5)
  summaryHeaders.forEach((h, i) => {
    summaryHeaderRow.getCell(i + 1).value = h
  })
  styleHeaderRow(summaryHeaderRow, summaryHeaders.length)

  opts.summary.forEach((s, idx) => {
    const row = summarySheet.getRow(6 + idx)
    const zebra = idx % 2 === 1
    const values: (string | number)[] = [
      s.employeeName,
      s.crewName ?? '',
      s.pairCount,
      s.totalHours,
      s.lateCount,
    ]
    const aligns: Array<'left' | 'center' | 'right'> = [
      'left',
      'left',
      'center',
      'right',
      'center',
    ]
    values.forEach((v, i) => {
      const cell = row.getCell(i + 1)
      cell.value = v
      styleDataCell(cell, { align: aligns[i]!, zebra })
    })
    row.height = 18
  })
  autofitColumns(summarySheet, 12, 28)
  summarySheet.getColumn(1).width = 22
  summarySheet.getColumn(4).width = 12
  summarySheet.getColumn(5).width = 12

  // --- In/out detail ---
  const detailSheet = workbook.addWorksheet('출퇴근 상세', {
    views: [{ state: 'frozen', ySplit: 5 }],
  })
  await addBrandBanner(workbook, detailSheet, {
    fromYmd: opts.fromYmd,
    toYmd: opts.toYmd,
    title: '근태 · 출퇴근 상세',
  })

  const detailHeaders = [
    '직원',
    '조',
    '근무일',
    '출근 (CT)',
    '퇴근 (CT)',
    '시간',
    '출근 현장',
    '퇴근 현장',
    '출근 방식',
    '퇴근 방식',
    '미퇴근',
  ]
  const detailHeaderRow = detailSheet.getRow(5)
  detailHeaders.forEach((h, i) => {
    detailHeaderRow.getCell(i + 1).value = h
  })
  styleHeaderRow(detailHeaderRow, detailHeaders.length)

  opts.pairs.forEach((p, idx) => {
    const row = detailSheet.getRow(6 + idx)
    const zebra = idx % 2 === 1
    const values: (string | number)[] = [
      p.employeeName,
      p.crewName ?? '',
      p.workDateCt,
      formatChicagoDateTime(p.clockInIso),
      p.clockOutIso ? formatChicagoDateTime(p.clockOutIso) : '',
      p.hours == null ? '' : p.hours,
      p.siteIn ?? '',
      p.siteOut ?? '',
      attendanceMethodLabel(p.methodIn),
      p.methodOut ? attendanceMethodLabel(p.methodOut) : '',
      p.open ? '예' : '아니오',
    ]
    const aligns: Array<'left' | 'center' | 'right'> = [
      'left',
      'left',
      'center',
      'center',
      'center',
      'right',
      'left',
      'left',
      'center',
      'center',
      'center',
    ]
    values.forEach((v, i) => {
      const cell = row.getCell(i + 1)
      cell.value = v
      styleDataCell(cell, { align: aligns[i]!, zebra })
    })
    row.height = 18
  })
  autofitColumns(detailSheet, 10, 24)
  detailSheet.getColumn(1).width = 22
  detailSheet.getColumn(4).width = 20
  detailSheet.getColumn(5).width = 20

  const buffer = await workbook.xlsx.writeBuffer()
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
