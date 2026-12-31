import ExcelJS from 'exceljs'
import type { AppearingRow, ExamCycle } from '@/types/exams'
import { fetchInstitutionBranding, type InstitutionBranding } from './printBranding'

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
}

const HEADER_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'medium', color: { argb: 'FF1E293B' } },
  left: { style: 'thin', color: { argb: 'FF475569' } },
  bottom: { style: 'medium', color: { argb: 'FF1E293B' } },
  right: { style: 'thin', color: { argb: 'FF475569' } },
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  const base = raw.replace(/[\\/*?:[\]]/g, '-').trim().slice(0, 28) || 'Sheet'
  let name = base
  let idx = 2
  while (used.has(name.toUpperCase())) {
    name = `${base.slice(0, 26)}_${idx}`
    idx += 1
  }
  used.add(name.toUpperCase())
  return name
}

function formatSessionLabel(row: Pick<AppearingRow, 'session_code' | 'start_time' | 'end_time'>): string {
  const sess = row.session_code ?? ''
  if (row.start_time && row.end_time) {
    const st = row.start_time.slice(0, 5)
    const et = row.end_time.slice(0, 5)
    return sess ? `${sess} (${st}–${et})` : `${st}–${et}`
  }
  return sess || 'TBD'
}

function isArrearCategory(cat: string): boolean {
  return cat.trim().toUpperCase() !== 'REGULAR'
}

function styleBanner(ws: ExcelJS.Worksheet, colCount: number, title: string, subtitle: string) {
  ws.mergeCells(1, 1, 1, colCount)
  ws.mergeCells(2, 1, 2, colCount)
  ws.getRow(1).height = 26
  ws.getRow(2).height = 18
  ws.getRow(3).height = 7

  const c1 = ws.getCell(1, 1)
  c1.value = title
  c1.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } }
  c1.alignment = { horizontal: 'center', vertical: 'middle' }

  const c2 = ws.getCell(2, 1)
  c2.value = subtitle
  c2.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FFE2E8F0' } }
  c2.alignment = { horizontal: 'center', vertical: 'middle' }

  for (let c = 1; c <= colCount; c += 1) {
    ws.getCell(1, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } }
    ws.getCell(2, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } }
  }
}

export async function createDateWiseAppearingWorkbookBuffer(params: {
  cycle: Pick<ExamCycle, 'code' | 'name'>
  rows: AppearingRow[]
  branding: Pick<InstitutionBranding, 'name' | 'address_line' | 'university_affiliation'>
}): Promise<ArrayBuffer> {
  const { cycle, rows, branding } = params
  const sorted = [...rows].sort((a, b) => {
    const dCmp = (a.exam_date ?? '9999-12-31').localeCompare(b.exam_date ?? '9999-12-31')
    if (dCmp !== 0) return dCmp
    const sCmp = (a.session_code ?? '').localeCompare(b.session_code ?? '')
    if (sCmp !== 0) return sCmp
    const cCmp = a.course_code.localeCompare(b.course_code)
    if (cCmp !== 0) return cCmp
    return a.student_reg_no.localeCompare(b.student_reg_no, undefined, { numeric: true })
  })

  const wb = new ExcelJS.Workbook()
  wb.creator = branding.name || 'Mango Tree ERP'
  wb.created = new Date()

  const usedNames = new Set<string>(['SUMMARY', 'ALL_DATE_WISE', 'COMPACT_DATE_USNS'])

  // Group papers by (dateKey, course_code)
  const paperGroups: Array<{
    dateKey: string
    sessionLabel: string
    course_code: string
    course_title: string
    mode: string
    regularCount: number
    arrearCount: number
    byBranch: Map<string, number>
    items: AppearingRow[]
  }> = []
  const paperMap = new Map<string, (typeof paperGroups)[number]>()

  for (const r of sorted) {
    const dateKey = r.exam_date ?? 'UNSCHEDULED'
    const key = `${dateKey}::${r.session_code ?? ''}::${r.course_code}`
    let grp = paperMap.get(key)
    if (!grp) {
      grp = {
        dateKey,
        sessionLabel: formatSessionLabel(r),
        course_code: r.course_code,
        course_title: r.course_title,
        mode: r.is_omr_exam ? 'OMR' : 'Written',
        regularCount: 0,
        arrearCount: 0,
        byBranch: new Map<string, number>(),
        items: [],
      }
      paperMap.set(key, grp)
      paperGroups.push(grp)
    }
    grp.items.push(r)
    if (isArrearCategory(r.registration_category)) grp.arrearCount += 1
    else grp.regularCount += 1
    grp.byBranch.set(r.program_code, (grp.byBranch.get(r.program_code) ?? 0) + 1)
  }

  // ===========================================================================
  // TAB 1: Summary
  // ===========================================================================
  const wsSum = wb.addWorksheet('Summary', {
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })
  const sumHeaders = [
    'Exam Date',
    'Session',
    'Course Code',
    'Course Title',
    'Mode',
    'Regular',
    'Arrear',
    'Total',
    'Branch Breakdown',
  ]
  const uniqueStuCount = new Set(sorted.map((r) => r.student_id)).size
  styleBanner(
    wsSum,
    sumHeaders.length,
    `${branding.name} — DATE-WISE APPEARING SUMMARY (${cycle.code})`,
    `${cycle.name} · ${uniqueStuCount} Unique Student(s) · ${sorted.length} Total Subject-Sitting(s)`
  )

  wsSum.getRow(4).height = 23
  sumHeaders.forEach((h, i) => {
    const cell = wsSum.getCell(4, i + 1)
    cell.value = h
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } }
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    cell.border = HEADER_BORDER
  })

  paperGroups.forEach((pg, idx) => {
    const rNum = 5 + idx
    wsSum.getRow(rNum).height = 20
    const breakdown = Array.from(pg.byBranch.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([br, cnt]) => `${br}: ${cnt}`)
      .join(', ')
    const isArrOnly = pg.arrearCount > 0 && pg.regularCount === 0
    const bg = isArrOnly ? 'FFFEF3C7' : idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF'
    const vals: Array<string | number> = [
      pg.dateKey,
      pg.sessionLabel,
      pg.course_code,
      pg.course_title,
      pg.mode,
      pg.regularCount,
      pg.arrearCount,
      pg.items.length,
      breakdown,
    ]
    vals.forEach((v, cIdx) => {
      const cell = wsSum.getCell(rNum, cIdx + 1)
      cell.value = v
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } }
      cell.border = THIN_BORDER
      cell.font = {
        name: 'Calibri',
        size: 10,
        bold: cIdx === 2 || cIdx === 7 || (isArrOnly && cIdx === 6),
        color: { argb: isArrOnly && cIdx === 6 ? 'FF92400E' : 'FF0F172A' },
      }
      cell.alignment = {
        horizontal: cIdx === 3 || cIdx === 8 ? 'left' : 'center',
        vertical: 'middle',
        wrapText: true,
      }
    })
  })

  const sumTotRow = 5 + paperGroups.length
  wsSum.getRow(sumTotRow).height = 23
  wsSum.mergeCells(sumTotRow, 1, sumTotRow, 5)
  wsSum.getCell(sumTotRow, 1).value = 'GRAND TOTAL'
  wsSum.getCell(sumTotRow, 1).alignment = { horizontal: 'right', vertical: 'middle' }
  wsSum.getCell(sumTotRow, 6).value = sorted.filter((r) => !isArrearCategory(r.registration_category)).length
  wsSum.getCell(sumTotRow, 7).value = sorted.filter((r) => isArrearCategory(r.registration_category)).length
  wsSum.getCell(sumTotRow, 8).value = sorted.length
  wsSum.getCell(sumTotRow, 9).value = `${uniqueStuCount} Unique Candidates across ${paperGroups.length} Paper(s)`
  for (let c = 1; c <= sumHeaders.length; c += 1) {
    const cell = wsSum.getCell(sumTotRow, c)
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } }
    cell.border = HEADER_BORDER
    if (c >= 6 && c <= 8) cell.alignment = { horizontal: 'center', vertical: 'middle' }
  }
  ;[14, 18, 15, 38, 10, 10, 10, 10, 28].forEach((w, i) => {
    wsSum.getColumn(i + 1).width = w
  })

  // ===========================================================================
  // TAB 2: All_Date_Wise (Master Flat Table — Full USN)
  // ===========================================================================
  const wsAll = wb.addWorksheet('All_Date_Wise', {
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })
  const allHeaders = [
    'Sl. No.',
    'Exam Date',
    'Session & Timing',
    'Course Code',
    'Course Title',
    'Full USN',
    'Student Name',
    'Program',
    'Semester',
    'Section',
    'Category',
    'Attempt',
    'Eligibility',
  ]
  styleBanner(
    wsAll,
    allHeaders.length,
    `${branding.name} — DATE-WISE APPEARING LIST (FULL USN)`,
    `${cycle.name} (${cycle.code}) · Sorted by Exam Date → Course Code → Full USN`
  )
  wsAll.getRow(4).height = 23
  allHeaders.forEach((h, i) => {
    const cell = wsAll.getCell(4, i + 1)
    cell.value = h
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } }
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    cell.border = HEADER_BORDER
  })

  sorted.forEach((r, idx) => {
    const rNum = 5 + idx
    wsAll.getRow(rNum).height = 19
    const isArr = isArrearCategory(r.registration_category)
    const bg = isArr ? 'FFFEF3C7' : idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF'
    const vals: Array<string | number> = [
      idx + 1,
      r.exam_date ?? 'UNSCHEDULED',
      formatSessionLabel(r),
      r.course_code,
      r.course_title,
      r.student_reg_no,
      r.student_name,
      r.program_code,
      r.period_name ?? '',
      r.section_name ?? '',
      r.registration_category,
      r.attempt_number,
      r.is_online_exempt ? 'ONLINE_EXEMPT' : r.eligibility_status,
    ]
    vals.forEach((v, cIdx) => {
      const cell = wsAll.getCell(rNum, cIdx + 1)
      cell.value = v
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } }
      cell.border = THIN_BORDER
      cell.font = {
        name: cIdx === 5 ? 'Consolas' : 'Calibri',
        size: 10,
        bold: cIdx === 5 || (isArr && cIdx === 10),
        color: { argb: isArr && cIdx === 10 ? 'FF92400E' : 'FF0F172A' },
      }
      cell.alignment = {
        horizontal: cIdx === 4 || cIdx === 6 ? 'left' : 'center',
        vertical: 'middle',
        wrapText: true,
      }
    })
  })
  wsAll.autoFilter = { from: 'A4', to: `M${Math.max(4, 4 + sorted.length)}` }
  ;[8, 13, 18, 14, 38, 16, 32, 10, 12, 9, 12, 9, 13].forEach((w, i) => {
    wsAll.getColumn(i + 1).width = w
  })

  // ===========================================================================
  // TAB 3: Compact_Date_USNs (1 row per Date + Course with Full Comma-Separated USNs)
  // ===========================================================================
  const wsCmp = wb.addWorksheet('Compact_Date_USNs', {
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })
  const cmpHeaders = ['Sl.', 'Exam Date', 'Session', 'Course Code', 'Course Title', 'Reg / Arr', 'Total', 'Full USNs Appearing']
  styleBanner(
    wsCmp,
    cmpHeaders.length,
    `${branding.name} — COMPACT DATE-WISE FULL USN LIST (${cycle.code})`,
    `${cycle.name} · Grouped by Exam Date & Course Code`
  )
  wsCmp.getRow(4).height = 23
  cmpHeaders.forEach((h, i) => {
    const cell = wsCmp.getCell(4, i + 1)
    cell.value = h
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } }
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    cell.border = HEADER_BORDER
  })

  paperGroups.forEach((pg, idx) => {
    const rNum = 5 + idx
    const usnStr = pg.items.map((it) => it.student_reg_no).join(', ')
    const estLines = Math.max(2, Math.ceil(usnStr.length / 82))
    wsCmp.getRow(rNum).height = Math.max(24, estLines * 14.5)
    const isArrOnly = pg.arrearCount > 0 && pg.regularCount === 0
    const bg = isArrOnly ? 'FFFEF3C7' : idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF'
    const vals: Array<string | number> = [
      idx + 1,
      pg.dateKey,
      pg.sessionLabel,
      pg.course_code,
      pg.course_title,
      `${pg.regularCount}R / ${pg.arrearCount}A`,
      pg.items.length,
      usnStr,
    ]
    vals.forEach((v, cIdx) => {
      const cell = wsCmp.getCell(rNum, cIdx + 1)
      cell.value = v
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } }
      cell.border = THIN_BORDER
      cell.font = {
        name: cIdx === 7 ? 'Consolas' : 'Calibri',
        size: cIdx === 7 ? 9.5 : 10,
        bold: cIdx === 3 || cIdx === 6,
        color: { argb: 'FF0F172A' },
      }
      cell.alignment = {
        horizontal: cIdx === 4 || cIdx === 7 ? 'left' : 'center',
        vertical: cIdx === 7 ? 'top' : 'middle',
        wrapText: true,
      }
    })
  })
  ;[6, 13, 18, 14, 34, 12, 9, 86].forEach((w, i) => {
    wsCmp.getColumn(i + 1).width = w
  })

  // ===========================================================================
  // TABS 4..N: Individual Date Sheets (Print-Ready per Exam Date)
  // ===========================================================================
  const dateMap = new Map<string, AppearingRow[]>()
  for (const r of sorted) {
    const dk = r.exam_date ?? 'UNSCHEDULED'
    const list = dateMap.get(dk) ?? []
    list.push(r)
    dateMap.set(dk, list)
  }

  const dateHeaders = [
    'Sl. No.',
    'Full USN',
    'Student Name',
    'Course Code',
    'Course Title',
    'Program',
    'Sec',
    'Category',
    'Booklet No.',
    'Invigilator Sign',
  ]
  for (const [dateKey, dateRows] of dateMap.entries()) {
    const wsD = wb.addWorksheet(sanitizeSheetName(dateKey, usedNames), {
      views: [{ state: 'frozen', ySplit: 3 }],
      pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    })
    const courseSet = new Set(dateRows.map((r) => r.course_code))
    styleBanner(
      wsD,
      dateHeaders.length,
      `APPEARING LIST — ${dateKey} (${cycle.code})`,
      `${branding.name} · ${dateRows.length} Candidate(s) across ${courseSet.size} Paper(s)`
    )

    let curR = 4
    const byCourse = new Map<string, AppearingRow[]>()
    for (const dr of dateRows) {
      const list = byCourse.get(dr.course_code) ?? []
      list.push(dr)
      byCourse.set(dr.course_code, list)
    }

    for (const [courseCode, cRows] of byCourse.entries()) {
      const first = cRows[0]
      const arrCnt = cRows.filter((x) => isArrearCategory(x.registration_category)).length
      wsD.mergeCells(curR, 1, curR, dateHeaders.length)
      wsD.getRow(curR).height = 22
      const secCell = wsD.getCell(curR, 1)
      secCell.value = `${courseCode} — ${first.course_title}  |  ${formatSessionLabel(first)}  |  ${cRows.length} Student(s)${arrCnt > 0 ? ` (${arrCnt} Arrear)` : ''}`
      secCell.font = {
        name: 'Calibri',
        size: 10.5,
        bold: true,
        color: { argb: arrCnt === cRows.length ? 'FF92400E' : 'FF1E293B' },
      }
      secCell.alignment = { horizontal: 'left', vertical: 'middle' }
      for (let c = 1; c <= dateHeaders.length; c += 1) {
        wsD.getCell(curR, c).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: arrCnt === cRows.length ? 'FFFEF3C7' : 'FFE2E8F0' },
        }
        wsD.getCell(curR, c).border = THIN_BORDER
      }
      curR += 1

      wsD.getRow(curR).height = 22
      dateHeaders.forEach((h, i) => {
        const cell = wsD.getCell(curR, i + 1)
        cell.value = h
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } }
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
        cell.border = HEADER_BORDER
      })
      curR += 1

      cRows.forEach((item, idx) => {
        wsD.getRow(curR).height = 19
        const isArr = isArrearCategory(item.registration_category)
        const bg = isArr ? 'FFFEF3C7' : idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF'
        const vals: Array<string | number> = [
          idx + 1,
          item.student_reg_no,
          item.student_name,
          item.course_code,
          item.course_title,
          item.program_code,
          item.section_name ?? '',
          item.registration_category,
          '',
          '',
        ]
        vals.forEach((v, cIdx) => {
          const cell = wsD.getCell(curR, cIdx + 1)
          cell.value = v
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } }
          cell.border = THIN_BORDER
          cell.font = {
            name: cIdx === 1 ? 'Consolas' : 'Calibri',
            size: 10,
            bold: cIdx === 1 || (isArr && cIdx === 7),
            color: { argb: isArr && cIdx === 7 ? 'FF92400E' : 'FF0F172A' },
          }
          cell.alignment = {
            horizontal: cIdx === 2 || cIdx === 4 ? 'left' : 'center',
            vertical: 'middle',
            wrapText: true,
          }
        })
        curR += 1
      })

      curR += 1
    }

    ;[8, 16, 32, 14, 34, 10, 7, 11, 14, 16].forEach((w, i) => {
      wsD.getColumn(i + 1).width = w
    })
  }

  const rawBuf = await wb.xlsx.writeBuffer()
  const bytes = new Uint8Array(rawBuf as ArrayBuffer)
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

export async function downloadDateWiseAppearingExcel(params: {
  institutionId: string
  institutionName: string
  cycle: Pick<ExamCycle, 'code' | 'name'>
  rows: AppearingRow[]
}): Promise<void> {
  const branding = await fetchInstitutionBranding(params.institutionId, params.institutionName)
  const buffer = await createDateWiseAppearingWorkbookBuffer({
    cycle: params.cycle,
    rows: params.rows,
    branding,
  })
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${params.cycle.code}_DateWise_Appearing_List.xlsx`
  a.click()
  URL.revokeObjectURL(url)
}
