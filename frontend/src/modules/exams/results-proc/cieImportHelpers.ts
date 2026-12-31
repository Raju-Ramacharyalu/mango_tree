import ExcelJS from 'exceljs'
import type { ExamCourseResultItem } from '@/types/exams'
import { normalizeCourseCode } from '../bundleEngine'

export interface ParsedMarksRow {
  usn: string
  courseCode: string
  cieStr: string
  seeStr: string
}

export function normalizeHeaderKey(raw: string): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

const USN_KEYS = ['usn', 'full_usn', 'registration_no', 'registration_number', 'student_reg_no', 'reg_no', 'roll_no']
const COURSE_KEYS = ['course_code', 'course', 'subject_code', 'sub_code', 'paper_code', 'effective_course_code']
const CIE_KEYS = ['cie', 'cie_marks', 'cie_mark', 'ia', 'ia_marks', 'internal', 'internal_marks']
const SEE_KEYS = ['see', 'see_marks', 'see_mark', 'external', 'external_marks']

function pickFirstField(normMap: Map<string, string>, candidates: string[]): string {
  for (const key of candidates) {
    const val = normMap.get(key)
    if (val !== undefined && val !== '') return val
  }
  return ''
}

export function extractMarksRecordFields(row: Record<string, string>): ParsedMarksRow {
  const normMap = new Map<string, string>()
  for (const [k, v] of Object.entries(row)) {
    const nk = normalizeHeaderKey(k)
    if (!nk) continue
    const val = String(v ?? '').trim()
    if (!normMap.has(nk) || normMap.get(nk) === '') {
      normMap.set(nk, val)
    }
  }

  return {
    usn: pickFirstField(normMap, USN_KEYS).toUpperCase(),
    courseCode: normalizeCourseCode(pickFirstField(normMap, COURSE_KEYS)),
    cieStr: pickFirstField(normMap, CIE_KEYS),
    seeStr: pickFirstField(normMap, SEE_KEYS),
  }
}

function cellValueToString(rawVal: unknown): string {
  if (rawVal === null || rawVal === undefined) return ''
  if (typeof rawVal === 'object') {
    if ('result' in rawVal) {
      return String((rawVal as { result?: unknown }).result ?? '').trim()
    }
    if ('richText' in rawVal && Array.isArray((rawVal as { richText?: Array<{ text?: string }> }).richText)) {
      return (rawVal as { richText: Array<{ text?: string }> }).richText
        .map((seg) => seg.text ?? '')
        .join('')
        .trim()
    }
    if ('text' in rawVal) {
      return String((rawVal as { text?: unknown }).text ?? '').trim()
    }
  }
  return String(rawVal).trim()
}

export async function parseExcelMarksRecords(buffer: ArrayBuffer): Promise<Array<Record<string, string>>> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer)
  const ws = wb.worksheets[0]
  if (!ws) throw new Error('Empty Excel workbook.')

  // Detect the header row within the first 10 rows (supports both Row-1 templates and titled sheets)
  let headerRowIdx = 1
  const maxScan = Math.min(10, ws.rowCount)
  for (let r = 1; r <= maxScan; r += 1) {
    const rowNorms = new Set<string>()
    ws.getRow(r).eachCell((cell) => {
      const nk = normalizeHeaderKey(cellValueToString(cell.value))
      if (nk) rowNorms.add(nk)
    })
    const hasUsn = USN_KEYS.some((k) => rowNorms.has(k))
    const hasCourse = COURSE_KEYS.some((k) => rowNorms.has(k))
    if (hasUsn && hasCourse) {
      headerRowIdx = r
      break
    }
  }

  const headers: string[] = []
  ws.getRow(headerRowIdx).eachCell((cell, colNumber) => {
    headers[colNumber] = cellValueToString(cell.value)
  })

  const records: Array<Record<string, string>> = []
  for (let r = headerRowIdx + 1; r <= ws.rowCount; r += 1) {
    const rec: Record<string, string> = {}
    let hasAny = false
    ws.getRow(r).eachCell((cell, colNumber) => {
      const h = headers[colNumber]
      if (!h) return
      const val = cellValueToString(cell.value)
      if (val !== '') hasAny = true
      rec[h] = val
    })
    if (hasAny) records.push(rec)
  }

  return records
}

export async function createCieTemplateWorkbookBuffer(params: {
  cycleCode: string
  rows: ExamCourseResultItem[]
}): Promise<ArrayBuffer> {
  const { cycleCode, rows } = params
  const editableRows = rows.filter((r) => !r.is_online_exempt)

  const wb = new ExcelJS.Workbook()
  wb.creator = 'Mango Tree ERP'
  wb.created = new Date()

  const ws = wb.addWorksheet('CIE_Entry', {
    views: [{ state: 'frozen', ySplit: 1 }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })

  const headers = ['USN', 'Student_Name', 'Program', 'Course_Code', 'Course_Title', 'Max_CIE', 'CIE', 'Max_SEE', 'SEE']
  ws.getRow(1).height = 24
  headers.forEach((h, i) => {
    const cell = ws.getCell(1, i + 1)
    cell.value = h
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: h === 'CIE' ? 'FF0F766E' : h === 'SEE' ? 'FF1D4ED8' : 'FF1E293B' },
    }
    cell.alignment = { horizontal: 'center', vertical: 'middle' }
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FF475569' } },
      right: { style: 'thin', color: { argb: 'FF475569' } },
    }
  })

  editableRows.forEach((r, idx) => {
    const rNum = idx + 2
    ws.getRow(rNum).height = 19
    const vals: Array<string | number | null> = [
      r.student_reg_no,
      r.student_name,
      r.program_code,
      r.effective_course_code,
      r.course_title,
      r.cie_max_marks,
      r.cie_marks ?? null,
      r.see_max_marks,
      r.see_marks ?? null,
    ]
    vals.forEach((v, cIdx) => {
      const cell = ws.getCell(rNum, cIdx + 1)
      cell.value = v
      const bg = cIdx === 6 ? 'FFFEF9C3' : cIdx === 8 ? 'FFF0F9FF' : idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF'
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } }
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      }
      cell.font = {
        name: cIdx === 0 || cIdx === 3 ? 'Consolas' : 'Calibri',
        size: 10,
        bold: cIdx === 0 || cIdx === 3 || cIdx === 6,
        color: { argb: 'FF0F172A' },
      }
      cell.alignment = {
        horizontal: cIdx === 1 || cIdx === 4 ? 'left' : 'center',
        vertical: 'middle',
      }
    })
  })

  ws.autoFilter = { from: 'A1', to: `I${Math.max(1, editableRows.length + 1)}` }
  ;[16, 30, 10, 15, 36, 10, 11, 10, 11].forEach((w, i) => {
    ws.getColumn(i + 1).width = w
  })

  const wsHelp = wb.addWorksheet('Instructions')
  const helpLines = [
    `CIE / SEE Marks Upload Template — ${cycleCode}`,
    '',
    '1. Fill or edit marks in the highlighted "CIE" column (Column G). Leave "SEE" (Column I) blank unless you also want to override SEE.',
    '2. Do NOT edit USN or Course_Code — they are used to match each student-course row in the Marks Ledger.',
    '3. Online / Exempt courses are omitted automatically.',
    '4. Save this file (.xlsx or .csv) and upload it via Exams → Marks & Results → "Import / Override CIE (CSV/XLSX)".',
    '5. Click "Compute Grades & SGPA" after importing to recalculate totals, grades, and SGPA.',
  ]
  helpLines.forEach((line, i) => {
    const c = wsHelp.getCell(i + 1, 1)
    c.value = line
    c.font = { name: 'Calibri', size: i === 0 ? 12 : 10, bold: i === 0, color: { argb: 'FF0F172A' } }
  })
  wsHelp.getColumn(1).width = 110

  const rawBuf = await wb.xlsx.writeBuffer()
  const bytes = new Uint8Array(rawBuf as ArrayBuffer)
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

export async function downloadCieTemplateExcel(params: {
  cycleCode: string
  programFilter: string
  courseFilter: string
  rows: ExamCourseResultItem[]
}): Promise<void> {
  const buf = await createCieTemplateWorkbookBuffer({
    cycleCode: params.cycleCode,
    rows: params.rows,
  })
  const scopeParts = [
    params.programFilter !== 'ALL' ? params.programFilter : '',
    params.courseFilter !== 'ALL' ? params.courseFilter : '',
  ].filter(Boolean)
  const suffix = scopeParts.length > 0 ? `_${scopeParts.join('_')}` : ''
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${params.cycleCode}${suffix}_CIE_Template.xlsx`
  a.click()
  URL.revokeObjectURL(url)
}
