import type { RubricCalcLogic, RubricComponentType } from '@/types/governance'

export type CieEntryMode = 'RUBRIC' | 'MANUAL'
export type CieStageFocus = 'IA1' | 'IA2' | 'IA3' | 'FINAL'
export type EvalMode = 'THEORY' | 'INTEGRATED' | 'NON_CREDIT' | 'PROJECT'
export type StandardRubricPresetKey = 'THEORY_25_25' | 'IPCC_15_10_15_10' | 'PURE_LAB_30_20' | 'NON_CREDIT_100'

export interface BosRubricRow {
  id: string
  component_name: string
  component_type: RubricComponentType
  max_marks: number
  scaled_to: number
  calculation_logic: RubricCalcLogic
  sort_order: number
}

export const STANDARD_RUBRIC_PRESETS: Record<
  StandardRubricPresetKey,
  { label: string; rubrics: BosRubricRow[] }
> = {
  THEORY_25_25: {
    label: 'Theory (25+25)',
    rubrics: [
      {
        id: 'preset_theory_ia',
        component_name: 'IA Test 1 & 2',
        component_type: 'THEORY_TEST',
        max_marks: 50,
        scaled_to: 25,
        calculation_logic: 'AVERAGE_BEST_2',
        sort_order: 1,
      },
      {
        id: 'preset_theory_cca',
        component_name: 'CCA / Assignment',
        component_type: 'CCA_ACTIVITY',
        max_marks: 25,
        scaled_to: 25,
        calculation_logic: 'SUM',
        sort_order: 2,
      },
    ],
  },
  IPCC_15_10_15_10: {
    label: 'IPCC (15+10+15+10)',
    rubrics: [
      {
        id: 'preset_ipcc_ia',
        component_name: 'IA Test 1 & 2',
        component_type: 'THEORY_TEST',
        max_marks: 50,
        scaled_to: 15,
        calculation_logic: 'AVERAGE_BEST_2',
        sort_order: 1,
      },
      {
        id: 'preset_ipcc_cca',
        component_name: 'CCA / Assignment',
        component_type: 'CCA_ACTIVITY',
        max_marks: 10,
        scaled_to: 10,
        calculation_logic: 'SUM',
        sort_order: 2,
      },
      {
        id: 'preset_ipcc_lab_rec',
        component_name: 'Lab Record & Continuous Eval',
        component_type: 'LAB_RECORD',
        max_marks: 15,
        scaled_to: 15,
        calculation_logic: 'SUM',
        sort_order: 3,
      },
      {
        id: 'preset_ipcc_lab_test',
        component_name: 'Lab Internal Test',
        component_type: 'LAB_INTERNAL',
        max_marks: 50,
        scaled_to: 10,
        calculation_logic: 'SCALE_DOWN',
        sort_order: 4,
      },
    ],
  },
  PURE_LAB_30_20: {
    label: 'Pure Lab (30+20)',
    rubrics: [
      {
        id: 'preset_lab_rec',
        component_name: 'Lab Record & Continuous Eval',
        component_type: 'LAB_RECORD',
        max_marks: 30,
        scaled_to: 30,
        calculation_logic: 'SUM',
        sort_order: 1,
      },
      {
        id: 'preset_lab_test',
        component_name: 'Lab Internal Test',
        component_type: 'LAB_INTERNAL',
        max_marks: 50,
        scaled_to: 20,
        calculation_logic: 'SCALE_DOWN',
        sort_order: 2,
      },
    ],
  },
  NON_CREDIT_100: {
    label: 'Non-Credit (100)',
    rubrics: [
      {
        id: 'preset_nc_eval',
        component_name: 'Continuous Evaluation',
        component_type: 'CCA_ACTIVITY',
        max_marks: 100,
        scaled_to: 100,
        calculation_logic: 'SUM',
        sort_order: 1,
      },
    ],
  },
}

export function isMultiSlotRubric(rubric: Pick<BosRubricRow, 'calculation_logic'>): boolean {
  return rubric.calculation_logic === 'AVERAGE_BEST_2' || rubric.calculation_logic === 'AVERAGE_ALL'
}

export function getPrimaryIaRubric(rubrics: BosRubricRow[]): BosRubricRow | null {
  return rubrics.find((r) => isMultiSlotRubric(r)) ?? null
}

export function computeRubricScore(rubric: BosRubricRow, compMap: Record<string, string>): number {
  if (rubric.max_marks <= 0 || rubric.scaled_to <= 0) return 0
  if (isMultiSlotRubric(rubric)) {
    const vals = [1, 2, 3]
      .map((slot) => compMap[`${rubric.id}::${slot}`])
      .filter((v) => v !== undefined && v.trim() !== '')
      .map((v) => Math.min(rubric.max_marks, Math.max(0, parseFloat(v) || 0)))
    if (vals.length === 0) return 0
    if (rubric.calculation_logic === 'AVERAGE_BEST_2') {
      const sorted = [...vals].sort((a, b) => b - a)
      const top = sorted.slice(0, 2)
      const avg = top.reduce((s, n) => s + n, 0) / (top.length >= 2 ? 2 : 1)
      return Math.min(rubric.scaled_to, Number(((avg / rubric.max_marks) * rubric.scaled_to).toFixed(2)))
    }
    const avg = vals.reduce((s, n) => s + n, 0) / vals.length
    return Math.min(rubric.scaled_to, Number(((avg / rubric.max_marks) * rubric.scaled_to).toFixed(2)))
  }

  const raw = parseFloat(compMap[rubric.id] ?? '')
  if (Number.isNaN(raw)) return 0
  const clamped = Math.min(rubric.max_marks, Math.max(0, raw))
  if (rubric.calculation_logic === 'SCALE_DOWN') {
    return Math.min(rubric.scaled_to, Number(((clamped / rubric.max_marks) * rubric.scaled_to).toFixed(2)))
  }
  return Math.min(rubric.scaled_to, Number(clamped.toFixed(2)))
}

export function summarizeRubricMarks(rubrics: BosRubricRow[], compMap: Record<string, string>) {
  let theorySum = 0
  let practicalSum = 0
  let hasAny = false
  for (const r of rubrics) {
    const sc = computeRubricScore(r, compMap)
    if (
      compMap[r.id]?.trim() ||
      compMap[`${r.id}::1`]?.trim() ||
      compMap[`${r.id}::2`]?.trim() ||
      compMap[`${r.id}::3`]?.trim()
    ) {
      hasAny = true
    }
    if (r.component_type === 'LAB_RECORD' || r.component_type === 'LAB_INTERNAL') {
      practicalSum += sc
    } else {
      theorySum += sc
    }
  }
  const total = Math.ceil(theorySum + practicalSum)
  return {
    hasAny,
    theory: Number(theorySum.toFixed(2)),
    practical: Number(practicalSum.toFixed(2)),
    total,
  }
}

export interface StudentIaProgression {
  ia1: number | null
  ia2: number | null
  ia3: number | null
  maxMarks: number
  ia1Pct: number | null
  ia2Pct: number | null
  ia3Pct: number | null
  liftDelta: number | null
  isIa1AtRisk: boolean
  isIa2AtRisk: boolean
  isRescued: boolean
  isIa1Top: boolean
  isIa2Top: boolean
}

export function extractStudentIaProgression(
  rubric: BosRubricRow | null,
  compMap: Record<string, string>
): StudentIaProgression {
  if (!rubric || rubric.max_marks <= 0) {
    return {
      ia1: null,
      ia2: null,
      ia3: null,
      maxMarks: 50,
      ia1Pct: null,
      ia2Pct: null,
      ia3Pct: null,
      liftDelta: null,
      isIa1AtRisk: false,
      isIa2AtRisk: false,
      isRescued: false,
      isIa1Top: false,
      isIa2Top: false,
    }
  }
  const parseSlot = (slot: 1 | 2 | 3): number | null => {
    const raw = compMap[`${rubric.id}::${slot}`]
    if (raw === undefined || raw.trim() === '') return null
    const n = parseFloat(raw)
    if (Number.isNaN(n)) return null
    return Math.min(rubric.max_marks, Math.max(0, Number(n.toFixed(2))))
  }

  const ia1 = parseSlot(1)
  const ia2 = parseSlot(2)
  const ia3 = parseSlot(3)
  const max = rubric.max_marks
  const ia1Pct = ia1 !== null ? Number(((ia1 / max) * 100).toFixed(1)) : null
  const ia2Pct = ia2 !== null ? Number(((ia2 / max) * 100).toFixed(1)) : null
  const ia3Pct = ia3 !== null ? Number(((ia3 / max) * 100).toFixed(1)) : null
  const liftDelta = ia1 !== null && ia2 !== null ? Number((ia2 - ia1).toFixed(1)) : null

  const isIa1AtRisk = ia1Pct !== null && ia1Pct < 40
  const isIa2AtRisk = ia2Pct !== null && ia2Pct < 40
  const isRescued = isIa1AtRisk && ia2Pct !== null && ia2Pct >= 40
  const isIa1Top = ia1Pct !== null && ia1Pct >= 84
  const isIa2Top = ia2Pct !== null && ia2Pct >= 84

  return {
    ia1,
    ia2,
    ia3,
    maxMarks: max,
    ia1Pct,
    ia2Pct,
    ia3Pct,
    liftDelta,
    isIa1AtRisk,
    isIa2AtRisk,
    isRescued,
    isIa1Top,
    isIa2Top,
  }
}

export interface ClassIaCheckpointAnalytics {
  ia1Entered: number
  ia1Avg: number | null
  ia1AtRisk: number
  ia1Top: number
  ia2Entered: number
  ia2Avg: number | null
  ia2AtRisk: number
  ia2Top: number
  pairedCount: number
  meanLiftDelta: number | null
  rescuedCount: number
  persistentRiskCount: number
  rescueRatePct: number | null
}

export function computeClassIaAnalytics(
  rubric: BosRubricRow | null,
  rows: Array<{ is_absent: boolean; components: Record<string, string> }>
): ClassIaCheckpointAnalytics {
  let ia1Sum = 0
  let ia1Entered = 0
  let ia1AtRisk = 0
  let ia1Top = 0
  let ia2Sum = 0
  let ia2Entered = 0
  let ia2AtRisk = 0
  let ia2Top = 0
  let pairedCount = 0
  let liftSum = 0
  let rescuedCount = 0
  let persistentRiskCount = 0

  for (const r of rows) {
    if (r.is_absent) continue
    const p = extractStudentIaProgression(rubric, r.components)
    if (p.ia1 !== null) {
      ia1Entered += 1
      ia1Sum += p.ia1
      if (p.isIa1AtRisk) ia1AtRisk += 1
      if (p.isIa1Top) ia1Top += 1
    }
    if (p.ia2 !== null) {
      ia2Entered += 1
      ia2Sum += p.ia2
      if (p.isIa2AtRisk) ia2AtRisk += 1
      if (p.isIa2Top) ia2Top += 1
    }
    if (p.liftDelta !== null) {
      pairedCount += 1
      liftSum += p.liftDelta
      if (p.isRescued) rescuedCount += 1
      if (p.isIa1AtRisk && p.isIa2AtRisk) persistentRiskCount += 1
    }
  }

  const ia1AtRiskWithIa2 = rescuedCount + persistentRiskCount
  return {
    ia1Entered,
    ia1Avg: ia1Entered > 0 ? Number((ia1Sum / ia1Entered).toFixed(1)) : null,
    ia1AtRisk,
    ia1Top,
    ia2Entered,
    ia2Avg: ia2Entered > 0 ? Number((ia2Sum / ia2Entered).toFixed(1)) : null,
    ia2AtRisk,
    ia2Top,
    pairedCount,
    meanLiftDelta: pairedCount > 0 ? Number((liftSum / pairedCount).toFixed(1)) : null,
    rescuedCount,
    persistentRiskCount,
    rescueRatePct: ia1AtRiskWithIa2 > 0 ? Math.round((rescuedCount / ia1AtRiskWithIa2) * 100) : null,
  }
}

export function buildCanonicalIaMeta(
  rubric: BosRubricRow | null,
  compMap: Record<string, string>
): Record<string, number> {
  const p = extractStudentIaProgression(rubric, compMap)
  const out: Record<string, number> = {}
  if (rubric && rubric.max_marks > 0) out.__ia_max = rubric.max_marks
  if (p.ia1 !== null) {
    out.__ia1_score = p.ia1
    if (p.ia1Pct !== null) out.__ia1_pct = p.ia1Pct
  }
  if (p.ia2 !== null) {
    out.__ia2_score = p.ia2
    if (p.ia2Pct !== null) out.__ia2_pct = p.ia2Pct
  }
  if (p.ia3 !== null) {
    out.__ia3_score = p.ia3
    if (p.ia3Pct !== null) out.__ia3_pct = p.ia3Pct
  }
  if (p.liftDelta !== null) out.__ia_lift_delta = p.liftDelta
  return out
}

export interface RubricCsvColumn {
  key: string
  header: string
  maxAllowed: number
}

export function buildRubricCsvColumns(rubrics: BosRubricRow[]): RubricCsvColumn[] {
  const cols: RubricCsvColumn[] = []
  for (const r of rubrics) {
    if (isMultiSlotRubric(r)) {
      for (const slot of [1, 2, 3]) {
        cols.push({
          key: `${r.id}::${slot}`,
          header: `${r.component_name} - IA${slot} (${r.max_marks})`,
          maxAllowed: r.max_marks,
        })
      }
    } else {
      cols.push({
        key: r.id,
        header: `${r.component_name} (${r.max_marks})`,
        maxAllowed: r.max_marks,
      })
    }
  }
  return cols
}

export function matchCsvRecordToRubricComponents(
  record: Record<string, string>,
  rubrics: BosRubricRow[],
  stageFocus: CieStageFocus = 'FINAL'
): { components: Record<string, string>; matchedAnyComponent: boolean } {
  const cols = buildRubricCsvColumns(rubrics)
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const entries = Object.entries(record).map(([k, v]) => ({
    rawKey: k,
    normKey: norm(k),
    val: String(v ?? '').trim(),
  }))

  const components: Record<string, string> = {}
  let matchedAnyComponent = false

  const primaryIa = getPrimaryIaRubric(rubrics)
  if (primaryIa && (stageFocus === 'IA1' || stageFocus === 'IA2' || stageFocus === 'IA3')) {
    const slotNum = stageFocus === 'IA1' ? 1 : stageFocus === 'IA2' ? 2 : 3
    const hit = entries.find(
      (e) =>
        e.normKey === `ia${slotNum}` ||
        e.normKey === `ia${slotNum}${primaryIa.max_marks}` ||
        e.normKey.includes(`ia${slotNum}`) ||
        e.normKey === 'marks' ||
        e.normKey === `marks${primaryIa.max_marks}`
    )
    if (hit && hit.val !== '') {
      const cleaned = hit.val.replace(/[^0-9.]/g, '')
      if (cleaned !== '') {
        components[`${primaryIa.id}::${slotNum}`] = String(
          Math.min(primaryIa.max_marks, Math.max(0, parseFloat(cleaned) || 0))
        )
        return { components, matchedAnyComponent: true }
      }
    }
  }

  for (const col of cols) {
    const targetExact = norm(col.header)
    const hit = entries.find((e) => e.normKey === targetExact)
    if (hit && hit.val !== '') {
      const cleaned = hit.val.replace(/[^0-9.]/g, '')
      if (cleaned !== '') {
        const clamped = Math.min(col.maxAllowed, Math.max(0, parseFloat(cleaned) || 0))
        components[col.key] = String(clamped)
        matchedAnyComponent = true
      }
    }
  }

  if (!matchedAnyComponent) {
    if (primaryIa) {
      for (const slot of [1, 2, 3]) {
        const hit = entries.find(
          (e) => e.normKey === `ia${slot}` || e.normKey === `iatest${slot}` || e.normKey.endsWith(`ia${slot}`)
        )
        if (hit && hit.val !== '') {
          const cleaned = hit.val.replace(/[^0-9.]/g, '')
          if (cleaned !== '') {
            components[`${primaryIa.id}::${slot}`] = String(
              Math.min(primaryIa.max_marks, Math.max(0, parseFloat(cleaned) || 0))
            )
            matchedAnyComponent = true
          }
        }
      }
    }
    const ccaRubric = rubrics.find((r) => r.component_type === 'CCA_ACTIVITY')
    if (ccaRubric) {
      const hit = entries.find((e) => e.normKey === 'cca' || e.normKey.includes('assignment') || e.normKey.includes('cca'))
      if (hit && hit.val !== '') {
        const cleaned = hit.val.replace(/[^0-9.]/g, '')
        if (cleaned !== '') {
          components[ccaRubric.id] = String(
            Math.min(ccaRubric.max_marks, Math.max(0, parseFloat(cleaned) || 0))
          )
          matchedAnyComponent = true
        }
      }
    }
  }

  return { components, matchedAnyComponent }
}

export function inferPresetFromCourseType(courseType: string | null | undefined): StandardRubricPresetKey {
  const ct = String(courseType ?? '').toUpperCase()
  if (ct.includes('INTEGRATED') || ct.includes('IPCC')) return 'IPCC_15_10_15_10'
  if (ct.includes('LAB') || ct.includes('PRACTICAL')) return 'PURE_LAB_30_20'
  if (ct.includes('NON_CREDIT') || ct.includes('AUDIT') || ct.includes('NCMC')) return 'NON_CREDIT_100'
  return 'THEORY_25_25'
}
