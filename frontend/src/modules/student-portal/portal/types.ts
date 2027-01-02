import type { StudentPortalSnapshot } from '@/types/operations'

export type PortalSection =
  | 'home'
  | 'attendance'
  | 'challans'
  | 'course-reg'
  | 'exam-apply'
  | 'results'
  | 'exams'
  | 'hall-ticket'
  | 'subjects'
  | 'profile'
  | 'growth'
  | 'career'

export interface StudentCourseRegContext {
  found: boolean
  student?: {
    id: string
    registration_number: string
    admission_number: string | null
    full_name: string
    photo_url: string | null
    photo_pin: string | null
    program_code: string
    program_level: string
    current_sem: number
    scheme_batch: number | null
    student_category: string
    specialization_code: string
  }
  active_window?: {
    id: string
    title: string
    academic_year: string
    term: string
    closes_at: string | null
    instructions: string | null
  } | null
  curriculum?: { code: string; name: string; scheme_batch: number | null } | null
  target_academic_year: string
  target_term: string
  has_submitted: boolean
  submitted_at: string | null
  enrollment_status?: string
  status_block_reason?: string | null
  is_high_priority_pending: boolean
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
    specialization_id: string
    specialization_name: string
  }>
  mandatory_courses: Array<{
    course_id: string
    course_code: string
    course_title: string
    credits: number
    course_type: string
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
  }>
}

export type ConsolidatedResultItem = NonNullable<StudentPortalSnapshot['consolidated_results']>[number]

export interface SemesterResultGroup {
  semNumber: number
  items: ConsolidatedResultItem[]
  crReg: number
  crEarn: number
  sgpa: number
  isFrozenRegularSgpa: boolean
  marksObt: number
  marksMax: number
  pct: number
  status: 'PASS' | 'FAIL'
}

const DEFAULT_NON_CREDIT_GRADES = new Set(['PP', 'NP', 'EX'])

export function isNonCreditGrade(
  gradeCode: string | null | undefined,
  credits: number,
  nonCreditGrades: Set<string> = DEFAULT_NON_CREDIT_GRADES
): boolean {
  const g = (gradeCode ?? '').trim().toUpperCase()
  return nonCreditGrades.has(g) || credits === 0
}

export function fmtPortalTime12h(t: string | null | undefined): string {
  if (!t) return ''
  const [hStr, mStr = '00'] = t.slice(0, 5).split(':')
  const h24 = Number(hStr)
  if (Number.isNaN(h24)) return t.slice(0, 5)
  const suffix = h24 >= 12 ? 'PM' : 'AM'
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  return `${String(h12).padStart(2, '0')}:${mStr} ${suffix}`
}

export function fmtPortalSession(
  sessionCode: string | null | undefined,
  start: string | null | undefined,
  end: string | null | undefined
): string {
  const range = start && end ? `${fmtPortalTime12h(start)} – ${fmtPortalTime12h(end)}` : ''
  if (!sessionCode || sessionCode === 'CUSTOM') return range || '—'
  return range ? `${sessionCode} (${range})` : sessionCode
}

export function groupConsolidatedResultsBySemester(
  consolidatedResults: ConsolidatedResultItem[] | null | undefined,
  frozenSemesterSgpas?: Record<string, number> | null
): SemesterResultGroup[] {
  const list = consolidatedResults ?? []
  const bySem = new Map<number, ConsolidatedResultItem[]>()
  for (const r of list) {
    const sNum = Number(r.semester_number || 1)
    const arr = bySem.get(sNum) ?? []
    arr.push(r)
    bySem.set(sNum, arr)
  }

  return Array.from(bySem.entries())
    .sort(([a], [b]) => a - b)
    .map(([semNumber, items]) => {
      let crReg = 0
      let crEarn = 0
      let gradedCr = 0
      let weightedGp = 0
      let marksObt = 0
      let marksMax = 0
      let hasFail = false

      for (const r of items) {
        const cr = Number(r.credits ?? 0)
        const nonCr = isNonCreditGrade(r.grade_code, cr)
        const passed = r.result_status === 'PASS' || r.result_status === 'EXEMPT'
        crReg += cr
        if (passed) crEarn += cr
        else hasFail = true

        if (!nonCr) {
          gradedCr += cr
          if (passed) weightedGp += cr * Number(r.grade_point ?? 0)
          marksObt += Number(r.total_marks ?? 0)
          marksMax += 100
        }
      }

      const frozenVal = frozenSemesterSgpas?.[String(semNumber)]
      const hasFrozenRegularSgpa = frozenVal !== undefined && frozenVal !== null && !Number.isNaN(Number(frozenVal))
      const sgpa = hasFrozenRegularSgpa
        ? Number(frozenVal)
        : gradedCr > 0
          ? Number((weightedGp / gradedCr).toFixed(2))
          : 0
      const pct = marksMax > 0 ? Number(((marksObt / marksMax) * 100).toFixed(2)) : 0
      return {
        semNumber,
        items,
        crReg,
        crEarn,
        sgpa,
        isFrozenRegularSgpa: hasFrozenRegularSgpa,
        marksObt,
        marksMax,
        pct,
        status: hasFail ? 'FAIL' : 'PASS',
      }
    })
}


export interface ExamApplyCourseItem {
  course_id: string
  course_code: string
  course_title: string
  credits: number
  semester_number: number
  is_online: boolean
  is_audit: boolean
  category_code: string
  attempt_number: number
  last_grade_code?: string | null
  last_result_status?: string | null
  last_cycle_code?: string | null
}

export interface StudentExamApplicationContext {
  found: boolean
  reason?: string
  student?: {
    id: string
    registration_number: string
    full_name: string
    program_code: string
    program_name: string
    program_level: string
    current_sem: number
    enrollment_status: string
    student_category: string
    section_name?: string | null
  }
  open_cycles: Array<{
    id: string
    code: string
    name: string
    academic_year: string
    cycle_type: string
    term?: string | null
    program_level?: string | null
    status: string
    fee_trigger_mode: 'ARREAR_ONLY' | 'BOTH_REGULAR_AND_ARREAR'
    registration_ends_at: string | null
    late_fee_starts_at: string | null
  }>
  active_cycle: {
    id: string
    code: string
    name: string
    academic_year: string
    cycle_type: string
    term?: string | null
    program_level?: string | null
    status: string
    fee_trigger_mode: 'ARREAR_ONLY' | 'BOTH_REGULAR_AND_ARREAR'
    registration_ends_at: string | null
    late_fee_starts_at: string | null
  } | null
  regular_courses: ExamApplyCourseItem[]
  arrear_courses: ExamApplyCourseItem[]
  pending_arrear_count: number
  unapplied_arrear_count: number
  fee_config: {
    fee_trigger_mode: 'ARREAR_ONLY' | 'BOTH_REGULAR_AND_ARREAR'
    is_late_window: boolean
    regular_rule_name: string | null
    arrear_rule_name: string | null
    application_fee: number
    grade_card_fee: number
    regular_subject_fee: number
    arrear_subject_fee: number
    online_course_fee: number
    late_fee: number
  } | null
  existing_registration: {
    id: string
    registration_type: string
    status: string
    payment_status: string
    application_fee: number
    grade_card_fee: number
    subject_fee_total: number
    late_fee: number
    total_fee: number
    remarks: string | null
    courses: Array<{
      id: string
      course_id: string
      course_code: string
      course_title: string
      attempt_number: number
      registration_category: string
      subject_fee: number
      eligibility_status: string
    }>
  } | null
  existing_challan: {
    id: string
    challan_number: string
    fee_category: string
    total_amount: number
    status: string
    payment_reference: string | null
    payment_channel: string | null
  } | null
  is_high_priority_pending: boolean
}
