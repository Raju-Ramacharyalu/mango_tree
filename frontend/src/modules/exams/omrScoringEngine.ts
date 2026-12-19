import {
  OMR_VERSION_CODES,
  type OmrVersionCode,
  type OmrVersionPack,
} from '@/modules/qp-vault/jitQpEngine'

export type OmrAssessmentScope = 'SEE' | 'IA1' | 'IA2' | 'IA3'

export type OmrVersionKeyMap = Record<OmrVersionCode, Record<string, string>>
export type OmrQuestionMarksMap = Record<OmrVersionCode, Record<string, number>>

export interface PublishedOmrKeyRecord {
  id: string
  institution_id: string
  exam_cycle_id: string | null
  academic_year: string
  term: 'ODD' | 'EVEN' | 'SUMMER'
  course_id: string | null
  course_code: string
  course_title: string
  scheme_year: number
  assessment_scope: OmrAssessmentScope
  set_label: string
  seed_hash: string
  source_assembly_id: string | null
  shuffle_options: boolean
  total_questions: number
  max_raw_marks: number
  scale_to_marks: number
  version_keys_json: OmrVersionKeyMap
  question_marks_json: OmrQuestionMarksMap
  is_active: boolean
  published_at: string
}

export interface OmrResponseRowInput {
  row_index: number
  identifier: string
  student_name?: string
  version_code: string
  responses: Record<number, string>
}

export type OmrFlagCode = 'INVALID_VERSION' | 'MULTI_FILL' | 'HIGH_BLANK' | 'NO_RESPONSES'

export interface ScoredOmrStudentRow {
  row_index: number
  identifier: string
  student_name: string
  version_code: OmrVersionCode | null
  raw_version: string
  correct_count: number
  wrong_count: number
  blank_count: number
  multi_fill_count: number
  raw_marks: number
  max_raw_marks: number
  scaled_marks: number
  scale_to_marks: number
  percentage: number
  flags: OmrFlagCode[]
  irregular_questions: number[]
}

export interface OmrItemStat {
  q_no: number
  attempted: number
  correct: number
  wrong: number
  blank: number
  multi_fill: number
  facility_pct: number
}

export interface OmrBatchEvaluationResult {
  rows: ScoredOmrStudentRow[]
  item_stats: OmrItemStat[]
  summary: {
    total_scripts: number
    flagged_scripts: number
    valid_scripts: number
    avg_raw_marks: number
    avg_scaled_marks: number
    max_raw_scored: number
    min_raw_scored: number
    version_counts: Record<OmrVersionCode, number>
  }
}

export function buildPublishedOmrKeyPayload(params: {
  pack: OmrVersionPack
  institutionId: string
  examCycleId: string | null
  academicYear: string
  term: 'ODD' | 'EVEN' | 'SUMMER'
  courseId: string | null
  assessmentScope: OmrAssessmentScope
  scaleToMarks?: number
  sourceAssemblyId?: string | null
  publishedBy: string | null
}) {
  const {
    pack,
    institutionId,
    examCycleId,
    academicYear,
    term,
    courseId,
    assessmentScope,
    sourceAssemblyId = null,
    publishedBy,
  } = params

  const versionKeys = {} as OmrVersionKeyMap
  const questionMarks = {} as OmrQuestionMarksMap

  for (const code of OMR_VERSION_CODES) {
    const ver = pack.versions[code]
    const kMap: Record<string, string> = {}
    const mMap: Record<string, number> = {}
    for (const item of ver.items) {
      const qKey = String(item.q_no)
      if (item.correct_option) kMap[qKey] = item.correct_option.trim().toUpperCase()
      mMap[qKey] = Number(item.max_marks) || 1
    }
    versionKeys[code] = kMap
    questionMarks[code] = mMap
  }

  const maxRaw = Math.max(1, Number(pack.versions.A.total_marks) || pack.versions.A.total_questions || 50)
  const scaleTo = Math.max(1, Number(params.scaleToMarks ?? maxRaw))

  return {
    institution_id: institutionId,
    exam_cycle_id: examCycleId,
    academic_year: academicYear,
    term,
    course_id: courseId,
    course_code: pack.course_code.trim().toUpperCase(),
    course_title: pack.course_title,
    scheme_year: pack.scheme_year,
    assessment_scope: assessmentScope,
    set_label: pack.set_label,
    seed_hash: pack.seed_hash,
    source_assembly_id: sourceAssemblyId,
    shuffle_options: pack.shuffle_options,
    total_questions: pack.versions.A.total_questions,
    max_raw_marks: maxRaw,
    scale_to_marks: scaleTo,
    version_keys_json: versionKeys,
    question_marks_json: questionMarks,
    is_active: true,
    published_by: publishedBy,
    published_at: new Date().toISOString(),
  }
}

export function normalizeOmrVersionCode(raw: string): OmrVersionCode | null {
  const cleaned = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/^VER(?:SION)?[\s\-_:]*/i, '')
    .replace(/^SET[\s\-_:]*/i, '')
  if (cleaned === 'A' || cleaned === 'B' || cleaned === 'C' || cleaned === 'D') {
    return cleaned
  }
  return null
}

export function classifyOmrBubbleValue(raw: string): { kind: 'BLANK' | 'MULTI' | 'CHOICE'; choice: string | null } {
  const s = String(raw ?? '').trim().toUpperCase()
  if (!s || s === '-' || s === 'BLANK' || s === 'NONE' || s === 'NA' || s === 'N/A' || s === '0') {
    return { kind: 'BLANK', choice: null }
  }
  if (
    s === 'MULTI' ||
    s === 'MULTIPLE' ||
    s === 'INVALID' ||
    s === 'ERR' ||
    s === '*' ||
    s === '?' ||
    s.includes(',') ||
    s.includes('/') ||
    s.includes('+') ||
    s.includes('&')
  ) {
    return { kind: 'MULTI', choice: null }
  }
  const lettersOnly = s.replace(/[^A-F]/g, '')
  if (lettersOnly.length === 1) {
    return { kind: 'CHOICE', choice: lettersOnly }
  }
  if (lettersOnly.length > 1) {
    return { kind: 'MULTI', choice: null }
  }
  return { kind: 'MULTI', choice: null }
}

export function parseOmrResponseRecords(
  records: Array<Record<string, unknown>>,
  totalQuestions: number
): OmrResponseRowInput[] {
  const parsed: OmrResponseRowInput[] = []

  records.forEach((raw, idx) => {
    const norm: Record<string, string> = {}
    for (const [k, v] of Object.entries(raw)) {
      norm[k.trim().toLowerCase().replace(/\s+/g, '_')] = String(v ?? '').trim()
    }

    const identifier = (
      norm.usn ||
      norm.registration_no ||
      norm.registration_number ||
      norm.dummy_code ||
      norm.dummy ||
      norm.booklet_number ||
      norm.booklet_no ||
      norm.roll_no ||
      norm.student_id ||
      ''
    )
      .trim()
      .toUpperCase()

    if (!identifier) return

    const studentName = norm.student_name || norm.name || ''
    const versionRaw =
      norm.version ||
      norm.version_code ||
      norm.ver ||
      norm.qp_version ||
      norm.booklet_version ||
      norm.set ||
      'A'

    const responses: Record<number, string> = {}
    const packed = norm.responses || norm.answers || norm.answer_string || ''
    if (packed) {
      const tokens = packed.includes(',')
        ? packed.split(',').map((t) => t.trim())
        : packed.split('')
      for (let q = 1; q <= Math.min(totalQuestions, tokens.length); q++) {
        responses[q] = tokens[q - 1] ?? ''
      }
    }

    for (const [k, v] of Object.entries(norm)) {
      const m = k.match(/^(?:q_?|question_?)?(\d+)$/)
      if (m) {
        const qNum = Number(m[1])
        if (qNum >= 1 && qNum <= totalQuestions) {
          responses[qNum] = v
        }
      }
    }

    parsed.push({
      row_index: idx + 1,
      identifier,
      student_name: studentName,
      version_code: versionRaw,
      responses,
    })
  })

  return parsed
}

export function parseOmrKeyCsvRecords(records: Array<Record<string, unknown>>): {
  versionKeys: OmrVersionKeyMap
  totalQuestions: number
} {
  const versionKeys: OmrVersionKeyMap = { A: {}, B: {}, C: {}, D: {} }
  let maxQ = 0

  records.forEach((raw, idx) => {
    const norm: Record<string, string> = {}
    for (const [k, v] of Object.entries(raw)) {
      norm[k.trim().toLowerCase().replace(/\s+/g, '_')] = String(v ?? '').trim().toUpperCase()
    }
    const qNum = Number(norm.q_no || norm.qno || norm.question || norm.q || idx + 1)
    if (!Number.isFinite(qNum) || qNum < 1) return
    if (qNum > maxQ) maxQ = qNum
    const qKey = String(qNum)
    const vA = norm.version_a || norm.ver_a || norm.a || norm.key_a || ''
    const vB = norm.version_b || norm.ver_b || norm.b || norm.key_b || vA
    const vC = norm.version_c || norm.ver_c || norm.c || norm.key_c || vA
    const vD = norm.version_d || norm.ver_d || norm.d || norm.key_d || vA
    if (vA) versionKeys.A[qKey] = vA
    if (vB) versionKeys.B[qKey] = vB
    if (vC) versionKeys.C[qKey] = vC
    if (vD) versionKeys.D[qKey] = vD
  })

  return { versionKeys, totalQuestions: maxQ }
}

export function scoreOmrResponseBatch(params: {
  responses: OmrResponseRowInput[]
  versionKeys: OmrVersionKeyMap
  questionMarks?: OmrQuestionMarksMap | null
  totalQuestions: number
  maxRawMarks: number
  scaleToMarks: number
  negativeMarkPerWrong?: number
  roundingMode?: 'CEIL' | 'ROUND' | 'EXACT'
}): OmrBatchEvaluationResult {
  const {
    responses,
    versionKeys,
    questionMarks = null,
    totalQuestions,
    maxRawMarks,
    scaleToMarks,
    negativeMarkPerWrong = 0,
    roundingMode = 'CEIL',
  } = params

  const itemBuckets: Record<
    number,
    { attempted: number; correct: number; wrong: number; blank: number; multi_fill: number }
  > = {}
  for (let q = 1; q <= totalQuestions; q++) {
    itemBuckets[q] = { attempted: 0, correct: 0, wrong: 0, blank: 0, multi_fill: 0 }
  }

  const versionCounts: Record<OmrVersionCode, number> = { A: 0, B: 0, C: 0, D: 0 }
  const scoredRows: ScoredOmrStudentRow[] = []

  for (const row of responses) {
    const ver = normalizeOmrVersionCode(row.version_code)
    const flags: OmrFlagCode[] = []
    const irregularQuestions: number[] = []

    if (!ver) {
      flags.push('INVALID_VERSION')
      scoredRows.push({
        row_index: row.row_index,
        identifier: row.identifier,
        student_name: row.student_name ?? '',
        version_code: null,
        raw_version: row.version_code,
        correct_count: 0,
        wrong_count: 0,
        blank_count: totalQuestions,
        multi_fill_count: 0,
        raw_marks: 0,
        max_raw_marks: maxRawMarks,
        scaled_marks: 0,
        scale_to_marks: scaleToMarks,
        percentage: 0,
        flags,
        irregular_questions: [],
      })
      continue
    }

    versionCounts[ver] += 1
    const keyForVer = versionKeys[ver] ?? {}
    const marksForVer = questionMarks?.[ver] ?? {}

    let correctCount = 0
    let wrongCount = 0
    let blankCount = 0
    let multiFillCount = 0
    let rawScore = 0

    for (let q = 1; q <= totalQuestions; q++) {
      const qKey = String(q)
      const qMark = Number(marksForVer[qKey] ?? maxRawMarks / Math.max(1, totalQuestions))
      const expected = (keyForVer[qKey] ?? '').trim().toUpperCase()
      const bubble = classifyOmrBubbleValue(row.responses[q] ?? '')

      if (bubble.kind === 'BLANK') {
        blankCount += 1
        itemBuckets[q].blank += 1
      } else if (bubble.kind === 'MULTI') {
        multiFillCount += 1
        itemBuckets[q].multi_fill += 1
        irregularQuestions.push(q)
      } else {
        itemBuckets[q].attempted += 1
        if (expected && bubble.choice === expected) {
          correctCount += 1
          rawScore += qMark
          itemBuckets[q].correct += 1
        } else {
          wrongCount += 1
          if (negativeMarkPerWrong > 0) rawScore -= negativeMarkPerWrong
          itemBuckets[q].wrong += 1
        }
      }
    }

    rawScore = Math.max(0, Math.min(maxRawMarks, Math.round(rawScore * 100) / 100))
    const scaledRaw = (rawScore / Math.max(1, maxRawMarks)) * scaleToMarks
    const scaledMarks =
      roundingMode === 'CEIL'
        ? Math.min(scaleToMarks, Math.ceil(scaledRaw))
        : roundingMode === 'ROUND'
          ? Math.min(scaleToMarks, Math.round(scaledRaw))
          : Math.min(scaleToMarks, Math.round(scaledRaw * 100) / 100)

    if (multiFillCount > 0) flags.push('MULTI_FILL')
    if (blankCount === totalQuestions) flags.push('NO_RESPONSES')
    else if (blankCount >= Math.ceil(totalQuestions * 0.4)) flags.push('HIGH_BLANK')

    scoredRows.push({
      row_index: row.row_index,
      identifier: row.identifier,
      student_name: row.student_name ?? '',
      version_code: ver,
      raw_version: row.version_code,
      correct_count: correctCount,
      wrong_count: wrongCount,
      blank_count: blankCount,
      multi_fill_count: multiFillCount,
      raw_marks: rawScore,
      max_raw_marks: maxRawMarks,
      scaled_marks: scaledMarks,
      scale_to_marks: scaleToMarks,
      percentage: Math.round((rawScore / Math.max(1, maxRawMarks)) * 1000) / 10,
      flags,
      irregular_questions: irregularQuestions,
    })
  }

  const validRows = scoredRows.filter((r) => r.version_code !== null)
  const itemStats: OmrItemStat[] = []
  for (let q = 1; q <= totalQuestions; q++) {
    const b = itemBuckets[q]
    const denom = Math.max(1, validRows.length)
    itemStats.push({
      q_no: q,
      attempted: b.attempted,
      correct: b.correct,
      wrong: b.wrong,
      blank: b.blank,
      multi_fill: b.multi_fill,
      facility_pct: Math.round((b.correct / denom) * 1000) / 10,
    })
  }

  const avgRaw =
    validRows.length > 0
      ? Math.round((validRows.reduce((s, r) => s + r.raw_marks, 0) / validRows.length) * 100) / 100
      : 0
  const avgScaled =
    validRows.length > 0
      ? Math.round((validRows.reduce((s, r) => s + r.scaled_marks, 0) / validRows.length) * 100) / 100
      : 0

  return {
    rows: scoredRows,
    item_stats: itemStats,
    summary: {
      total_scripts: scoredRows.length,
      flagged_scripts: scoredRows.filter((r) => r.flags.length > 0).length,
      valid_scripts: validRows.length,
      avg_raw_marks: avgRaw,
      avg_scaled_marks: avgScaled,
      max_raw_scored: validRows.length > 0 ? Math.max(...validRows.map((r) => r.raw_marks)) : 0,
      min_raw_scored: validRows.length > 0 ? Math.min(...validRows.map((r) => r.raw_marks)) : 0,
      version_counts: versionCounts,
    },
  }
}

export function buildOmrResponseTemplateCsv(totalQuestions: number, idHeader: 'USN' | 'Dummy_Code' = 'USN'): string {
  const qCols = Array.from({ length: totalQuestions }, (_, i) => `Q${i + 1}`)
  const header = [idHeader, 'Version', ...qCols].join(',')
  const sampleA = [
    idHeader === 'USN' ? '1XX25CS001' : 'DUM-001',
    'A',
    ...Array.from({ length: totalQuestions }, (_, i) => ['A', 'B', 'C', 'D'][i % 4]),
  ].join(',')
  const sampleB = [
    idHeader === 'USN' ? '1XX25CS002' : 'DUM-002',
    'B',
    ...Array.from({ length: totalQuestions }, (_, i) => (i === 2 ? 'MULTI' : i === 5 ? '' : ['B', 'C', 'D', 'A'][i % 4])),
  ].join(',')
  return [header, sampleA, sampleB].join('\r\n')
}
