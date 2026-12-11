export type BosRuleType =
  | 'EXCLUDE_AND_SUBSTITUTE'
  | 'EXEMPT_ONLY'
  | 'BRIDGE_ADDITION'
  | 'BACKLOG_EQUIVALENCE'

export type ProgressionRiskLevel = 'SAFE' | 'CAUTION' | 'CRITICAL' | 'DETAINED'

export interface BosEquivalenceRuleRow {
  id: string
  institution_id: string
  program_id: string | null
  program_code?: string | null
  from_scheme_batch: number
  to_scheme_batch: number
  target_semester: number
  rule_type: BosRuleType
  prior_course_code: string | null
  prior_course_title: string | null
  excluded_course_id: string | null
  excluded_course_code?: string | null
  excluded_course_title?: string | null
  excluded_credits?: number
  substitute_course_id: string | null
  substitute_course_code?: string | null
  substitute_course_title?: string | null
  substitute_credits?: number
  bos_resolution_no: string
  approved_at: string | null
  remarks: string | null
  is_active: boolean
}

export interface StudentEquivalenceRow {
  id: string
  rule_id: string | null
  academic_year: string
  target_semester: number
  rule_type: BosRuleType
  prior_course_code: string | null
  prior_course_title: string | null
  excluded_course_id: string | null
  excluded_course_code: string | null
  excluded_course_title: string | null
  substitute_course_id: string | null
  substitute_course_code: string | null
  substitute_course_title: string | null
  substitute_credits: number | null
  bos_resolution_no: string | null
  status: 'BOS_APPROVED' | 'APPLIED_TO_REG' | 'COMPLETED' | 'REVOKED'
  remarks: string | null
}

export const BOS_RULE_TYPE_META: Record<BosRuleType, { label: string; shortLabel: string; badgeCls: string }> = {
  EXCLUDE_AND_SUBSTITUTE: {
    label: 'Exclude Duplicate & Assign BOS Substitute',
    shortLabel: 'Exclude & Substitute',
    badgeCls: 'bg-indigo-100 text-indigo-900 border border-indigo-200',
  },
  EXEMPT_ONLY: {
    label: 'Exempt Duplicate (Credit Surplus)',
    shortLabel: 'Exempt Only',
    badgeCls: 'bg-emerald-100 text-emerald-900 border border-emerald-200',
  },
  BRIDGE_ADDITION: {
    label: 'Add Moved-Down / Bridge Prerequisite',
    shortLabel: 'Bridge Course',
    badgeCls: 'bg-amber-100 text-amber-900 border border-amber-200',
  },
  BACKLOG_EQUIVALENCE: {
    label: 'Phased-Out Backlog Equivalence',
    shortLabel: 'Backlog Equiv',
    badgeCls: 'bg-purple-100 text-purple-900 border border-purple-200',
  },
}

export function normalizeCourseCodeList(raw: string | string[] | null | undefined): string[] {
  if (!raw) return []
  const parts = Array.isArray(raw) ? raw : raw.split(/[,;\n]+/)
  return Array.from(
    new Set(
      parts
        .map((s) => s.trim().toUpperCase().replace(/\s+/g, ''))
        .filter(Boolean)
    )
  )
}

export function doesBosRuleMatchStudentPriorCourses(
  rule: Pick<BosEquivalenceRuleRow, 'rule_type' | 'prior_course_code' | 'prior_course_title'>,
  priorClearedCodesOrKeywords: string[]
): { matched: boolean; reason: string } {
  if (rule.rule_type === 'BRIDGE_ADDITION') {
    return { matched: true, reason: 'Mandatory bridge course for scheme transition' }
  }
  const normalizedPrior = normalizeCourseCodeList(priorClearedCodesOrKeywords)
  if (!rule.prior_course_code?.trim()) {
    return { matched: true, reason: 'Applies to all students migrating between these schemes' }
  }
  if (normalizedPrior.length === 0) {
    return {
      matched: false,
      reason: `Verify if student cleared ${rule.prior_course_code} before applying`,
    }
  }
  const ruleCode = rule.prior_course_code.trim().toUpperCase().replace(/\s+/g, '')
  const exact = normalizedPrior.some(
    (c) => c === ruleCode || c.includes(ruleCode) || ruleCode.includes(c)
  )
  if (exact) {
    return { matched: true, reason: `Matched prior cleared course ${rule.prior_course_code}` }
  }
  return {
    matched: false,
    reason: `Prior cleared list does not include ${rule.prior_course_code} (student may need regular course)`,
  }
}

export function computeEquivalenceCreditDelta(
  rules: Array<Pick<BosEquivalenceRuleRow, 'rule_type' | 'excluded_credits' | 'substitute_credits'>>
): { excludedTotal: number; addedTotal: number; netDelta: number; isCreditNeutral: boolean } {
  let excludedTotal = 0
  let addedTotal = 0
  for (const r of rules) {
    if (r.rule_type === 'EXCLUDE_AND_SUBSTITUTE' || r.rule_type === 'EXEMPT_ONLY') {
      excludedTotal += Math.max(0, Number(r.excluded_credits) || 0)
    }
    if (r.rule_type === 'EXCLUDE_AND_SUBSTITUTE' || r.rule_type === 'BRIDGE_ADDITION') {
      addedTotal += Math.max(0, Number(r.substitute_credits) || 0)
    }
  }
  const netDelta = Number((addedTotal - excludedTotal).toFixed(2))
  return {
    excludedTotal: Number(excludedTotal.toFixed(2)),
    addedTotal: Number(addedTotal.toFixed(2)),
    netDelta,
    isCreditNeutral: Math.abs(netDelta) < 0.01,
  }
}

export function evaluateVtuVerticalRisk(params: {
  enrollmentStatus: string
  currentSem: number
  studentCategory?: string | null
  failedCredits: number
  maxFailedCredits?: number
  year1PendingBacklogs: number
}): {
  level: ProgressionRiskLevel
  headroomCredits: number
  maxCredits: number
  blocksFourthYear: boolean
  headline: string
} {
  const maxCredits = Math.max(1, Number(params.maxFailedCredits) || 16)
  const failed = Math.max(0, Number(params.failedCredits) || 0)
  const headroomCredits = Number(Math.max(0, maxCredits - failed).toFixed(2))
  const isLateral = String(params.studentCategory ?? '').toUpperCase().includes('LATERAL')
  const blocksFourthYear = !isLateral && params.currentSem >= 5 && params.year1PendingBacklogs > 0

  if (String(params.enrollmentStatus).toUpperCase().includes('DETAIN')) {
    return {
      level: 'DETAINED',
      headroomCredits,
      maxCredits,
      blocksFourthYear,
      headline: 'Year-Back / Detained — clear pending backlogs & DX re-registrations for readmission',
    }
  }

  if (failed > maxCredits || blocksFourthYear) {
    return {
      level: 'CRITICAL',
      headroomCredits,
      maxCredits,
      blocksFourthYear,
      headline: blocksFourthYear
        ? `${params.year1PendingBacklogs} Year-1 backlog(s) pending — must clear all Sem 1–2 courses for 4th Year (7th Sem)`
        : `${failed} / ${maxCredits} backlog credits — exceeds VTU 16-credit vertical progression cap`,
    }
  }

  if (failed >= maxCredits - 4) {
    return {
      level: 'CAUTION',
      headroomCredits,
      maxCredits,
      blocksFourthYear,
      headline: `${failed} / ${maxCredits} backlog credits used (${headroomCredits} cr headroom before Year-Back)`,
    }
  }

  return {
    level: 'SAFE',
    headroomCredits,
    maxCredits,
    blocksFourthYear,
    headline:
      failed === 0
        ? 'On Track — 0 active backlog credits'
        : `${failed} / ${maxCredits} backlog credits (${headroomCredits} cr headroom)`,
  }
}
