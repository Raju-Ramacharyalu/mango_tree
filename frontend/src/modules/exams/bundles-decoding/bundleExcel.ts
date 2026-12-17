import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import type { ExamBundleScriptItem, ExamCycle, ExamScriptBundle } from '@/types/exams'
import {
  BUILTIN_EVALUATION_PATTERNS,
  getQuestionMax,
  resolvePattern,
  type EvaluationPatternConfig,
  type QuestionMarksMap,
} from '../evaluationPatterns'
import { fetchInstitutionBranding, type InstitutionBranding } from '../printBranding'

export type BundleExcelExportBundle = ExamScriptBundle & {
  evaluation_pattern_config?: EvaluationPatternConfig
}

export type BundleExcelScriptInput = Pick<
  ExamBundleScriptItem,
  | 'script_sequence'
  | 'dummy_code'
  | 'see_marks_raw'
  | 'moderation_marks'
  | 'final_see_marks'
  | 'is_absent'
  | 'is_malpractice'
> & {
  question_marks_json?: QuestionMarksMap | null
}

export function getBrandingLogoUrls(branding: InstitutionBranding): { primary: string | null; secondary: string | null } {
  const rec = branding as unknown as Record<string, string | null | undefined>
  return {
    primary: rec.logo_url ?? rec.primary_logo_url ?? rec.college_logo_url ?? rec.logo_data_url ?? null,
    secondary: rec.secondary_logo_url ?? rec.naac_logo_url ?? rec.secondary_logo_data_url ?? null,
  }
}

function colIndexToLetter(col: number): string {
  let temp = col
  let letter = ''
  while (temp > 0) {
    const rem = (temp - 1) % 26
    letter = String.fromCharCode(65 + rem) + letter
    temp = Math.floor((temp - 1) / 26)
  }
  return letter
}

function buildPatternTotalFormula(
  pattern: EvaluationPatternConfig,
  excelRow: number,
  qTotalColLetters: Record<number, string>,
  subpartRanges: string[],
  maxRaw: number
): string {
  let coreExpr = '0'
  if (pattern.rule_type === 'PAIRED_OR' && pattern.or_pairs.length > 0) {
    const terms = pattern.or_pairs
      .map(([a, b]) => {
        const ca = qTotalColLetters[a]
        const cb = qTotalColLetters[b]
        if (ca && cb) return `MAX(${ca}${excelRow},${cb}${excelRow})`
        if (ca) return `${ca}${excelRow}`
        if (cb) return `${cb}${excelRow}`
        return null
      })
      .filter(Boolean)
    coreExpr = terms.length > 0 ? terms.join('+') : '0'
  } else if (pattern.rule_type === 'BEST_N_PLUS_MANDATORY') {
    const mandatorySet = new Set(pattern.mandatory_questions)
    const optPool = (
      pattern.optional_questions.length > 0
        ? pattern.optional_questions.filter((q) => !mandatorySet.has(q))
        : Array.from({ length: pattern.total_questions }, (_, i) => i + 1).filter((q) => !mandatorySet.has(q))
    )
      .map((q) => (qTotalColLetters[q] ? `${qTotalColLetters[q]}${excelRow}` : null))
      .filter((x): x is string => Boolean(x))

    const parts: string[] = []
    const pickN = Math.max(0, Math.min(pattern.pick_best_n, optPool.length))
    if (optPool.length > 0 && pickN > 0) {
      const union = `(${optPool.join(',')})`
      for (let k = 1; k <= pickN; k += 1) {
        parts.push(`IFERROR(LARGE(${union},${k}),0)`)
      }
    }
    for (const mq of pattern.mandatory_questions) {
      const col = qTotalColLetters[mq]
      if (col) parts.push(`${col}${excelRow}`)
    }
    coreExpr = parts.length > 0 ? parts.join('+') : '0'
  } else {
    const allCols = Object.values(qTotalColLetters).map((c) => `${c}${excelRow}`)
    coreExpr = allCols.length > 0 ? `SUM(${allCols.join(',')})` : '0'
  }

  if (subpartRanges.length === 0) return `=MIN(${maxRaw},${coreExpr})`
  return `=IF(COUNT(${subpartRanges.join(',')})=0,"",MIN(${maxRaw},${coreExpr}))`
}

function buildDigitWordsFormula(cellRef: string): string {
  const words = '"Zero","One","Two","Three","Four","Five","Six","Seven","Eight","Nine"'
  const ch = (pos: number) => `CHOOSE(MID(TEXT(ROUND(${cellRef},0),"0"),${pos},1)+1,${words})`
  const p1 = `IF(LEN(TEXT(ROUND(${cellRef},0),"0"))>=1,${ch(1)},"")`
  const p2 = `IF(LEN(TEXT(ROUND(${cellRef},0),"0"))>=2," "&${ch(2)},"")`
  const p3 = `IF(LEN(TEXT(ROUND(${cellRef},0),"0"))>=3," "&${ch(3)},"")`
  return `=IF(${cellRef}="","",TRIM(${p1}&${p2}&${p3}))`
}

export function resolveBundlePattern(bundle: BundleExcelExportBundle): EvaluationPatternConfig {
  try {
    if (bundle.evaluation_pattern_config?.rule_type) return bundle.evaluation_pattern_config
    if (bundle.evaluation_pattern_code) {
      return resolvePattern(bundle.evaluation_pattern_code, null, BUILTIN_EVALUATION_PATTERNS)
    }
  } catch {
    // fallback heuristic
  }
  const codeUp = bundle.effective_course_code.toUpperCase()
  if (bundle.program_level === 'PG' || codeUp.includes('MBA') || codeUp.includes('MCA')) {
    return BUILTIN_EVALUATION_PATTERNS.find((p) => p.code === 'PG_8Q_BEST4_Q8M') ?? BUILTIN_EVALUATION_PATTERNS[0]
  }
  return BUILTIN_EVALUATION_PATTERNS[0]
}

export async function fetchImageForExcel(
  url: string | null | undefined
): Promise<{ base64: string; extension: 'png' | 'jpeg' } | null> {
  if (!url) return null
  try {
    const resp = await fetch(url)
    if (!resp.ok) return null
    const blob = await resp.blob()
    const ext: 'png' | 'jpeg' = blob.type.includes('png') ? 'png' : 'jpeg'
    const buf = await blob.arrayBuffer()
    const bytes = new Uint8Array(buf)
    let bin = ''
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i])
    return { base64: `data:image/${ext};base64,${btoa(bin)}`, extension: ext }
  } catch {
    return null
  }
}

export async function createLockedBundleWorkbookBuffer(params: {
  bundle: Pick<
    BundleExcelExportBundle,
    | 'bundle_code'
    | 'effective_course_code'
    | 'course_title'
    | 'program_code'
    | 'program_level'
    | 'see_max_marks'
    | 'evaluator_name'
    | 'evaluation_pattern_code'
    | 'evaluation_pattern_config'
  >
  scripts: BundleExcelScriptInput[]
  cycle: Pick<ExamCycle, 'name' | 'code'>
  branding: InstitutionBranding
  patternOverride?: EvaluationPatternConfig
  sheetPassword?: string
  logoImg?: { base64: string; extension: 'png' | 'jpeg' } | null
  secondaryImg?: { base64: string; extension: 'png' | 'jpeg' } | null
}): Promise<ArrayBuffer> {
  const {
    bundle,
    scripts,
    cycle,
    branding,
    patternOverride,
    sheetPassword = 'admin123',
    logoImg,
    secondaryImg,
  } = params

  const pattern = patternOverride ?? resolveBundlePattern(bundle as BundleExcelExportBundle)
  const isDirectOmr = pattern.rule_type === 'DIRECT_OMR' || pattern.total_questions <= 0
  const numQ = isDirectOmr ? 0 : pattern.total_questions
  const subparts = pattern.subparts.length > 0 ? pattern.subparts : ['a', 'b', 'c']
  const maxRaw = Number(bundle.see_max_marks || pattern.max_raw_marks || 100)

  const wb = new ExcelJS.Workbook()
  wb.creator = branding.name || 'Mango Tree ERP'
  wb.created = new Date()

  const wsMarks = wb.addWorksheet('Marks Entry', {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 9 }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.35, header: 0.2, footer: 0.2 },
    },
  })
  wsMarks.pageSetup.printTitlesRow = '8:9'

  const wsPrint = wb.addWorksheet('Print', {
    views: [{ state: 'frozen', ySplit: 5 }],
    pageSetup: {
      paperSize: 9,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      horizontalCentered: true,
      margins: { left: 0.45, right: 0.45, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 },
    },
  })
  wsPrint.pageSetup.printTitlesRow = '5:5'

  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF94A3B8' } },
    left: { style: 'thin', color: { argb: 'FF94A3B8' } },
    bottom: { style: 'thin', color: { argb: 'FF94A3B8' } },
    right: { style: 'thin', color: { argb: 'FF94A3B8' } },
  }
  const headerBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF475569' } },
    left: { style: 'thin', color: { argb: 'FF475569' } },
    bottom: { style: 'medium', color: { argb: 'FF334155' } },
    right: { style: 'thin', color: { argb: 'FF475569' } },
  }
  const centerAlign: Partial<ExcelJS.Alignment> = { horizontal: 'center', vertical: 'middle', wrapText: true }

  const styleCell = (
    cell: ExcelJS.Cell,
    opts: {
      bold?: boolean
      size?: number
      bg?: string
      fg?: string
      locked?: boolean
      border?: boolean | 'header'
      align?: Partial<ExcelJS.Alignment>
      numFmt?: string
    }
  ) => {
    cell.font = {
      name: 'Calibri',
      bold: Boolean(opts.bold),
      size: opts.size ?? 10,
      color: opts.fg ? { argb: opts.fg } : { argb: 'FF0F172A' },
    }
    if (opts.bg) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: opts.bg } }
    }
    if (opts.border === 'header') cell.border = headerBorder
    else if (opts.border !== false) cell.border = thinBorder
    cell.alignment = opts.align ?? centerAlign
    cell.protection = { locked: opts.locked !== false }
    if (opts.numFmt) cell.numFmt = opts.numFmt
  }

  const qSpan = subparts.length + 1
  const totalSeeCol = isDirectOmr ? 3 : 3 + numQ * qSpan
  const modCol = totalSeeCol + 1
  const diffCol = totalSeeCol + 2
  const finalCol = totalSeeCol + 3
  const finalColLetter = colIndexToLetter(finalCol)
  const totalSeeLetter = colIndexToLetter(totalSeeCol)
  const modLetter = colIndexToLetter(modCol)
  const finalLetter = colIndexToLetter(finalCol)

  wsMarks.getRow(1).height = 24
  wsMarks.mergeCells(`A1:${finalColLetter}1`)
  wsMarks.getCell('A1').value = branding.name
  styleCell(wsMarks.getCell('A1'), { bold: true, size: 15, fg: 'FF0F172A', border: false })

  wsMarks.getRow(2).height = 17
  wsMarks.mergeCells(`A2:${finalColLetter}2`)
  wsMarks.getCell('A2').value = branding.address_line || ''
  styleCell(wsMarks.getCell('A2'), { bold: false, size: 10, fg: 'FF334155', border: false })

  wsMarks.getRow(3).height = 17
  wsMarks.mergeCells(`A3:${finalColLetter}3`)
  wsMarks.getCell('A3').value = [branding.university_affiliation, `Pattern: ${pattern.name}`].filter(Boolean).join('  |  ')
  styleCell(wsMarks.getCell('A3'), { bold: true, size: 10, fg: 'FF334155', border: false })

  wsMarks.getRow(4).height = 6

  wsMarks.getRow(5).height = 19
  wsMarks.mergeCells(`A5:${finalColLetter}5`)
  wsMarks.getCell('A5').value = `Semester End Examination — ${cycle.name}${cycle.code ? ` (${cycle.code})` : ''}`
  styleCell(wsMarks.getCell('A5'), { bold: true, size: 11, fg: 'FF1E293B', bg: 'FFF1F5F9', border: false })

  wsMarks.getRow(6).height = 19
  wsMarks.mergeCells(`A6:${finalColLetter}6`)
  wsMarks.getCell('A6').value = `Bundle: ${bundle.bundle_code}  |  Course: ${bundle.effective_course_code} — ${bundle.course_title}  |  Branch: ${bundle.program_code || 'ALL'}  |  Pattern: ${pattern.code}`
  styleCell(wsMarks.getCell('A6'), { bold: true, size: 10, fg: 'FF1E3A8A', bg: 'FFEFF6FF', border: false })

  wsMarks.getRow(7).height = 6

  wsMarks.getRow(8).height = 24
  wsMarks.getRow(9).height = 19

  wsMarks.mergeCells('A8:A9')
  wsMarks.getCell('A8').value = 'Sl. No.'
  styleCell(wsMarks.getCell('A8'), { bold: true, size: 10, bg: 'FFE2E8F0', border: 'header' })
  styleCell(wsMarks.getCell('A9'), { bold: true, size: 10, bg: 'FFE2E8F0', border: 'header' })

  wsMarks.mergeCells('B8:B9')
  wsMarks.getCell('B8').value = 'Coding No.'
  styleCell(wsMarks.getCell('B8'), { bold: true, size: 10, bg: 'FFE2E8F0', border: 'header' })
  styleCell(wsMarks.getCell('B9'), { bold: true, size: 10, bg: 'FFE2E8F0', border: 'header' })

  const qTotalColLetters: Record<number, string> = {}
  if (!isDirectOmr) {
    let col = 3
    for (let q = 1; q <= numQ; q += 1) {
      const startL = colIndexToLetter(col)
      const endSubL = colIndexToLetter(col + subparts.length - 1)
      if (subparts.length > 1) {
        wsMarks.mergeCells(`${startL}8:${endSubL}8`)
      }
      wsMarks.getCell(`${startL}8`).value = `Q. ${q}`
      for (let sIdx = 0; sIdx < subparts.length; sIdx += 1) {
        styleCell(wsMarks.getCell(8, col + sIdx), { bold: true, size: 10, bg: 'FFE2E8F0', border: true })
        const subCell = wsMarks.getCell(9, col + sIdx)
        subCell.value = subparts[sIdx]
        styleCell(subCell, { bold: true, size: 9.5, bg: 'FFF1F5F9', border: 'header' })
      }
      const qTotCol = col + subparts.length
      const qTotL = colIndexToLetter(qTotCol)
      qTotalColLetters[q] = qTotL
      wsMarks.mergeCells(`${qTotL}8:${qTotL}9`)
      wsMarks.getCell(`${qTotL}8`).value = `Q.${q} Total`
      styleCell(wsMarks.getCell(`${qTotL}8`), { bold: true, size: 9, bg: 'FFDBEAFE', fg: 'FF1E3A8A', border: 'header' })
      styleCell(wsMarks.getCell(`${qTotL}9`), { bold: true, size: 9, bg: 'FFDBEAFE', fg: 'FF1E3A8A', border: 'header' })
      col += qSpan
    }
  }

  const endHeaders = [
    { col: totalSeeCol, label: `Total SEE Marks (${maxRaw})`, bg: 'FFE2E8F0', fg: 'FF0F172A' },
    { col: modCol, label: 'Total Moderation', bg: 'FFFEF3C7', fg: 'FF92400E' },
    { col: diffCol, label: 'Marks Difference', bg: 'FFE2E8F0', fg: 'FF0F172A' },
    { col: finalCol, label: `Final SEE Marks (${maxRaw})`, bg: 'FFD1FAE5', fg: 'FF065F46' },
  ]
  for (const h of endHeaders) {
    const l = colIndexToLetter(h.col)
    wsMarks.mergeCells(`${l}8:${l}9`)
    wsMarks.getCell(`${l}8`).value = h.label
    styleCell(wsMarks.getCell(`${l}8`), { bold: true, size: 9.5, bg: h.bg, fg: h.fg, border: 'header' })
    styleCell(wsMarks.getCell(`${l}9`), { bold: true, size: 9.5, bg: h.bg, fg: h.fg, border: 'header' })
  }

  let rowNum = 10
  let maxDummyLen = 10
  for (let i = 0; i < scripts.length; i += 1) {
    const s = scripts[i]
    maxDummyLen = Math.max(maxDummyLen, String(s.dummy_code ?? '').length)
    wsMarks.getRow(rowNum).height = 22

    wsMarks.getCell(rowNum, 1).value = s.script_sequence || i + 1
    styleCell(wsMarks.getCell(rowNum, 1), { locked: true, bg: 'FFF8FAFC' })

    wsMarks.getCell(rowNum, 2).value = s.dummy_code
    styleCell(wsMarks.getCell(rowNum, 2), { bold: true, size: 10.5, locked: true, bg: 'FFF8FAFC' })

    if (s.is_absent || s.is_malpractice) {
      const label = s.is_malpractice ? 'MALPRACTICE' : 'ABSENT'
      for (let c = 3; c < finalCol; c += 1) {
        wsMarks.getCell(rowNum, c).value = ''
        styleCell(wsMarks.getCell(rowNum, c), { locked: true, bg: 'FFE2E8F0' })
      }
      wsMarks.getCell(rowNum, finalCol).value = label
      styleCell(wsMarks.getCell(rowNum, finalCol), { bold: true, locked: true, bg: 'FFFECACA', fg: 'FF991B1B' })
    } else {
      if (!isDirectOmr) {
        let col = 3
        const subpartRanges: string[] = []
        for (let q = 1; q <= numQ; q += 1) {
          const startL = colIndexToLetter(col)
          const endSubL = colIndexToLetter(col + subparts.length - 1)
          const qMax = getQuestionMax(pattern, q)
          subpartRanges.push(`${startL}${rowNum}:${endSubL}${rowNum}`)

          for (let sIdx = 0; sIdx < subparts.length; sIdx += 1) {
            const partKey = subparts[sIdx]
            const existingVal = s.question_marks_json?.[String(q)]?.[partKey]
            const subCell = wsMarks.getCell(rowNum, col + sIdx)
            subCell.value = typeof existingVal === 'number' && Number.isFinite(existingVal) ? existingVal : null
            styleCell(subCell, { locked: false, bg: 'FFFFF9C4', numFmt: '0.##' })
            subCell.dataValidation = {
              type: 'decimal',
              operator: 'between',
              allowBlank: true,
              formulae: [0, qMax],
              showErrorMessage: true,
              errorTitle: 'Invalid Marks',
              error: `Enter a value between 0 and ${qMax}.`,
            }
          }
          const qTotCell = wsMarks.getCell(rowNum, col + subparts.length)
          qTotCell.value = { formula: `=SUM(${startL}${rowNum}:${endSubL}${rowNum})` }
          styleCell(qTotCell, { bold: true, locked: true, bg: 'FFF1F5F9', numFmt: '0.##;-0.##;""' })
          col += qSpan
        }
        const totCell = wsMarks.getCell(rowNum, totalSeeCol)
        totCell.value = {
          formula: buildPatternTotalFormula(pattern, rowNum, qTotalColLetters, subpartRanges, maxRaw),
        }
        styleCell(totCell, { bold: true, locked: true, bg: 'FFF8FAFC', numFmt: '0.##' })
      } else {
        const totCell = wsMarks.getCell(rowNum, totalSeeCol)
        totCell.value = s.see_marks_raw ?? null
        styleCell(totCell, { bold: true, locked: false, bg: 'FFFFF9C4', numFmt: '0.##' })
        totCell.dataValidation = {
          type: 'decimal',
          operator: 'between',
          allowBlank: true,
          formulae: [0, maxRaw],
          showErrorMessage: true,
          errorTitle: 'Invalid Marks',
          error: `Enter a value between 0 and ${maxRaw}.`,
        }
      }

      const modCell = wsMarks.getCell(rowNum, modCol)
      modCell.value = s.moderation_marks ?? null
      styleCell(modCell, { locked: false, bg: 'FFFFF9C4', numFmt: '0.##' })
      modCell.dataValidation = {
        type: 'decimal',
        operator: 'between',
        allowBlank: true,
        formulae: [0, maxRaw],
        showErrorMessage: true,
        errorTitle: 'Invalid Moderation Marks',
        error: `Enter a value between 0 and ${maxRaw}.`,
      }

      const diffCell = wsMarks.getCell(rowNum, diffCol)
      diffCell.value = {
        formula: `=IF(AND(${totalSeeLetter}${rowNum}<>"",${modLetter}${rowNum}<>"",${modLetter}${rowNum}>0),${totalSeeLetter}${rowNum}-${modLetter}${rowNum},"")`,
      }
      styleCell(diffCell, { locked: true, bg: 'FFF8FAFC', numFmt: '0.##' })

      const finalCell = wsMarks.getCell(rowNum, finalCol)
      finalCell.value = {
        formula: `=IF(AND(${totalSeeLetter}${rowNum}="",${modLetter}${rowNum}=""),"",MAX(${totalSeeLetter}${rowNum},${modLetter}${rowNum}))`,
      }
      styleCell(finalCell, { bold: true, size: 10.5, locked: true, bg: 'FFECFDF5', fg: 'FF065F46', numFmt: '0.##' })
    }
    rowNum += 1
  }

  const evalRow = rowNum + 2
  wsMarks.getRow(evalRow).height = 24
  wsMarks.mergeCells(evalRow, 1, evalRow, 2)
  wsMarks.getCell(evalRow, 1).value = 'Evaluator Name:'
  styleCell(wsMarks.getCell(evalRow, 1), { bold: true, bg: 'FFE2E8F0' })
  styleCell(wsMarks.getCell(evalRow, 2), { bold: true, bg: 'FFE2E8F0' })

  const evalMergeEnd = Math.min(finalCol, 6)
  wsMarks.mergeCells(evalRow, 3, evalRow, evalMergeEnd)
  wsMarks.getCell(evalRow, 3).value = bundle.evaluator_name || ''
  for (let c = 3; c <= evalMergeEnd; c += 1) {
    styleCell(wsMarks.getCell(evalRow, c), {
      bold: true,
      size: 11,
      locked: false,
      bg: 'FFFFF9C4',
      fg: 'FF1E3A8A',
      align: { horizontal: 'left', vertical: 'middle' },
    })
  }
  const evalInputRef = `C${evalRow}`

  wsMarks.getColumn(1).width = 6.5
  wsMarks.getColumn(2).width = Math.min(26, Math.max(13, maxDummyLen + 4))
  if (!isDirectOmr) {
    for (let c = 3; c < totalSeeCol; c += 1) {
      const isQTot = (c - 3) % qSpan === subparts.length
      wsMarks.getColumn(c).width = isQTot ? 6.8 : 4.8
    }
  }
  wsMarks.getColumn(totalSeeCol).width = 12.5
  wsMarks.getColumn(modCol).width = 12.5
  wsMarks.getColumn(diffCol).width = 12.5
  wsMarks.getColumn(finalCol).width = 13.5

  await wsMarks.protect(sheetPassword, {
    selectLockedCells: true,
    selectUnlockedCells: true,
  })

  // PRINT SHEET
  wsPrint.getRow(1).height = 38
  wsPrint.mergeCells('A1:D1')
  wsPrint.getCell('A1').value = branding.name
  styleCell(wsPrint.getCell('A1'), { bold: true, size: 15, fg: 'FF0F172A', border: false })

  wsPrint.getRow(2).height = 17
  wsPrint.mergeCells('A2:D2')
  wsPrint.getCell('A2').value =
    [branding.address_line, branding.university_affiliation].filter(Boolean).join('  |  ') ||
    `Semester End Examination — ${cycle.name}`
  styleCell(wsPrint.getCell('A2'), { bold: false, size: 9.5, fg: 'FF334155', border: false })

  wsPrint.getRow(3).height = 20
  wsPrint.mergeCells('A3:D3')
  wsPrint.getCell('A3').value = `Examination: ${cycle.name}${cycle.code ? ` (${cycle.code})` : ''}  |  Bundle: ${bundle.bundle_code}`
  styleCell(wsPrint.getCell('A3'), { bold: true, size: 10.5, fg: 'FF1E293B', bg: 'FFF1F5F9', border: false })

  wsPrint.getRow(4).height = 20
  wsPrint.mergeCells('A4:D4')
  wsPrint.getCell('A4').value = `Course: ${bundle.effective_course_code} — ${bundle.course_title}  |  Branch: ${bundle.program_code || 'ALL'}`
  styleCell(wsPrint.getCell('A4'), { bold: true, size: 10, fg: 'FF1E3A8A', bg: 'FFEFF6FF', border: false })

  if (logoImg) {
    try {
      const imgId = wb.addImage({ base64: logoImg.base64, extension: logoImg.extension })
      wsPrint.addImage(imgId, { tl: { col: 0.1, row: 0.08 }, ext: { width: 44, height: 44 } })
    } catch {
      // ignore
    }
  }
  if (secondaryImg) {
    try {
      const imgId = wb.addImage({ base64: secondaryImg.base64, extension: secondaryImg.extension })
      wsPrint.addImage(imgId, { tl: { col: 3.45, row: 0.08 }, ext: { width: 44, height: 44 } })
    } catch {
      // ignore
    }
  }

  wsPrint.getRow(5).height = 26
  const printHeaders = ['Sl. No.', 'Answer Booklet Code', `SEE Marks in Figures (${maxRaw})`, 'SEE Marks in Words']
  for (let c = 0; c < printHeaders.length; c += 1) {
    wsPrint.getCell(5, c + 1).value = printHeaders[c]
    styleCell(wsPrint.getCell(5, c + 1), { bold: true, size: 10.5, bg: 'FFE2E8F0', border: 'header' })
  }

  let pRow = 6
  for (let i = 0; i < scripts.length; i += 1) {
    const s = scripts[i]
    wsPrint.getRow(pRow).height = 22
    const zebraBg = i % 2 === 1 ? 'FFF8FAFC' : undefined

    wsPrint.getCell(pRow, 1).value = s.script_sequence || i + 1
    styleCell(wsPrint.getCell(pRow, 1), { locked: true, bg: zebraBg })

    wsPrint.getCell(pRow, 2).value = s.dummy_code
    styleCell(wsPrint.getCell(pRow, 2), { bold: true, size: 10.5, locked: true, bg: zebraBg })

    if (s.is_absent || s.is_malpractice) {
      wsPrint.getCell(pRow, 3).value = s.is_malpractice ? 'MALPRACTICE' : 'ABSENT'
      styleCell(wsPrint.getCell(pRow, 3), { bold: true, locked: true, bg: 'FFFECACA', fg: 'FF991B1B' })
      wsPrint.getCell(pRow, 4).value = '-'
      styleCell(wsPrint.getCell(pRow, 4), { locked: true, bg: 'FFE2E8F0' })
    } else {
      const srcRow = 10 + i
      wsPrint.getCell(pRow, 3).value = {
        formula: `=IF('Marks Entry'!${finalLetter}${srcRow}="","",'Marks Entry'!${finalLetter}${srcRow})`,
      }
      styleCell(wsPrint.getCell(pRow, 3), { bold: true, size: 11, locked: true, bg: zebraBg, numFmt: '0.##' })

      wsPrint.getCell(pRow, 4).value = { formula: buildDigitWordsFormula(`C${pRow}`) }
      styleCell(wsPrint.getCell(pRow, 4), {
        locked: true,
        bg: zebraBg,
        align: { horizontal: 'left', vertical: 'middle', wrapText: true },
      })
    }
    pRow += 1
  }

  wsPrint.getColumn(1).width = 9
  wsPrint.getColumn(2).width = Math.min(28, Math.max(20, maxDummyLen + 6))
  wsPrint.getColumn(3).width = 25
  wsPrint.getColumn(4).width = 38

  const sigRow = pRow + 3
  wsPrint.getRow(sigRow).height = 24
  wsPrint.getCell(sigRow, 2).value = 'Evaluator Name:'
  styleCell(wsPrint.getCell(sigRow, 2), {
    bold: true,
    size: 11,
    border: false,
    align: { horizontal: 'right', vertical: 'middle' },
  })
  wsPrint.getCell(sigRow, 3).value = {
    formula: `=IF('Marks Entry'!${evalInputRef}="","",'Marks Entry'!${evalInputRef})`,
  }
  styleCell(wsPrint.getCell(sigRow, 3), {
    bold: true,
    size: 11,
    fg: 'FF1D4ED8',
    border: false,
    align: { horizontal: 'left', vertical: 'middle' },
  })
  wsPrint.getCell(sigRow, 4).value = 'Signature with Date: _________________________'
  styleCell(wsPrint.getCell(sigRow, 4), {
    bold: true,
    size: 10,
    border: false,
    align: { horizontal: 'left', vertical: 'middle' },
  })

  const coeRow = sigRow + 3
  wsPrint.getRow(coeRow).height = 22
  wsPrint.mergeCells(`A${coeRow}:B${coeRow}`)
  wsPrint.getCell(`A${coeRow}`).value = 'Chief Valuator / Custodian Signature'
  styleCell(wsPrint.getCell(`A${coeRow}`), {
    bold: true,
    size: 9.5,
    fg: 'FF475569',
    border: false,
    align: { horizontal: 'left', vertical: 'middle' },
  })
  wsPrint.mergeCells(`C${coeRow}:D${coeRow}`)
  wsPrint.getCell(`C${coeRow}`).value = 'Controller of Examinations (COE)'
  styleCell(wsPrint.getCell(`C${coeRow}`), {
    bold: true,
    size: 9.5,
    fg: 'FF475569',
    border: false,
    align: { horizontal: 'right', vertical: 'middle' },
  })

  await wsPrint.protect(sheetPassword, {
    selectLockedCells: true,
    selectUnlockedCells: true,
  })

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer
}

export async function downloadSingleLockedBundleExcel(params: {
  institutionId: string
  institutionName: string
  cycle: ExamCycle
  bundle: BundleExcelExportBundle
  scripts: ExamBundleScriptItem[]
}): Promise<void> {
  const { institutionId, institutionName, cycle, bundle, scripts } = params
  const branding = await fetchInstitutionBranding(institutionId, institutionName)
  const logoUrls = getBrandingLogoUrls(branding)
  const [logoImg, secondaryImg] = await Promise.all([
    fetchImageForExcel(logoUrls.primary),
    fetchImageForExcel(logoUrls.secondary),
  ])
  const buf = await createLockedBundleWorkbookBuffer({
    bundle,
    scripts,
    cycle,
    branding,
    logoImg,
    secondaryImg,
  })
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${bundle.bundle_code}_${bundle.program_code}_${bundle.effective_course_code}.xlsx`.replace(
    /[^A-Za-z0-9._-]+/g,
    '_'
  )
  a.click()
  URL.revokeObjectURL(url)
}

export async function downloadHybridBundlesZip(params: {
  institutionId: string
  institutionName: string
  cycle: ExamCycle
  bundles: BundleExcelExportBundle[]
  scriptsByBundleId: Map<string, ExamBundleScriptItem[]>
}): Promise<void> {
  const { institutionId, institutionName, cycle, bundles, scriptsByBundleId } = params
  const branding = await fetchInstitutionBranding(institutionId, institutionName)
  const logoUrls = getBrandingLogoUrls(branding)
  const [logoImg, secondaryImg] = await Promise.all([
    fetchImageForExcel(logoUrls.primary),
    fetchImageForExcel(logoUrls.secondary),
  ])

  const zip = new JSZip()
  const keyRows: Array<Array<string | number>> = []

  for (const b of bundles) {
    const scripts = scriptsByBundleId.get(b.id) ?? []
    const xlsxBuf = await createLockedBundleWorkbookBuffer({
      bundle: b,
      scripts,
      cycle,
      branding,
      logoImg,
      secondaryImg,
    })
    const safeName = `${b.bundle_code}_${b.program_code}_${b.effective_course_code}`.replace(/[^A-Za-z0-9_-]+/g, '_')
    const safeCourseFolder = b.effective_course_code.replace(/[^A-Za-z0-9_-]+/g, '_') || 'GENERAL'
    zip.file(`Excel_Bundles/${safeCourseFolder}/${safeName}.xlsx`, xlsxBuf)

    for (const s of scripts) {
      keyRows.push([
        b.bundle_code,
        b.effective_course_code,
        b.course_title,
        b.program_code,
        s.script_sequence,
        s.dummy_code,
        s.student_reg_no,
        s.student_name,
        s.is_malpractice ? 'MALPRACTICE' : s.is_absent ? 'ABSENT' : 'PRESENT',
      ])
    }
  }

  const keyWb = new ExcelJS.Workbook()
  const keyWs = keyWb.addWorksheet('MASTER_SECRET_KEY')
  keyWs.addRow(['Bundle_Code', 'Course_Code', 'Course_Title', 'Branch', 'Sl_No', 'Dummy_ID', 'USN', 'Student_Name', 'Status'])
  keyWs.getRow(1).font = { bold: true }
  for (const r of keyRows) keyWs.addRow(r)
  keyWs.columns.forEach((col) => {
    col.width = 18
  })
  const keyBuf = await keyWb.xlsx.writeBuffer()
  zip.file('MASTER_SECRET_KEY.xlsx', keyBuf)

  const blob = await zip.generateAsync({ type: 'blob' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `Hybrid_Evaluation_Bundles_${cycle.code.replace(/[^A-Za-z0-9_-]+/g, '_')}.zip`
  a.click()
  URL.revokeObjectURL(url)
}

export interface ParsedBundleExcelRow {
  dummy_code: string
  see_marks_raw: number | null
  moderation_marks: number | null
  final_see_marks: number | null
  status_text: string | null
}

export interface ParsedBundleExcelResult {
  bundle_code_hint: string | null
  pattern_code_hint: string | null
  evaluator_name: string | null
  rows: ParsedBundleExcelRow[]
}

function readNumericCell(cell: ExcelJS.Cell): number | null {
  const val = cell.value
  if (val === null || val === undefined || val === '') return null
  if (typeof val === 'number' && Number.isFinite(val)) return val
  if (typeof val === 'object' && 'result' in val) {
    const res = (val as { result?: unknown }).result
    if (typeof res === 'number' && Number.isFinite(res)) return res
    if (typeof res === 'string' && res.trim() !== '' && !Number.isNaN(Number(res))) return Number(res)
    return null
  }
  if (typeof val === 'string') {
    const trimmed = val.trim()
    if (!trimmed) return null
    const num = Number(trimmed)
    return Number.isFinite(num) ? num : null
  }
  return null
}

function readTextCell(cell: ExcelJS.Cell): string {
  const val = cell.value
  if (val === null || val === undefined) return ''
  if (typeof val === 'string') return val.trim()
  if (typeof val === 'number') return String(val)
  if (typeof val === 'object' && 'result' in val) {
    const res = (val as { result?: unknown }).result
    return res === null || res === undefined ? '' : String(res).trim()
  }
  if (typeof val === 'object' && 'richText' in val && Array.isArray((val as { richText?: unknown[] }).richText)) {
    return (val as { richText: Array<{ text?: string }> }).richText.map((r) => r.text ?? '').join('').trim()
  }
  return String(val).trim()
}

function computeExcelQuestionScore(
  pattern: EvaluationPatternConfig,
  qMap: QuestionMarksMap,
  moderationMarks: number | null
): { totalSeeMarks: number | null; finalSeeMarks: number | null } {
  const questionTotals: Record<number, number> = {}
  let hasAnyInput = false
  for (let q = 1; q <= pattern.total_questions; q += 1) {
    const parts = qMap[String(q)] ?? {}
    let sum = 0
    for (const val of Object.values(parts)) {
      if (val !== null && val !== undefined && Number.isFinite(val)) {
        hasAnyInput = true
        sum += val
      }
    }
    questionTotals[q] = Number(sum.toFixed(2))
  }

  let totalRaw = 0
  if (pattern.rule_type === 'PAIRED_OR' && pattern.or_pairs.length > 0) {
    for (const [a, b] of pattern.or_pairs) {
      totalRaw += Math.max(questionTotals[a] ?? 0, questionTotals[b] ?? 0)
    }
  } else if (pattern.rule_type === 'BEST_N_PLUS_MANDATORY') {
    const mandatorySet = new Set(pattern.mandatory_questions)
    const optionalPool =
      pattern.optional_questions.length > 0
        ? pattern.optional_questions.filter((q) => !mandatorySet.has(q))
        : Array.from({ length: pattern.total_questions }, (_, i) => i + 1).filter((q) => !mandatorySet.has(q))
    const ranked = optionalPool
      .map((q) => ({ q, val: questionTotals[q] ?? 0 }))
      .sort((a, b) => b.val - a.val || a.q - b.q)
    for (const item of ranked.slice(0, Math.max(0, pattern.pick_best_n))) {
      totalRaw += item.val
    }
    for (const mq of pattern.mandatory_questions) {
      totalRaw += questionTotals[mq] ?? 0
    }
  } else {
    for (let q = 1; q <= pattern.total_questions; q += 1) {
      totalRaw += questionTotals[q] ?? 0
    }
  }

  const clampedTotal = hasAnyInput ? Number(Math.min(pattern.max_raw_marks, totalRaw).toFixed(2)) : null
  const mod = moderationMarks !== null && Number.isFinite(moderationMarks) ? moderationMarks : null
  const finalSee =
    clampedTotal !== null
      ? mod !== null && mod > 0
        ? Math.max(clampedTotal, mod)
        : clampedTotal
      : null
  return { totalSeeMarks: clampedTotal, finalSeeMarks: finalSee }
}

export async function parseLockedBundleExcelFile(
  fileBuffer: ArrayBuffer,
  fallbackPattern?: EvaluationPatternConfig
): Promise<ParsedBundleExcelResult> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(fileBuffer)

  const ws = wb.getWorksheet('Marks Entry') ?? wb.worksheets[0]
  if (!ws) throw new Error('Excel workbook has no readable worksheet.')

  const row6Text = readTextCell(ws.getCell('A6'))
  const bundleMatch = row6Text.match(/Bundle:\s*([^|]+)/i)
  const patternMatch = row6Text.match(/Pattern:\s*([A-Z0-9_-]+)/i)
  const bundleCodeHint = bundleMatch ? bundleMatch[1].trim() : null
  const patternCodeHint = patternMatch ? patternMatch[1].trim() : null

  let pattern = fallbackPattern ?? BUILTIN_EVALUATION_PATTERNS[0]
  if (patternCodeHint) {
    try {
      pattern = resolvePattern(patternCodeHint, null, BUILTIN_EVALUATION_PATTERNS)
    } catch {
      // keep fallback
    }
  }

  let headerRow = 8
  for (let r = 1; r <= Math.min(20, ws.rowCount); r += 1) {
    const bText = readTextCell(ws.getCell(r, 2)).toUpperCase()
    if (bText.includes('CODING') || bText.includes('DUMMY') || bText.includes('BOOKLET')) {
      headerRow = r
      break
    }
  }

  let totalSeeCol = -1
  let modCol = -1
  let finalCol = -1
  const subpartCols: Array<{ qNum: number; part: string; col: number }> = []
  let activeQ = 0

  for (let c = 3; c <= ws.columnCount; c += 1) {
    const topLabel = readTextCell(ws.getCell(headerRow, c))
    const subLabel = readTextCell(ws.getCell(headerRow + 1, c))
    const topUp = topLabel.toUpperCase()

    const qMatch = topUp.match(/^Q\.?\s*(\d+)$/)
    if (qMatch) activeQ = Number(qMatch[1])

    if (topUp.includes('FINAL SEE')) {
      finalCol = c
    } else if (topUp.includes('MODERATION')) {
      modCol = c
    } else if (topUp.includes('TOTAL SEE')) {
      totalSeeCol = c
    } else if (activeQ > 0 && !topUp.includes('TOTAL') && subLabel && /^[a-z]$/i.test(subLabel)) {
      subpartCols.push({ qNum: activeQ, part: subLabel.toLowerCase(), col: c })
    }
  }

  if (!patternCodeHint && subpartCols.length > 0) {
    const maxQSeen = Math.max(...subpartCols.map((s) => s.qNum))
    if (maxQSeen === 8) {
      pattern = BUILTIN_EVALUATION_PATTERNS.find((p) => p.code === 'PG_8Q_BEST4_Q8M') ?? pattern
    } else if (maxQSeen === 10) {
      pattern = BUILTIN_EVALUATION_PATTERNS.find((p) => p.code === 'VTU_10Q_5MOD_OR') ?? pattern
    }
  }

  let evaluatorName: string | null = null
  const rows: ParsedBundleExcelRow[] = []
  const dataStart =
    readTextCell(ws.getCell(headerRow + 1, 3)).toLowerCase() === 'a' || totalSeeCol > 0 ? headerRow + 2 : headerRow + 1

  for (let r = dataStart; r <= ws.rowCount; r += 1) {
    const col1 = readTextCell(ws.getCell(r, 1))
    const col2 = readTextCell(ws.getCell(r, 2))

    if (col1.toLowerCase().includes('evaluator name')) {
      const candidate = readTextCell(ws.getCell(r, 3)) || readTextCell(ws.getCell(r, 4))
      if (candidate) evaluatorName = candidate
      continue
    }

    if (!col2) continue
    const dummy = col2.trim().toUpperCase()
    if (!dummy || dummy === 'CODING NO.' || dummy === 'DUMMY_CODE') continue

    const finalText = finalCol > 0 ? readTextCell(ws.getCell(r, finalCol)).toUpperCase() : ''
    if (finalText === 'ABSENT' || finalText === 'MALPRACTICE') {
      rows.push({
        dummy_code: dummy,
        see_marks_raw: null,
        moderation_marks: null,
        final_see_marks: null,
        status_text: finalText,
      })
      continue
    }

    const modVal = modCol > 0 ? readNumericCell(ws.getCell(r, modCol)) : null

    let computedTotal: number | null = null
    let computedFinal: number | null = null
    if (subpartCols.length > 0) {
      const qMap: QuestionMarksMap = {}
      let anySub = false
      for (const sc of subpartCols) {
        const num = readNumericCell(ws.getCell(r, sc.col))
        if (num !== null) {
          anySub = true
          const qKey = String(sc.qNum)
          if (!qMap[qKey]) qMap[qKey] = {}
          qMap[qKey][sc.part] = num
        }
      }
      if (anySub) {
        const score = computeExcelQuestionScore(pattern, qMap, modVal)
        computedTotal = score.totalSeeMarks
        computedFinal = score.finalSeeMarks
      }
    }

    const cachedTotal = totalSeeCol > 0 ? readNumericCell(ws.getCell(r, totalSeeCol)) : null
    const cachedFinal = finalCol > 0 ? readNumericCell(ws.getCell(r, finalCol)) : null

    const rawSee = computedTotal ?? cachedTotal ?? cachedFinal
    const finalSee =
      computedFinal ??
      (rawSee !== null && modVal !== null && modVal > 0 ? Math.max(rawSee, modVal) : cachedFinal ?? rawSee)

    rows.push({
      dummy_code: dummy,
      see_marks_raw: rawSee,
      moderation_marks: modVal,
      final_see_marks: finalSee,
      status_text: null,
    })
  }

  return {
    bundle_code_hint: bundleCodeHint,
    pattern_code_hint: patternCodeHint,
    evaluator_name: evaluatorName,
    rows,
  }
}
