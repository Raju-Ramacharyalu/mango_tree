import type { StudentFrontOfficeRecord } from '@/types/frontOffice'

export interface CourseRegWindowRow {
  id: string
  institution_id: string
  title: string
  academic_year: string
  term: 'ODD' | 'EVEN'
  program_level: string
  scheme_batch: number | null
  target_semesters: number[]
  status: 'OPEN' | 'CLOSED'
  opens_at: string
  closes_at: string | null
  allow_student_self_reg: boolean
  instructions: string | null
  created_at: string
}

export interface AcademicRegRow {
  id: string
  student_id: string
  course_id: string
  course_code: string
  course_type: string
  credits: number
  semester_number: number
  registration_source: string
  submitted_by_student: boolean
  submitted_at: string | null
}

export interface LatestAttemptCourseRow {
  course_id: string
  course_code: string
  course_title: string
  credits: number
  semester_number: number
  cie_marks: number | null
  see_marks: number | null
  total_marks: number | null
  grade_code: string | null
  grade_point: number | null
  result_status: string
  attempt_number: number
  attempt_count: number
  is_reattempt: boolean
  latest_cycle_code: string
}

export interface FailedCourseCandidate {
  course_id: string
  course_code: string
  course_title: string
  credits: number
  cie_marks: number
  grade_code: string
  summerRule: 'RULE_1' | 'RULE_2' | 'RULE_3'
  summerRuleLabel: string
  priorOdeAttempts: number
  latestCycleCode: string
}

export interface StudentRegContextResponse {
  found: boolean
  active_window: CourseRegWindowRow | null
  curriculum: { id: string; code: string; name: string; scheme_batch: number | null } | null
  has_submitted: boolean
  submitted_at: string | null
  submitted_by_student: boolean
  requires_specialization?: boolean
  allow_dual_specialization?: boolean
  selected_primary_specialization_id?: string | null
  selected_secondary_specialization_id?: string | null
  available_specializations?: Array<{ id: string; code: string; name: string }>
  specialization_courses?: Array<{
    course_id: string
    course_code: string
    course_title: string
    credits: number
    course_type: string
    is_online: boolean
    specialization_id: string
    specialization_code: string
    specialization_name: string
  }>
  mandatory_courses: Array<{
    course_id: string
    course_code: string
    course_title: string
    credits: number
    course_type: string
    is_online: boolean
  }>
  lateral_courses: Array<{
    course_id: string
    course_code: string
    course_title: string
    credits: number
    course_type: string
  }>
  pe_courses: Array<{
    course_id: string
    course_code: string
    course_title: string
    credits: number
    course_type: string
  }>
  oe_courses: Array<{
    course_id: string
    course_code: string
    course_title: string
    credits: number
    course_type: string
    branch_code: string
  }>
  submitted_courses: Array<{
    course_id: string
    course_code: string
    course_title: string
    credits: number
    course_type: string
    registration_source: string
  }>
}

export interface TrackerCohortRow {
  student: StudentFrontOfficeRecord
  courses: AcademicRegRow[]
  submitted: boolean
  byStudent: boolean
  totalCredits: number
}

export interface TrackerStats {
  total: number
  submitted: number
  byPortal: number
  byDesk: number
  pending: number
}

export interface NewWindowPayload {
  title: string
  programLevel: 'UG' | 'PG' | 'ALL'
  schemeBatch: string
  semestersCsv: string
  closesAt: string
  instructions: string
}

export function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null
  return Array.isArray(val) ? (val[0] ?? null) : val
}

export function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    const e = err as { message: string; details?: string; code?: string }
    return [e.code ? `[${e.code}]` : '', e.message, e.details || ''].filter(Boolean).join(' ')
  }
  return fallback
}

export function computeSummerFeeBreakdown(items: Array<{ summerRule: 'RULE_1' | 'RULE_2' | 'RULE_3' }>): {
  baseFee: number
  subjectFeeTotal: number
  total: number
  perItemFees: number[]
} {
  if (items.length === 0) return { baseFee: 0, subjectFeeTotal: 0, total: 0, perItemFees: [] }
  const baseFee = 400
  let rule2Count = 0
  const perItemFees: number[] = []
  for (const item of items) {
    if (item.summerRule === 'RULE_1') perItemFees.push(5600)
    else if (item.summerRule === 'RULE_2') {
      rule2Count += 1
      perItemFees.push(rule2Count === 1 ? 2000 : 1000)
    } else perItemFees.push(600)
  }
  const subjectFeeTotal = perItemFees.reduce((s, f) => s + f, 0)
  return { baseFee, subjectFeeTotal, total: baseFee + subjectFeeTotal, perItemFees }
}

export function computeOdeFeeBreakdown(items: Array<{ attemptNum: number }>): {
  att1Count: number
  att2Count: number
  appFee: number
  gradeCardFee: number
  subjectFeeTotal: number
  total: number
} {
  if (items.length === 0) {
    return { att1Count: 0, att2Count: 0, appFee: 0, gradeCardFee: 0, subjectFeeTotal: 0, total: 0 }
  }
  const att1Count = items.filter((i) => i.attemptNum <= 1).length
  const att2Count = items.filter((i) => i.attemptNum > 1).length
  const appFee = 100
  const gradeCardFee = 600
  const subjectFeeTotal = att1Count * 6000 + att2Count * 3000
  return { att1Count, att2Count, appFee, gradeCardFee, subjectFeeTotal, total: appFee + gradeCardFee + subjectFeeTotal }
}
