import katex from 'katex'

export type QuestionType = 'DESCRIPTIVE' | 'MCQ' | 'OMR' | 'CASE_STUDY' | 'NUMERICAL'
export type BloomLevel = 'L1' | 'L2' | 'L3' | 'L4' | 'L5' | 'L6'
export type DifficultyLevel = 'EASY' | 'MEDIUM' | 'HARD'
export type QuestionStatus = 'DRAFT' | 'SUBMITTED' | 'BOE_APPROVED' | 'REJECTED' | 'RETIRED'
export type PaperFormat = 'STANDARD' | 'MBA' | 'OMR'
export type SetLabel = 'SET_A' | 'SET_B' | 'SET_C' | 'SET_D'

export interface QuestionBankItem {
  id: string
  institution_id: string
  course_id: string
  course_code: string
  academic_unit_id: string | null
  scheme_year: number
  module_number: number
  question_type: QuestionType
  co_code: string
  bloom_level: BloomLevel
  difficulty: DifficultyLevel
  max_marks: number
  question_text: string
  options_json: string[]
  correct_option: string | null
  answer_scheme_text: string | null
  source_type: 'FACULTY_SUBMISSION' | 'LEGACY_IMPORT' | 'BOE_AUTHORED'
  source_reference: string | null
  status: QuestionStatus
  boe_approved_at: string | null
  boe_remarks: string | null
  usage_count: number
  last_used_cycle_id: string | null
  last_used_at: string | null
  created_at: string
}

export interface BlueprintSlot {
  slot_no: number
  section_label: string
  module_number: number
  marks_target: number
  has_or_pair: boolean
  question_type: QuestionType | 'ANY'
  bloom_levels: BloomLevel[]
  co_codes: string[]
  mcq_count?: number
}

export interface ExamBlueprintRecord {
  id: string
  institution_id: string
  course_id: string | null
  course_code: string
  scheme_year: number
  program_level: string
  blueprint_name: string
  paper_format: PaperFormat
  total_marks: number
  duration_minutes: number
  anti_repeat_cycles: number
  instructions_text: string
  slots_json: BlueprintSlot[]
  is_active: boolean
}

export interface AssembledQuestionPart {
  part_label: string
  question: QuestionBankItem
}

export interface AssembledSlotBlock {
  slot_no: number
  section_label: string
  module_number: number
  marks_target: number
  has_or_pair: boolean
  main_q_no: number
  or_q_no: number | null
  main_parts: AssembledQuestionPart[]
  or_parts: AssembledQuestionPart[]
  main_marks: number
  or_marks: number
  shortfall_notes: string[]
}

export interface CoverageAudit {
  target_marks: number
  assembled_main_marks: number
  total_questions_picked: number
  reused_questions_count: number
  shortfall_count: number
  shortfalls: string[]
  by_module: Record<string, number>
  by_co: Record<string, number>
  by_bloom: Record<string, number>
  readiness_pct: number
}

export interface JitAssemblyPayload {
  set_label: SetLabel
  seed_hash: string
  course_code: string
  course_title: string
  scheme_year: number
  paper_format: PaperFormat
  total_marks: number
  duration_minutes: number
  instructions_text: string
  blocks: AssembledSlotBlock[]
  selected_question_ids: string[]
  audit: CoverageAudit
}

export interface BlueprintPreset {
  key: string
  label: string
  paper_format: PaperFormat
  total_marks: number
  duration_minutes: number
  instructions_text: string
  slots: BlueprintSlot[]
}

export const BLUEPRINT_PRESETS: BlueprintPreset[] = [
  {
    key: 'STANDARD_100M_5MOD_OR',
    label: 'Standard 100M (5 Modules × 20M · Internal OR Pairs · 3 Hrs)',
    paper_format: 'STANDARD',
    total_marks: 100,
    duration_minutes: 180,
    instructions_text:
      'Answer any FIVE full questions, choosing ONE full question from each module. All modules carry equal marks (20M each).',
    slots: [1, 2, 3, 4, 5].map((m) => ({
      slot_no: m,
      section_label: `Module ${m}`,
      module_number: m,
      marks_target: 20,
      has_or_pair: true,
      question_type: 'ANY',
      bloom_levels: ['L1', 'L2', 'L3', 'L4'],
      co_codes: [`CO${m}`],
    })),
  },
  {
    key: 'STANDARD_50M_5MOD_OR',
    label: 'Standard 50M (5 Modules × 10M · Internal OR Pairs · 90 Mins)',
    paper_format: 'STANDARD',
    total_marks: 50,
    duration_minutes: 90,
    instructions_text:
      'Answer any FIVE full questions, choosing ONE full question from each module (10M each).',
    slots: [1, 2, 3, 4, 5].map((m) => ({
      slot_no: m,
      section_label: `Module ${m}`,
      module_number: m,
      marks_target: 10,
      has_or_pair: true,
      question_type: 'ANY',
      bloom_levels: ['L1', 'L2', 'L3', 'L4'],
      co_codes: [`CO${m}`],
    })),
  },
  {
    key: 'MBA_100M_CASE',
    label: 'PG Management / Case Study 100M (4 Modules × 20M OR + 20M Compulsory Case · 3 Hrs)',
    paper_format: 'MBA',
    total_marks: 100,
    duration_minutes: 180,
    instructions_text:
      'Answer ONE full question from each of Modules 1–4 (20M each) and the COMPULSORY Case Study in Section B (20M).',
    slots: [
      ...[1, 2, 3, 4].map((m) => ({
        slot_no: m,
        section_label: `Module ${m}`,
        module_number: m,
        marks_target: 20,
        has_or_pair: true,
        question_type: 'ANY' as const,
        bloom_levels: ['L2', 'L3', 'L4', 'L5'] as BloomLevel[],
        co_codes: [`CO${m}`],
      })),
      {
        slot_no: 5,
        section_label: 'Compulsory Case Study',
        module_number: 5,
        marks_target: 20,
        has_or_pair: false,
        question_type: 'CASE_STUDY',
        bloom_levels: ['L4', 'L5', 'L6'],
        co_codes: ['CO5'],
      },
    ],
  },
  {
    key: 'OMR_50M_50Q',
    label: 'OMR / Objective 50M (5 Modules × 10 MCQs × 1M · 60 Mins)',
    paper_format: 'OMR',
    total_marks: 50,
    duration_minutes: 60,
    instructions_text:
      'Answer ALL 50 multiple-choice questions on the OMR sheet. Each question carries 1 mark. No negative marking.',
    slots: [1, 2, 3, 4, 5].map((m) => ({
      slot_no: m,
      section_label: `Module ${m} (10 MCQs)`,
      module_number: m,
      marks_target: 10,
      has_or_pair: false,
      question_type: 'OMR',
      bloom_levels: ['L1', 'L2', 'L3'],
      co_codes: [`CO${m}`],
      mcq_count: 10,
    })),
  },
]

function hashStringToUint32(seed: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function createPrng(seed: string): () => number {
  let a = hashStringToUint32(seed) || 1
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function generateSeedHash(prefix = 'JIT'): string {
  const bytes = new Uint8Array(6)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()
  return `${prefix}-${hex}`
}

function scoreAndShufflePool(
  pool: QuestionBankItem[],
  slot: BlueprintSlot,
  excludeCycleId: string | null,
  rand: () => number
): QuestionBankItem[] {
  const bloomSet = new Set(slot.bloom_levels.map((b) => b.toUpperCase()))
  const coSet = new Set(slot.co_codes.map((c) => c.toUpperCase()))

  const scored = pool.map((q) => {
    let penalty = 0
    if (excludeCycleId && q.last_used_cycle_id === excludeCycleId) penalty += 500
    penalty += (q.usage_count || 0) * 50
    if (bloomSet.size > 0 && !bloomSet.has(q.bloom_level.toUpperCase())) penalty += 15
    if (coSet.size > 0 && !coSet.has(q.co_code.toUpperCase())) penalty += 10
    const jitter = rand() * 8
    return { q, score: penalty + jitter }
  })

  scored.sort((a, b) => a.score - b.score)
  return scored.map((s) => s.q)
}

function pickPartsForTarget(
  rankedPool: QuestionBankItem[],
  marksTarget: number,
  maxParts = 4
): QuestionBankItem[] {
  if (rankedPool.length === 0 || marksTarget <= 0) return []

  const topExact = rankedPool.slice(0, 12).find((q) => Math.abs(Number(q.max_marks) - marksTarget) < 0.01)
  if (topExact) return [topExact]

  const window = rankedPool.slice(0, 28)
  let bestExact: QuestionBankItem[] | null = null

  const dfs = (idx: number, remaining: number, acc: QuestionBankItem[]) => {
    if (bestExact) return
    if (Math.abs(remaining) < 0.01) {
      bestExact = [...acc]
      return
    }
    if (acc.length >= maxParts || idx >= window.length || remaining < 0) return
    for (let i = idx; i < window.length; i++) {
      const m = Number(window[i].max_marks)
      if (m <= remaining + 0.01) {
        acc.push(window[i])
        dfs(i + 1, remaining - m, acc)
        acc.pop()
        if (bestExact) return
      }
    }
  }

  dfs(0, marksTarget, [])
  if (bestExact) return bestExact

  const greedy: QuestionBankItem[] = []
  let rem = marksTarget
  for (const q of rankedPool) {
    const m = Number(q.max_marks)
    if (m <= rem + 0.01 && greedy.length < maxParts) {
      greedy.push(q)
      rem -= m
    }
    if (rem < 0.01) break
  }
  return greedy
}

function matchesSlotType(q: QuestionBankItem, slotType: BlueprintSlot['question_type'], paperFormat: PaperFormat): boolean {
  if (slotType === 'ANY') {
    if (paperFormat === 'OMR') return q.question_type === 'OMR' || q.question_type === 'MCQ'
    return q.question_type !== 'OMR'
  }
  if (slotType === 'OMR' || slotType === 'MCQ') {
    return q.question_type === 'OMR' || q.question_type === 'MCQ'
  }
  return q.question_type === slotType
}

export function assemblePaperFromBank(params: {
  bank: QuestionBankItem[]
  blueprint: Pick<
    ExamBlueprintRecord,
    'course_code' | 'scheme_year' | 'paper_format' | 'total_marks' | 'duration_minutes' | 'instructions_text' | 'slots_json'
  >
  courseTitle: string
  setLabel: SetLabel
  seedHash?: string
  excludeQuestionIds?: string[]
  excludeCycleId?: string | null
}): JitAssemblyPayload {
  const {
    bank,
    blueprint,
    courseTitle,
    setLabel,
    excludeQuestionIds = [],
    excludeCycleId = null,
  } = params
  const seedHash = params.seedHash || generateSeedHash(setLabel)
  const rand = createPrng(`${seedHash}:${setLabel}:${blueprint.course_code}:${blueprint.scheme_year}`)

  const approvedPool = bank.filter(
    (q) => q.status === 'BOE_APPROVED' && Number(q.scheme_year) === Number(blueprint.scheme_year)
  )

  const usedIds = new Set<string>(excludeQuestionIds)
  const blocks: AssembledSlotBlock[] = []
  const allPicked: QuestionBankItem[] = []
  const shortfalls: string[] = []
  let qCounter = 1

  const partLabels = ['a', 'b', 'c', 'd', 'e', 'f']

  for (const slot of blueprint.slots_json) {
    const slotShortfalls: string[] = []

    const getCandidates = () =>
      approvedPool.filter(
        (q) =>
          !usedIds.has(q.id) &&
          Number(q.module_number) === Number(slot.module_number) &&
          matchesSlotType(q, slot.question_type, blueprint.paper_format)
      )

    const mainRanked = scoreAndShufflePool(getCandidates(), slot, excludeCycleId, rand)
    let mainPicked: QuestionBankItem[] = []

    if (blueprint.paper_format === 'OMR' || slot.question_type === 'OMR' || slot.question_type === 'MCQ') {
      const targetCount = slot.mcq_count ?? Math.max(1, Math.round(slot.marks_target))
      mainPicked = mainRanked.slice(0, targetCount)
      if (mainPicked.length < targetCount) {
        slotShortfalls.push(
          `Module ${slot.module_number}: needed ${targetCount} MCQ/OMR items, only ${mainPicked.length} BOE-approved available.`
        )
      }
    } else {
      mainPicked = pickPartsForTarget(mainRanked, Number(slot.marks_target))
      const mainSum = mainPicked.reduce((s, q) => s + Number(q.max_marks), 0)
      if (Math.abs(mainSum - Number(slot.marks_target)) >= 0.01) {
        slotShortfalls.push(
          `Module ${slot.module_number} (Main Q${qCounter}): assembled ${mainSum}M / ${slot.marks_target}M target.`
        )
      }
    }

    for (const q of mainPicked) {
      usedIds.add(q.id)
      allPicked.push(q)
    }

    const mainQNo = qCounter
    qCounter += blueprint.paper_format === 'OMR' ? Math.max(1, mainPicked.length) : 1

    let orPicked: QuestionBankItem[] = []
    let orQNo: number | null = null

    if (slot.has_or_pair && blueprint.paper_format !== 'OMR') {
      orQNo = qCounter
      qCounter += 1
      const orRanked = scoreAndShufflePool(getCandidates(), slot, excludeCycleId, rand)
      orPicked = pickPartsForTarget(orRanked, Number(slot.marks_target))
      const orSum = orPicked.reduce((s, q) => s + Number(q.max_marks), 0)
      if (Math.abs(orSum - Number(slot.marks_target)) >= 0.01) {
        slotShortfalls.push(
          `Module ${slot.module_number} (OR Q${orQNo}): assembled ${orSum}M / ${slot.marks_target}M target.`
        )
      }
      for (const q of orPicked) {
        usedIds.add(q.id)
        allPicked.push(q)
      }
    }

    shortfalls.push(...slotShortfalls)

    blocks.push({
      slot_no: slot.slot_no,
      section_label: slot.section_label,
      module_number: slot.module_number,
      marks_target: Number(slot.marks_target),
      has_or_pair: slot.has_or_pair && blueprint.paper_format !== 'OMR',
      main_q_no: mainQNo,
      or_q_no: orQNo,
      main_parts: mainPicked.map((q, idx) => ({
        part_label: mainPicked.length === 1 || blueprint.paper_format === 'OMR' ? '' : (partLabels[idx] ?? String(idx + 1)),
        question: q,
      })),
      or_parts: orPicked.map((q, idx) => ({
        part_label: orPicked.length === 1 ? '' : (partLabels[idx] ?? String(idx + 1)),
        question: q,
      })),
      main_marks: mainPicked.reduce((s, q) => s + Number(q.max_marks), 0),
      or_marks: orPicked.reduce((s, q) => s + Number(q.max_marks), 0),
      shortfall_notes: slotShortfalls,
    })
  }

  const byModule: Record<string, number> = {}
  const byCo: Record<string, number> = {}
  const byBloom: Record<string, number> = {}
  let reusedCount = 0

  for (const q of allPicked) {
    const mKey = `M${q.module_number}`
    byModule[mKey] = (byModule[mKey] ?? 0) + Number(q.max_marks)
    byCo[q.co_code] = (byCo[q.co_code] ?? 0) + Number(q.max_marks)
    byBloom[q.bloom_level] = (byBloom[q.bloom_level] ?? 0) + Number(q.max_marks)
    if ((q.usage_count || 0) > 0) reusedCount += 1
  }

  const assembledMainMarks = blocks.reduce((s, b) => s + b.main_marks, 0)
  const targetMarks = Number(blueprint.total_marks) || 100
  const readinessPct = Math.min(100, Math.round((assembledMainMarks / Math.max(1, targetMarks)) * 100))

  return {
    set_label: setLabel,
    seed_hash: seedHash,
    course_code: blueprint.course_code,
    course_title: courseTitle,
    scheme_year: blueprint.scheme_year,
    paper_format: blueprint.paper_format,
    total_marks: targetMarks,
    duration_minutes: blueprint.duration_minutes,
    instructions_text: blueprint.instructions_text,
    blocks,
    selected_question_ids: allPicked.map((q) => q.id),
    audit: {
      target_marks: targetMarks,
      assembled_main_marks: assembledMainMarks,
      total_questions_picked: allPicked.length,
      reused_questions_count: reusedCount,
      shortfall_count: shortfalls.length,
      shortfalls,
      by_module: byModule,
      by_co: byCo,
      by_bloom: byBloom,
      readiness_pct: readinessPct,
    },
  }
}

export interface ParsedImportQuestion {
  module_number: number
  question_type: QuestionType
  co_code: string
  bloom_level: BloomLevel
  difficulty: DifficultyLevel
  max_marks: number
  question_text: string
  options_json: string[]
  correct_option: string | null
  answer_scheme_text: string | null
  source_reference: string | null
}

const VALID_QTYPES = new Set<QuestionType>(['DESCRIPTIVE', 'MCQ', 'OMR', 'CASE_STUDY', 'NUMERICAL'])
const VALID_BLOOM = new Set<BloomLevel>(['L1', 'L2', 'L3', 'L4', 'L5', 'L6'])
const VALID_DIFF = new Set<DifficultyLevel>(['EASY', 'MEDIUM', 'HARD'])

export function normalizeImportRow(raw: Record<string, unknown>): ParsedImportQuestion | null {
  const norm: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) {
    norm[k.trim().toLowerCase().replace(/\s+/g, '_')] = String(v ?? '').trim()
  }
  const qText = norm.question_text || norm.question || norm.text || norm.stem || ''
  if (!qText) return null

  const modNum = Math.max(1, Math.min(12, Number(norm.module_number || norm.module || norm.mod || 1) || 1))
  const rawType = (norm.question_type || norm.type || 'DESCRIPTIVE').toUpperCase() as QuestionType
  const qType: QuestionType = VALID_QTYPES.has(rawType) ? rawType : 'DESCRIPTIVE'

  const coRaw = (norm.co_code || norm.co || `CO${Math.min(6, modNum)}`).toUpperCase()
  const coCode = coRaw.startsWith('CO') ? coRaw : `CO${coRaw.replace(/[^0-9]/g, '') || '1'}`

  const bloomRaw = (norm.bloom_level || norm.bloom || norm.rbt || 'L2').toUpperCase()
  const bloomNorm = bloomRaw.startsWith('L') ? bloomRaw : `L${bloomRaw.replace(/[^1-6]/g, '') || '2'}`
  const bloomLevel: BloomLevel = VALID_BLOOM.has(bloomNorm as BloomLevel) ? (bloomNorm as BloomLevel) : 'L2'

  const diffRaw = (norm.difficulty || 'MEDIUM').toUpperCase() as DifficultyLevel
  const difficulty: DifficultyLevel = VALID_DIFF.has(diffRaw) ? diffRaw : 'MEDIUM'

  const marks = Math.max(1, Math.min(100, Number(norm.max_marks || norm.marks || (qType === 'OMR' || qType === 'MCQ' ? 1 : 10)) || 10))

  const opts: string[] = []
  if (Array.isArray(raw.options_json)) {
    for (const o of raw.options_json) if (String(o ?? '').trim()) opts.push(String(o).trim())
  } else {
    for (const key of ['option_a', 'option_b', 'option_c', 'option_d', 'opt_a', 'opt_b', 'opt_c', 'opt_d']) {
      if (norm[key]) opts.push(norm[key])
    }
  }

  return {
    module_number: modNum,
    question_type: qType,
    co_code: coCode,
    bloom_level: bloomLevel,
    difficulty,
    max_marks: marks,
    question_text: qText,
    options_json: opts.slice(0, 6),
    correct_option: (norm.correct_option || norm.answer_key || norm.correct || '').toUpperCase() || null,
    answer_scheme_text: norm.answer_scheme_text || norm.scheme_of_valuation || norm.solution || null,
    source_reference: norm.source_reference || norm.legacy_ref || norm.year || null,
  }
}

export function renderLatexRichHtml(input: string): string {
  const safeEsc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')

  const pattern = /(\$\$[\s\S]+?\$\$|\$(?!\s)[^$\n]+?(?<!\s)\$)/g
  let out = ''
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = pattern.exec(input)) !== null) {
    if (match.index > lastIndex) {
      out += safeEsc(input.slice(lastIndex, match.index)).replace(/\n/g, '<br/>')
    }
    const token = match[0]
    const isDisplay = token.startsWith('$$')
    const expr = isDisplay ? token.slice(2, -2).trim() : token.slice(1, -1).trim()
    try {
      out += katex.renderToString(expr, { displayMode: isDisplay, throwOnError: false })
    } catch {
      out += `<code>${safeEsc(token)}</code>`
    }
    lastIndex = pattern.lastIndex
  }
  if (lastIndex < input.length) {
    out += safeEsc(input.slice(lastIndex)).replace(/\n/g, '<br/>')
  }
  return out
}

export function buildJitPrintableBodyHtml(params: {
  payload: JitAssemblyPayload
  academicYear: string
  term: string
  cycleCode?: string | null
  includeAnswerKey: boolean
}): string {
  const { payload, academicYear, term, cycleCode, includeAnswerKey } = params
  const durHrs =
    payload.duration_minutes % 60 === 0
      ? `${payload.duration_minutes / 60} Hrs`
      : `${payload.duration_minutes} Mins`

  const metaBar = `
    <table style="width:100%; border-collapse:collapse; margin-bottom:10px; font-size:12px;">
      <tr>
        <td style="border:1px solid #334155; padding:6px;"><strong>Course Code:</strong> ${payload.course_code}</td>
        <td style="border:1px solid #334155; padding:6px;"><strong>Scheme:</strong> ${payload.scheme_year} Scheme</td>
        <td style="border:1px solid #334155; padding:6px;"><strong>Set / Seed:</strong> ${payload.set_label} (${payload.seed_hash})</td>
      </tr>
      <tr>
        <td colspan="2" style="border:1px solid #334155; padding:6px;"><strong>Course Title:</strong> ${payload.course_title}</td>
        <td style="border:1px solid #334155; padding:6px;"><strong>AY / Term:</strong> ${academicYear} · ${term}${cycleCode ? ` · ${cycleCode}` : ''}</td>
      </tr>
      <tr>
        <td style="border:1px solid #334155; padding:6px;"><strong>Duration:</strong> ${durHrs}</td>
        <td style="border:1px solid #334155; padding:6px;"><strong>Max Marks:</strong> ${payload.total_marks}</td>
        <td style="border:1px solid #334155; padding:6px;"><strong>Format:</strong> ${payload.paper_format}${includeAnswerKey ? ' · SCHEME OF VALUATION' : ''}</td>
      </tr>
    </table>
    <p style="font-size:11.5px; margin:6px 0 12px; font-style:italic; color:#1e293b;"><strong>Note:</strong> ${payload.instructions_text}</p>
  `

  if (payload.paper_format === 'OMR') {
    let qNum = 1
    const itemsHtml = payload.blocks
      .map((blk) => {
        const qs = blk.main_parts
          .map((p) => {
            const n = qNum++
            const opts = (p.question.options_json ?? [])
              .map((opt, idx) => {
                const ltr = String.fromCharCode(65 + idx)
                const isKey = includeAnswerKey && p.question.correct_option === ltr
                return `<div style="margin-left:14px; ${isKey ? 'font-weight:700; color:#047857;' : ''}">(${ltr}) ${renderLatexRichHtml(opt)}${isKey ? ' ✓' : ''}</div>`
              })
              .join('')
            return `
              <div style="margin-bottom:8px; page-break-inside:avoid;">
                <div><strong>${n}.</strong> ${renderLatexRichHtml(p.question.question_text)} <span style="float:right; font-size:10.5px; color:#475569;">[${p.question.max_marks}M · ${p.question.co_code} · ${p.question.bloom_level}]</span></div>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:3px; margin-top:3px;">${opts}</div>
              </div>
            `
          })
          .join('')
        return `<h4 style="margin:10px 0 6px; padding:3px 6px; background:#f1f5f9; border-left:3px solid #334155; font-size:12px;">${blk.section_label}</h4>${qs}`
      })
      .join('')
    return `${metaBar}${itemsHtml}`
  }

  const renderPartsRows = (qNo: number, parts: AssembledQuestionPart[]) =>
    parts
      .map((p, idx) => {
        const schemeHtml =
          includeAnswerKey && p.question.answer_scheme_text
            ? `<div style="margin-top:4px; padding:4px 6px; background:#ecfdf5; border-left:2px solid #059669; font-size:11px; color:#065f46;"><strong>Valuation Key:</strong> ${renderLatexRichHtml(p.question.answer_scheme_text)}</div>`
            : ''
        return `
          <tr>
            <td style="border:1px solid #cbd5e1; padding:6px; width:46px; text-align:center; vertical-align:top; font-weight:700;">
              ${idx === 0 ? `Q.${qNo}` : ''}${p.part_label ? ` (${p.part_label})` : ''}
            </td>
            <td style="border:1px solid #cbd5e1; padding:6px; vertical-align:top; line-height:1.45;">
              ${renderLatexRichHtml(p.question.question_text)}
              ${schemeHtml}
            </td>
            <td style="border:1px solid #cbd5e1; padding:6px; width:46px; text-align:center; vertical-align:top; font-weight:700;">${p.question.max_marks}</td>
            <td style="border:1px solid #cbd5e1; padding:6px; width:44px; text-align:center; vertical-align:top; font-size:11px;">${p.question.co_code}</td>
            <td style="border:1px solid #cbd5e1; padding:6px; width:38px; text-align:center; vertical-align:top; font-size:11px;">${p.question.bloom_level}</td>
          </tr>
        `
      })
      .join('')

  const bodyRows = payload.blocks
    .map((blk) => {
      const hdr = `
        <tr style="background:#f1f5f9;">
          <td colspan="5" style="border:1px solid #94a3b8; padding:5px 8px; font-weight:700; text-align:center; text-transform:uppercase; font-size:11.5px;">
            ${blk.section_label} (${blk.marks_target} Marks)
          </td>
        </tr>
      `
      const mainHtml = renderPartsRows(blk.main_q_no, blk.main_parts)
      const orHtml =
        blk.has_or_pair && blk.or_q_no !== null
          ? `
            <tr>
              <td colspan="5" style="border:1px solid #cbd5e1; padding:3px; text-align:center; font-weight:700; letter-spacing:2px; background:#fafafa; font-size:11px;">OR</td>
            </tr>
            ${renderPartsRows(blk.or_q_no, blk.or_parts)}
          `
          : ''
      return hdr + mainHtml + orHtml
    })
    .join('')

  return `
    ${metaBar}
    <table style="width:100%; border-collapse:collapse; font-size:12px;">
      <thead>
        <tr style="background:#e2e8f0;">
          <th style="border:1px solid #94a3b8; padding:6px; width:46px;">Q.No</th>
          <th style="border:1px solid #94a3b8; padding:6px; text-align:left;">Question</th>
          <th style="border:1px solid #94a3b8; padding:6px; width:46px;">Marks</th>
          <th style="border:1px solid #94a3b8; padding:6px; width:44px;">CO</th>
          <th style="border:1px solid #94a3b8; padding:6px; width:38px;">RBT</th>
        </tr>
      </thead>
      <tbody>${bodyRows}</tbody>
    </table>
  `
}

export const BOE_REJECTION_PRESETS: readonly string[] = [
  'Marks weightage does not match question depth',
  'Bloom level (RBT) or CO mapping mismatch',
  'LaTeX / equation formatting error or typo',
  'Out of syllabus or assigned to wrong module',
  'Missing or incomplete Scheme of Valuation / answer key',
  'Duplicate or too similar to an existing bank question',
] as const

export function buildBoeStatusUpdatePatch(params: {
  status: QuestionStatus
  userId: string | null
  remarks?: string | null
}): Record<string, unknown> {
  const { status, userId, remarks } = params
  const trimmed = (remarks ?? '').trim()
  const patch: Record<string, unknown> = {
    status,
    updated_by: userId,
  }
  if (status === 'BOE_APPROVED') {
    patch.boe_approved_by = userId
    patch.boe_approved_at = new Date().toISOString()
    patch.boe_remarks = null
  } else if (status === 'REJECTED') {
    patch.boe_approved_by = null
    patch.boe_approved_at = null
    patch.boe_remarks = trimmed || 'Returned by BOE for revision.'
  }
  return patch
}
