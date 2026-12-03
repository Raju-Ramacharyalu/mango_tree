import type ExcelJS from 'exceljs'
import Papa from 'papaparse'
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
  institutionName: string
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

function colLetter(idx0: number): string {
  let n = idx0 + 1
  let out = ''
  while (n > 0) {
    const r = (n - 1) % 26
    out = String.fromCharCode(65 + r) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

function buildMarksInWordsFormula(cellRef: string): string {
  const words = '"Zero","One","Two","Three","Four","Five","Six","Seven","Eight","Nine"'
  return (
    `IF(${cellRef}="","",TRIM(` +
    `IF(LEN(${cellRef})>=1,CHOOSE(MID(${cellRef},1,1)+1,${words}),"")&` +
    `IF(LEN(${cellRef})>=2," "&CHOOSE(MID(${cellRef},2,1)+1,${words}),"")&` +
    `IF(LEN(${cellRef})>=3," "&CHOOSE(MID(${cellRef},3,1)+1,${words}),"")))`
  )
}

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
  const { institutionName, cycleName, bundleCode, courseCode, courseTitle, evaluatorName, pattern, scripts } = params
  const activeScripts = scripts.filter((s) => !s.is_absent && !s.is_malpractice)
  const isDirectOmr = pattern.rule_type === 'DIRECT_OMR' || pattern.total_questions === 0
  const subparts = pattern.subparts.length > 0 ? pattern.subparts : ['total']

  const { default: ExcelJS } = await import('exceljs')

  const wb = new ExcelJS.Workbook()
  wb.created = new Date()

  const ws = wb.addWorksheet('Marks Entry')

  const qCols: Array<{ q: number; subCols: number[]; totalCol: number }> = []
  let curCol = 2

  if (!isDirectOmr) {
    for (let q = 1; q <= pattern.total_questions; q++) {
      const subCols: number[] = []
      for (let s = 0; s < subparts.length; s++) {
        subCols.push(curCol++)
      }
      const totalCol = curCol++
      qCols.push({ q, subCols, totalCol })
    }
  }

  const totalSeeCol = curCol++
  const modCol = curCol++
  const diffCol = curCol++
  const finalCol = curCol++
  const lastColIdx = finalCol

  ws.getCell(1, 1).value = institutionName
  ws.getCell(2, 1).value = `Examination: ${cycleName}`
  ws.getCell(3, 1).value = `Evaluation Pattern: ${pattern.name}`
  ws.getCell(5, 1).value = `Course: ${courseCode} - ${courseTitle} | Bundle: ${bundleCode}`
  for (const r1 of [1, 2, 3, 5]) {
    ws.mergeCells(r1, 1, r1, lastColIdx + 1)
    ws.getCell(r1, 1).font = { bold: r1 === 1 || r1 === 5, size: r1 === 1 ? 13 : 10 }
  }

  ws.getCell(8, 1).value = 'Sl. No.'
  ws.getCell(8, 2).value = 'Coding No.'
  ws.mergeCells(8, 1, 9, 1)
  ws.mergeCells(8, 2, 9, 2)

  if (!isDirectOmr) {
    for (const qc of qCols) {
      const isMand = pattern.mandatory_questions.includes(qc.q)
      ws.getCell(8, qc.subCols[0] + 1).value = isMand ? `Q. ${qc.q} (M)` : `Q. ${qc.q}`
      if (qc.subCols.length > 1) {
        ws.mergeCells(8, qc.subCols[0] + 1, 8, qc.subCols[qc.subCols.length - 1] + 1)
      }
      qc.subCols.forEach((colIdx, sIdx) => {
        ws.getCell(9, colIdx + 1).value = subparts[sIdx]
      })
      ws.getCell(8, qc.totalCol + 1).value = `Q.${qc.q} Total`
      ws.mergeCells(8, qc.totalCol + 1, 9, qc.totalCol + 1)
    }
  }

  ws.getCell(8, totalSeeCol + 1).value = `Total SEE Marks (${pattern.max_raw_marks})`
  ws.getCell(8, modCol + 1).value = 'Total Moderation'
  ws.getCell(8, diffCol + 1).value = 'Marks Difference'
  ws.getCell(8, finalCol + 1).value = `Final SEE Marks (${pattern.max_raw_marks})`
  ws.mergeCells(8, totalSeeCol + 1, 9, totalSeeCol + 1)
  ws.mergeCells(8, modCol + 1, 9, modCol + 1)
  ws.mergeCells(8, diffCol + 1, 9, diffCol + 1)
  ws.mergeCells(8, finalCol + 1, 9, finalCol + 1)

  for (const r1 of [8, 9]) {
    const rowObj = ws.getRow(r1)
    rowObj.font = { bold: true, size: 10 }
    rowObj.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
  }

  const seeColL = colLetter(totalSeeCol)
  const modColL = colLetter(modCol)
  const finalColL = colLetter(finalCol)

  activeScripts.forEach((s, idx) => {
    const excelRow = 10 + idx
    ws.getCell(excelRow, 1).value = idx + 1
    ws.getCell(excelRow, 2).value = s.dummy_code

    const qm = s.question_marks_json ?? {}
    if (!isDirectOmr) {
      const qTotRef = new Map<number, string>()
      for (const qc of qCols) {
        const qEntry = qm[String(qc.q)] ?? {}
        qc.subCols.forEach((colIdx, sIdx) => {
          const val = qEntry[subparts[sIdx]]
          if (typeof val === 'number' && !Number.isNaN(val)) {
            ws.getCell(excelRow, colIdx + 1).value = val
          }
        })
        const startL = colLetter(qc.subCols[0])
        const endL = colLetter(qc.subCols[qc.subCols.length - 1])
        ws.getCell(excelRow, qc.totalCol + 1).value = { formula: `SUM(${startL}${excelRow}:${endL}${excelRow})` }
        qTotRef.set(qc.q, `${colLetter(qc.totalCol)}${excelRow}`)
      }

      let totalFormula = '0'
      if (pattern.rule_type === 'PAIRED_OR') {
        const pairs =
          pattern.or_pairs.length > 0
            ? pattern.or_pairs
            : Array.from({ length: Math.floor(pattern.total_questions / 2) }, (_, p) => [
                p * 2 + 1,
                p * 2 + 2,
              ] as [number, number])
        totalFormula = pairs
          .map(([a, b]) => `MAX(${qTotRef.get(a) ?? 0},${qTotRef.get(b) ?? 0})`)
          .join('+')
      } else if (pattern.rule_type === 'BEST_N_PLUS_MANDATORY') {
        const mandSet = new Set(pattern.mandatory_questions)
        const optPool =
          pattern.optional_questions.length > 0
            ? pattern.optional_questions.filter((q) => !mandSet.has(q))
            : Array.from({ length: pattern.total_questions }, (_, i) => i + 1).filter((q) => !mandSet.has(q))
        const unionRef = `(${optPool.map((q) => qTotRef.get(q)).filter(Boolean).join(',')})`
        const parts: string[] = []
        for (let k = 1; k <= Math.min(pattern.pick_best_n, optPool.length); k++) {
          parts.push(`LARGE(${unionRef},${k})`)
        }
        for (const mq of pattern.mandatory_questions) {
          const ref = qTotRef.get(mq)
          if (ref) parts.push(ref)
        }
        totalFormula = parts.length > 0 ? parts.join('+') : '0'
      } else {
        totalFormula = `SUM(${Array.from(qTotRef.values()).join(',')})`
      }

      ws.getCell(excelRow, totalSeeCol + 1).value = { formula: `MIN(${pattern.max_raw_marks},${totalFormula})` }
    } else if (typeof s.see_marks_raw === 'number') {
      ws.getCell(excelRow, totalSeeCol + 1).value = s.see_marks_raw
    }

    if (typeof s.moderation_marks === 'number') {
      ws.getCell(excelRow, modCol + 1).value = s.moderation_marks
    }
    ws.getCell(excelRow, diffCol + 1).value = {
      formula: `IF(${modColL}${excelRow}>0,${seeColL}${excelRow}-${modColL}${excelRow},"")`,
    }
    ws.getCell(excelRow, finalCol + 1).value = {
      formula: `MAX(${seeColL}${excelRow},${modColL}${excelRow})`,
    }
  })

  const evalExcelRow = 10 + activeScripts.length + 2
  ws.getCell(evalExcelRow, 1).value = 'Evaluator Name:'
  ws.getCell(evalExcelRow, 3).value = evaluatorName || ''
  ws.mergeCells(evalExcelRow, 1, evalExcelRow, 2)
  ws.mergeCells(evalExcelRow, 3, evalExcelRow, Math.min(6, lastColIdx + 1))

  ws.columns = Array.from({ length: lastColIdx + 1 }, (_, idx) => {
    if (idx === 0) return { width: 7 }
    if (idx === 1) return { width: 24 }
    if (idx >= totalSeeCol) return { width: 16 }
    return { width: 7 }
  })

  const wsPrint = wb.addWorksheet('Print')
  wsPrint.getCell(1, 1).value = institutionName
  wsPrint.getCell(2, 1).value = cycleName
  wsPrint.getCell(3, 1).value = `Course Code: ${courseCode} | Course Title: ${courseTitle} | Bundle: ${bundleCode}`
  wsPrint.mergeCells(1, 1, 1, 4)
  wsPrint.mergeCells(2, 1, 2, 4)
  wsPrint.mergeCells(3, 1, 3, 4)
  wsPrint.getCell(1, 1).font = { bold: true, size: 13 }

  wsPrint.getCell(5, 1).value = 'Sl. No.'
  wsPrint.getCell(5, 2).value = 'Answer Booklet Code'
  wsPrint.getCell(5, 3).value = `SEE Marks in Figures (${pattern.max_raw_marks})`
  wsPrint.getCell(5, 4).value = 'SEE Marks in Words'
  wsPrint.getRow(5).font = { bold: true, size: 10 }

  activeScripts.forEach((s, idx) => {
    const pExcelRow = 6 + idx
    const srcExcelRow = 10 + idx
    wsPrint.getCell(pExcelRow, 1).value = idx + 1
    wsPrint.getCell(pExcelRow, 2).value = s.dummy_code
    wsPrint.getCell(pExcelRow, 3).value = { formula: `'Marks Entry'!${finalColL}${srcExcelRow}` }
    wsPrint.getCell(pExcelRow, 4).value = { formula: buildMarksInWordsFormula(`C${pExcelRow}`) }
  })

  const pFootRow = 6 + activeScripts.length + 2
  wsPrint.getCell(pFootRow, 2).value = 'Evaluator Name:'
  wsPrint.getCell(pFootRow, 3).value = {
    formula: `IF('Marks Entry'!C${evalExcelRow}="","",'Marks Entry'!C${evalExcelRow})`,
  }
  wsPrint.getCell(pFootRow, 4).value = 'Signature with Date: _________________________'

  wsPrint.columns = [{ width: 8 }, { width: 26 }, { width: 24 }, { width: 36 }]

  const rawBuf = await wb.xlsx.writeBuffer()
  const arrayBuf = rawBuf instanceof ArrayBuffer ? rawBuf : (rawBuf as Uint8Array).slice().buffer
  triggerXlsxDownload(arrayBuf, `${bundleCode}_Evaluation_Sheet.xlsx`)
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
