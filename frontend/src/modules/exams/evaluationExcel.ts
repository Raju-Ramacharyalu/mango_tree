import type ExcelJS from 'exceljs'
import Papa from 'papaparse'
import { fetchInstitutionBranding, type InstitutionBranding } from './printBranding'
import {
  createLockedBundleWorkbookBuffer,
  fetchImageForExcel,
  getBrandingLogoUrls,
} from './bundles-decoding/bundleExcel'
import {
  computeScriptEvaluation,
  type EvaluationPatternConfig,
  type QuestionMarksMap,
} from './evaluationPatterns'

export interface ExcelExportScriptRow {
  script_sequence: number
  dummy_code: string
  question_marks_json?: QuestionMarksMap | null
  see_marks_raw?: number | null
  moderation_marks?: number | null
  final_see_marks?: number | null
  is_malpractice?: boolean
  is_absent?: boolean
}

export interface ExcelExportParams {
  institutionId?: string
  institutionName: string
  programCode?: string
  cycleName: string
  bundleCode: string
  courseCode: string
  courseTitle: string
  evaluatorName: string
  pattern: EvaluationPatternConfig
  scripts: ExcelExportScriptRow[]
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype'])



function extractExcelJsCellPrimitive(raw: ExcelJS.CellValue): string | number | null {
  if (raw === null || raw === undefined) return null
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  if (typeof raw === 'string') return raw
  if (typeof raw === 'boolean') return raw ? 'TRUE' : 'FALSE'
  if (raw instanceof Date) return raw.toISOString().slice(0, 10)
  if (typeof raw === 'object') {
    if ('result' in raw) {
      const res = (raw as { result?: unknown }).result
      if (typeof res === 'number' && Number.isFinite(res)) return res
      if (typeof res === 'string') return res
      return null
    }
    if ('richText' in raw && Array.isArray((raw as { richText?: Array<{ text?: string }> }).richText)) {
      return (raw as { richText: Array<{ text?: string }> }).richText.map((t) => t.text ?? '').join('')
    }
    if ('text' in raw && typeof (raw as { text?: unknown }).text === 'string') {
      return (raw as { text: string }).text
    }
  }
  return null
}

function triggerXlsxDownload(buffer: ArrayBuffer, filename: string): void {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export async function exportBundleEvaluationWorkbook(params: ExcelExportParams): Promise<void> {
  const {
    institutionId,
    institutionName,
    programCode,
    cycleName,
    bundleCode,
    courseCode,
    courseTitle,
    evaluatorName,
    pattern,
    scripts,
  } = params

  const branding: InstitutionBranding = institutionId
    ? await fetchInstitutionBranding(institutionId, institutionName)
    : ({ name: institutionName, address_line: '', university_affiliation: '' } as InstitutionBranding)

  const logoUrls = getBrandingLogoUrls(branding)
  const [logoImg, secondaryImg] = await Promise.all([
    fetchImageForExcel(logoUrls.primary),
    fetchImageForExcel(logoUrls.secondary),
  ])

  const buf = await createLockedBundleWorkbookBuffer({
    bundle: {
      bundle_code: bundleCode,
      effective_course_code: courseCode,
      course_title: courseTitle,
      program_code: programCode || '',
      program_level: 'UG',
      see_max_marks: pattern.max_raw_marks,
      evaluator_name: evaluatorName || null,
      evaluation_pattern_code: pattern.code,
      evaluation_pattern_config: pattern,
    },
    scripts: scripts.map((s) => ({
      script_sequence: s.script_sequence,
      dummy_code: s.dummy_code,
      question_marks_json: s.question_marks_json ?? null,
      see_marks_raw: s.see_marks_raw ?? null,
      moderation_marks: s.moderation_marks ?? null,
      final_see_marks: s.final_see_marks ?? null,
      is_absent: Boolean(s.is_absent),
      is_malpractice: Boolean(s.is_malpractice),
    })),
    cycle: { name: cycleName, code: '' },
    branding,
    patternOverride: pattern,
    logoImg,
    secondaryImg,
  })

  const safeName = `${bundleCode}_Evaluation_Sheet.xlsx`.replace(/[^A-Za-z0-9._-]+/g, '_')
  triggerXlsxDownload(buf, safeName)
}

export interface ParsedWorkbookRow {
  dummyCode: string
  questionMarks: QuestionMarksMap
  seeMarksRaw: number | null
  moderationMarks: number | null
  finalSeeMarks: number | null
  scaledMarks: number | null
}

export interface ParsedEvaluationWorkbook {
  evaluatorName: string | null
  rows: ParsedWorkbookRow[]
}

async function readFileToMatrix(file: File): Promise<Array<Array<string | number | null>>> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('File exceeds the 10 MB safety limit for evaluation sheets.')
  }
  const lowerName = file.name.toLowerCase()
  if (lowerName.endsWith('.xls') && !lowerName.endsWith('.xlsx')) {
    throw new Error('Legacy .xls format is disabled for security. Please save the workbook as .xlsx or .csv.')
  }

  if (lowerName.endsWith('.csv') || file.type === 'text/csv') {
    const text = await file.text()
    const parsed = Papa.parse<string[]>(text, { skipEmptyLines: false })
    return (parsed.data ?? []).map((row) =>
      row.map((cell) => {
        const trimmed = String(cell ?? '').trim()
        if (trimmed === '') return null
        const n = Number(trimmed)
        return Number.isFinite(n) && /^-?\d+(\.\d+)?$/.test(trimmed) ? n : trimmed
      })
    )
  }

  const buf = await file.arrayBuffer()
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buf)
  const ws = wb.getWorksheet('Marks Entry') ?? wb.worksheets[0]
  if (!ws) throw new Error('Uploaded workbook has no readable worksheet.')

  const matrix: Array<Array<string | number | null>> = []
  const rowCount = ws.rowCount
  const colCount = ws.columnCount
  for (let r = 1; r <= rowCount; r++) {
    const row = ws.getRow(r)
    const arr: Array<string | number | null> = []
    for (let c = 1; c <= colCount; c++) {
      arr.push(extractExcelJsCellPrimitive(row.getCell(c).value))
    }
    matrix.push(arr)
  }
  return matrix
}

export async function parseEvaluationWorkbookFile(
  file: File,
  pattern: EvaluationPatternConfig
): Promise<ParsedEvaluationWorkbook> {
  const matrix = await readFileToMatrix(file)

  let headerRowIdx = -1
  let dummyColIdx = -1
  for (let r = 0; r < Math.min(20, matrix.length); r++) {
    const row = matrix[r] ?? []
    for (let c = 0; c < row.length; c++) {
      const cell = String(row[c] ?? '').trim().toLowerCase()
      if (cell === 'coding no.' || cell === 'dummy_code' || cell === 'answer booklet code' || cell === 'code') {
        headerRowIdx = r
        dummyColIdx = c
        break
      }
    }
    if (headerRowIdx !== -1) break
  }

  if (headerRowIdx === -1 || dummyColIdx === -1) {
    throw new Error('Could not find "Coding No." or "Dummy_Code" column in uploaded workbook.')
  }

  const headerRow = matrix[headerRowIdx] ?? []
  const subHeaderRow = matrix[headerRowIdx + 1] ?? []
  const hasSubHeader = subHeaderRow.some((v) =>
    ['a', 'b', 'c', 'd', 'total'].includes(String(v ?? '').trim().toLowerCase())
  )
  const dataStartRow = hasSubHeader ? headerRowIdx + 2 : headerRowIdx + 1

  const subpartColMap: Array<{ colIdx: number; q: number; sub: string }> = []
  let totalSeeCol = -1
  let modCol = -1
  let activeQ: number | null = null

  for (let c = 0; c < headerRow.length; c++) {
    const h = String(headerRow[c] ?? '').trim()
    const hLow = h.toLowerCase()
    const sub = String(subHeaderRow[c] ?? '').trim().toLowerCase()

    const qMatch = h.match(/^Q\.?\s*(\d+)(?:\s*\(M\))?$/i)
    if (qMatch && !hLow.includes('total')) {
      activeQ = Number(qMatch[1])
    } else if (hLow.includes('total') && hLow.startsWith('q')) {
      activeQ = null
    } else if (hLow.includes('total see') || hLow === 'see_raw_marks' || hLow === 'see_marks' || hLow === 'marks') {
      totalSeeCol = c
      activeQ = null
    } else if (hLow.includes('moderation')) {
      modCol = c
      activeQ = null
    } else if (hLow.includes('final see') || hLow.includes('difference')) {
      activeQ = null
    }

    if (activeQ !== null && hasSubHeader && ['a', 'b', 'c', 'd', 'total'].includes(sub) && !RESERVED_KEYS.has(sub)) {
      subpartColMap.push({ colIdx: c, q: activeQ, sub })
    }
  }

  let evaluatorName: string | null = null
  const rows: ParsedWorkbookRow[] = []

  for (let r = dataStartRow; r < matrix.length; r++) {
    const row = matrix[r] ?? []
    const firstCell = String(row[0] ?? '').trim().toLowerCase()
    if (firstCell.startsWith('evaluator name')) {
      for (let c = 1; c < row.length; c++) {
        const val = String(row[c] ?? '').trim()
        if (val) {
          evaluatorName = val
          break
        }
      }
      continue
    }

    const dummyCode = String(row[dummyColIdx] ?? '').trim().toUpperCase()
    if (!dummyCode || dummyCode.startsWith('EVALUATOR')) continue

    const questionMarks: QuestionMarksMap = Object.create(null)
    for (const m of subpartColMap) {
      const rawVal = row[m.colIdx]
      if (rawVal !== null && rawVal !== '' && !Number.isNaN(Number(rawVal))) {
        const qKey = String(m.q)
        if (!questionMarks[qKey]) questionMarks[qKey] = Object.create(null)
        questionMarks[qKey][m.sub] = Number(rawVal)
      }
    }

    const directRaw =
      totalSeeCol !== -1 &&
      row[totalSeeCol] !== null &&
      row[totalSeeCol] !== '' &&
      !Number.isNaN(Number(row[totalSeeCol]))
        ? Number(row[totalSeeCol])
        : null
    const modMarks =
      modCol !== -1 && row[modCol] !== null && row[modCol] !== '' && !Number.isNaN(Number(row[modCol]))
        ? Number(row[modCol])
        : null

    const computed = computeScriptEvaluation(pattern, questionMarks, directRaw, modMarks)
    if (!computed.hasAnyInput && directRaw === null && modMarks === null) continue

    const finalSee = computed.finalSeeMarks ?? directRaw
    const finalScaled =
      finalSee !== null
        ? Number(((finalSee / Math.max(1, pattern.max_raw_marks)) * pattern.scale_to_marks).toFixed(2))
        : null

    rows.push({
      dummyCode,
      questionMarks,
      seeMarksRaw: computed.totalSeeMarks ?? directRaw,
      moderationMarks: modMarks,
      finalSeeMarks: finalSee,
      scaledMarks: finalScaled,
    })
  }

  return { evaluatorName, rows }
}
