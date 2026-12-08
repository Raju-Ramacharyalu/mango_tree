export interface ObeThresholdConfig {
  target_marks_pct: number
  level1_pct: number
  level2_pct: number
  level3_pct: number
  cie_weight: number
  see_weight: number
  direct_weight: number
  indirect_weight: number
}

export const DEFAULT_OBE_CONFIG: ObeThresholdConfig = {
  target_marks_pct: 60,
  level1_pct: 50,
  level2_pct: 60,
  level3_pct: 70,
  cie_weight: 0.4,
  see_weight: 0.6,
  direct_weight: 0.8,
  indirect_weight: 0.2,
}

export function mapPctToAttainmentLevel(pctCrossingTarget: number, cfg: ObeThresholdConfig = DEFAULT_OBE_CONFIG): number {
  if (pctCrossingTarget >= cfg.level3_pct) return 3
  if (pctCrossingTarget >= cfg.level2_pct) return 2
  if (pctCrossingTarget >= cfg.level1_pct) return 1
  return 0
}

export function computeBlendedCoAttainment(params: {
  cieLevel: number
  seeLevel: number
  indirectLevel: number | null
  cfg?: ObeThresholdConfig
}): { directLevel: number; finalLevel: number } {
  const cfg = params.cfg ?? DEFAULT_OBE_CONFIG
  const direct = Number((params.cieLevel * cfg.cie_weight + params.seeLevel * cfg.see_weight).toFixed(2))
  if (params.indirectLevel === null || Number.isNaN(params.indirectLevel)) {
    return { directLevel: direct, finalLevel: direct }
  }
  const finalLevel = Number(
    (direct * cfg.direct_weight + params.indirectLevel * cfg.indirect_weight).toFixed(2)
  )
  return { directLevel: direct, finalLevel }
}

export function computePoRollup(
  coAttainments: Record<string, number>,
  mappings: Array<{ co_code: string; outcome_code: string; correlation_level: number }>
): Array<{ outcome_code: string; attained_level: number; target_level: number; attainment_pct: number; mapped_cos: number }> {
  const buckets = new Map<string, { weightedSum: number; weightSum: number; count: number }>()
  for (const m of mappings) {
    const coVal = coAttainments[m.co_code]
    if (coVal === undefined || m.correlation_level <= 0) continue
    const cur = buckets.get(m.outcome_code) ?? { weightedSum: 0, weightSum: 0, count: 0 }
    cur.weightedSum += coVal * m.correlation_level
    cur.weightSum += m.correlation_level
    cur.count += 1
    buckets.set(m.outcome_code, cur)
  }

  return Array.from(buckets.entries())
    .map(([outcome_code, b]) => {
      const attained = b.weightSum > 0 ? Number((b.weightedSum / b.weightSum).toFixed(2)) : 0
      return {
        outcome_code,
        attained_level: attained,
        target_level: 3,
        attainment_pct: Number(((attained / 3) * 100).toFixed(1)),
        mapped_cos: b.count,
      }
    })
    .sort((a, b) => {
      const aIsPso = a.outcome_code.startsWith('PSO')
      const bIsPso = b.outcome_code.startsWith('PSO')
      if (aIsPso !== bIsPso) return aIsPso ? 1 : -1
      const aNum = parseInt(a.outcome_code.replace(/\D/g, ''), 10) || 0
      const bNum = parseInt(b.outcome_code.replace(/\D/g, ''), 10) || 0
      return aNum - bNum
    })
}

export function classifyCieSeeVariance(avgCiePct: number | null, avgSeePct: number | null): {
  delta: number
  label: 'BALANCED' | 'CIE_INFLATED' | 'SEE_HIGHER'
  cls: string
} {
  if (avgCiePct === null || avgSeePct === null) {
    return { delta: 0, label: 'BALANCED', cls: 'bg-slate-100 text-slate-600' }
  }
  const delta = Number((avgCiePct - avgSeePct).toFixed(1))
  if (delta >= 22) {
    return { delta, label: 'CIE_INFLATED', cls: 'bg-rose-100 text-rose-800 border border-rose-200' }
  }
  if (delta <= -15) {
    return { delta, label: 'SEE_HIGHER', cls: 'bg-sky-100 text-sky-800 border border-sky-200' }
  }
  return { delta, label: 'BALANCED', cls: 'bg-emerald-50 text-emerald-800 border border-emerald-200' }
}

export type StudentRiskBand = 'PRIORITY_SUPPORT' | 'CORE_PROGRESSION' | 'OUTSTANDING'

export function classifyStudentBand(params: {
  avgCiePct: number | null
  sgpa: number | null
  failedCourses: number
  openBacklogs: number
  attendancePct: number | null
}): { band: StudentRiskBand; reasons: string[] } {
  const reasons: string[] = []
  if (params.avgCiePct !== null && params.avgCiePct < 45) {
    reasons.push(`Low CIE (${params.avgCiePct.toFixed(0)}%)`)
  }
  if (params.attendancePct !== null && params.attendancePct < 75) {
    reasons.push(`Attendance ${params.attendancePct.toFixed(0)}% (<75%)`)
  }
  if (params.failedCourses >= 1) {
    reasons.push(`${params.failedCourses} failed course(s) in cycle`)
  }
  if (params.openBacklogs >= 2) {
    reasons.push(`${params.openBacklogs} active backlogs`)
  }
  if (reasons.length > 0) {
    return { band: 'PRIORITY_SUPPORT', reasons }
  }

  const highSgpa = params.sgpa !== null && params.sgpa >= 8.5
  const highCie = params.avgCiePct !== null && params.avgCiePct >= 82
  const goodAtt = params.attendancePct === null || params.attendancePct >= 80
  if ((highSgpa || highCie) && params.failedCourses === 0 && params.openBacklogs === 0 && goodAtt) {
    const highlights: string[] = []
    if (highSgpa && params.sgpa !== null) highlights.push(`SGPA ${params.sgpa.toFixed(2)}`)
    if (highCie && params.avgCiePct !== null) highlights.push(`CIE ${params.avgCiePct.toFixed(0)}%`)
    if (params.attendancePct !== null) highlights.push(`Attendance ${params.attendancePct.toFixed(0)}%`)
    return { band: 'OUTSTANDING', reasons: highlights }
  }

  return { band: 'CORE_PROGRESSION', reasons: ['On track — target Distinction (>75%)'] }
}
