import type { EntranceExamOption, SeatCategoryOption } from './admissionsMasterHelpers'

export type CutoffExamType = string

export type CutoffCategoryCode = string

export type RankMatchBand = 'HIGH' | 'BORDERLINE' | 'STRETCH' | 'DIRECT_OPTION'

export interface CutoffBandRow {
  id: string
  institution_id: string
  academic_year: string
  program_id: string
  program_code: string
  program_name: string
  program_level: string
  duration_years: number
  exam_type: CutoffExamType
  category_code: CutoffCategoryCode
  round_label: string
  opening_rank: number | null
  closing_rank: number
  annual_tuition_fee: number | null
  annual_other_fee: number
  remarks: string | null
  is_active: boolean
}

export interface KioskFeeHeadLite {
  head_name?: string
  name?: string
  amount: number
}

export interface KioskFeeStructureLite {
  id: string
  program_id: string | null
  program_level: string
  admission_route: string
  template_name: string
  total_amount: number
  fee_heads_json: KioskFeeHeadLite[]
}

export interface EstimatedBranchMatch {
  program_id: string
  program_code: string
  program_name: string
  program_level: string
  duration_years: number
  exam_type: CutoffExamType
  matched_category: CutoffCategoryCode
  used_category_fallback: boolean
  round_label: string
  opening_rank: number | null
  closing_rank: number
  band: RankMatchBand
  band_label: string
  annual_fee_total: number | null
  fee_source_label: string
  fee_heads: Array<{ label: string; amount: number }>
  remarks: string | null
}

export const CUTOFF_EXAM_OPTIONS: ReadonlyArray<{ id: CutoffExamType; label: string; quotaValue: string }> = [
  { id: 'KCET', label: 'KCET (UG Engineering)', quotaValue: 'CET' },
  { id: 'COMEDK', label: 'COMEDK UGET', quotaValue: 'COMEDK' },
  { id: 'PGCET', label: 'PGCET (MBA / MCA / M.Tech)', quotaValue: 'PGCET' },
  { id: 'DCET', label: 'DCET (Lateral Entry)', quotaValue: 'CET' },
]

export const CUTOFF_CATEGORY_OPTIONS: ReadonlyArray<{ id: CutoffCategoryCode; label: string }> = [
  { id: 'GM', label: 'GM (General Merit)' },
  { id: '2AG', label: '2A (Category 2AG)' },
  { id: '2BG', label: '2B (Category 2BG)' },
  { id: '3AG', label: '3A (Category 3AG)' },
  { id: '3BG', label: '3B (Category 3BG)' },
  { id: '1G', label: 'Cat-1 (1G)' },
  { id: 'SCG', label: 'SC (SCG)' },
  { id: 'STG', label: 'ST (STG)' },
  { id: 'SNQ', label: 'SNQ (Supernumerary Quota)' },
]

export const MATCH_BAND_META: Record<RankMatchBand, { label: string; badgeCls: string; cardCls: string }> = {
  HIGH: {
    label: 'Strong Chance',
    badgeCls: 'bg-emerald-100 text-emerald-900 border border-emerald-300',
    cardCls: 'border-emerald-300 bg-emerald-50/40',
  },
  BORDERLINE: {
    label: 'Borderline (R2 / R3)',
    badgeCls: 'bg-amber-100 text-amber-900 border border-amber-300',
    cardCls: 'border-amber-300 bg-amber-50/40',
  },
  STRETCH: {
    label: 'Stretch / Extended Round',
    badgeCls: 'bg-sky-100 text-sky-900 border border-sky-200',
    cardCls: 'border-slate-200 bg-white',
  },
  DIRECT_OPTION: {
    label: 'Management / Direct Route',
    badgeCls: 'bg-slate-100 text-slate-700 border border-slate-200',
    cardCls: 'border-slate-200 bg-slate-50/60',
  },
}

function mapExamAndCategoryToRoute(
  examType: CutoffExamType,
  category: CutoffCategoryCode,
  examFeeRoutes?: string[],
  categoryRouteOverride?: string
): string[] {
  const out: string[] = []
  const pushUnique = (v?: string) => {
    const clean = (v ?? '').trim().toUpperCase()
    if (clean && !out.includes(clean)) out.push(clean)
  }
  pushUnique(categoryRouteOverride)
  if (category.toUpperCase() === 'SNQ') pushUnique('SNQ')
  for (const r of examFeeRoutes ?? []) pushUnique(r)
  const ex = examType.toUpperCase()
  if (ex === 'DCET') {
    pushUnique('LATERAL')
    pushUnique('KCET')
  } else {
    pushUnique(ex)
  }
  if (out.length === 0) pushUnique('MANAGEMENT')
  return out
}

export function resolveAnnualFeeEstimate(params: {
  programId: string
  programLevel: string
  examType: CutoffExamType
  category: CutoffCategoryCode
  cutoffTuitionFee: number | null
  cutoffOtherFee: number
  feeStructures: KioskFeeStructureLite[]
  examFeeRoutes?: string[]
  categoryRouteOverride?: string
}): { total: number | null; sourceLabel: string; heads: Array<{ label: string; amount: number }> } {
  const routes = mapExamAndCategoryToRoute(params.examType, params.category, params.examFeeRoutes, params.categoryRouteOverride)
  const lvl = params.programLevel.toUpperCase()

  for (const route of routes) {
    const exact = params.feeStructures.find(
      (f) => f.program_id === params.programId && f.admission_route.toUpperCase() === route
    )
    if (exact && Number(exact.total_amount) > 0) {
      return {
        total: Number(exact.total_amount),
        sourceLabel: `${route} Official Fee Structure`,
        heads: (exact.fee_heads_json ?? [])
          .filter((h) => Number(h.amount) > 0)
          .map((h) => ({ label: h.head_name || h.name || 'Fee Head', amount: Number(h.amount) })),
      }
    }
    const levelMatch = params.feeStructures.find(
      (f) =>
        !f.program_id &&
        (f.program_level.toUpperCase() === lvl || f.program_level.toUpperCase() === 'ALL') &&
        f.admission_route.toUpperCase() === route
    )
    if (levelMatch && Number(levelMatch.total_amount) > 0) {
      return {
        total: Number(levelMatch.total_amount),
        sourceLabel: `${route} (${lvl}) Fee Template`,
        heads: (levelMatch.fee_heads_json ?? [])
          .filter((h) => Number(h.amount) > 0)
          .map((h) => ({ label: h.head_name || h.name || 'Fee Head', amount: Number(h.amount) })),
      }
    }
  }

  if (params.cutoffTuitionFee !== null && params.cutoffTuitionFee > 0) {
    const other = Math.max(0, Number(params.cutoffOtherFee) || 0)
    const heads = [{ label: 'Indicative Tuition Fee', amount: Number(params.cutoffTuitionFee) }]
    if (other > 0) heads.push({ label: 'College / University Fees', amount: other })
    return {
      total: Number(params.cutoffTuitionFee) + other,
      sourceLabel: `${params.examType} Indicative Fee`,
      heads,
    }
  }

  return { total: null, sourceLabel: 'Confirm at Fee Counter', heads: [] }
}

export function classifyRankChance(rank: number, closingRank: number): RankMatchBand {
  if (rank <= closingRank * 0.9) return 'HIGH'
  if (rank <= closingRank * 1.12) return 'BORDERLINE'
  if (rank <= closingRank * 1.45) return 'STRETCH'
  return 'DIRECT_OPTION'
}

export function evaluateRankMatches(params: {
  rank: number | null
  examType: CutoffExamType
  categoryCode: CutoffCategoryCode
  cutoffs: CutoffBandRow[]
  feeStructures: KioskFeeStructureLite[]
  examOptions?: EntranceExamOption[]
  categoryOptions?: SeatCategoryOption[]
}): EstimatedBranchMatch[] {
  const activeForExam = params.cutoffs.filter((c) => c.is_active && c.exam_type === params.examType)
  const byProgram = new Map<string, CutoffBandRow[]>()
  for (const row of activeForExam) {
    const list = byProgram.get(row.program_id) ?? []
    list.push(row)
    byProgram.set(row.program_id, list)
  }

  const results: EstimatedBranchMatch[] = []
  for (const [programId, rows] of byProgram.entries()) {
    const exactCat = rows.find((r) => r.category_code === params.categoryCode)
    const chosen =
      exactCat ??
      rows.find((r) => ['GM', 'GEN', 'OPEN', 'OC', 'ALL'].includes(r.category_code.toUpperCase())) ??
      rows[0]
    if (!chosen) continue

    const usedFallback = !exactCat && chosen.category_code !== params.categoryCode
    const band: RankMatchBand =
      params.rank && params.rank > 0 ? classifyRankChance(params.rank, chosen.closing_rank) : 'HIGH'

    const examCfg = (params.examOptions ?? []).find((e) => e.code.toUpperCase() === params.examType.toUpperCase())
    const catCfg = (params.categoryOptions ?? []).find((c) => c.code.toUpperCase() === params.categoryCode.toUpperCase())
    const fee = resolveAnnualFeeEstimate({
      programId,
      programLevel: chosen.program_level,
      examType: params.examType,
      category: params.categoryCode,
      cutoffTuitionFee: chosen.annual_tuition_fee,
      cutoffOtherFee: chosen.annual_other_fee,
      feeStructures: params.feeStructures,
      examFeeRoutes: examCfg?.fee_routes,
      categoryRouteOverride: catCfg?.fee_route_override,
    })

    results.push({
      program_id: programId,
      program_code: chosen.program_code,
      program_name: chosen.program_name,
      program_level: chosen.program_level,
      duration_years: chosen.duration_years,
      exam_type: chosen.exam_type,
      matched_category: chosen.category_code,
      used_category_fallback: usedFallback,
      round_label: chosen.round_label,
      opening_rank: chosen.opening_rank,
      closing_rank: chosen.closing_rank,
      band,
      band_label: MATCH_BAND_META[band].label,
      annual_fee_total: fee.total,
      fee_source_label: fee.sourceLabel,
      fee_heads: fee.heads,
      remarks: chosen.remarks,
    })
  }

  const bandRank: Record<RankMatchBand, number> = {
    HIGH: 1,
    BORDERLINE: 2,
    STRETCH: 3,
    DIRECT_OPTION: 4,
  }

  return results.sort((a, b) => bandRank[a.band] - bandRank[b.band] || a.closing_rank - b.closing_rank)
}
