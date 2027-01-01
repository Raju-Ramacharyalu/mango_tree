import type {
  CourseCatalogOption,
  ExamCycle,
  ExamFeeRule,
  ExamFeeTriggerMode,
  PaymentStatus,
  ProgramLevel,
  RegistrationCourseCategory,
  RegistrationStatus,
} from '@/types/exams'

export interface ProgramOption {
  id: string
  code: string
  name: string
  program_level: ProgramLevel
}

export interface PeriodOption {
  id: string
  code: string
  name: string
  sequence_number: number
}

export interface StudentCandidate {
  id: string
  registration_number: string
  full_name: string
  enrollment_id: string | null
  program_id: string | null
  program_code: string | null
  program_level: ProgramLevel | null
  current_period_id: string | null
  period_name: string | null
}

export interface DraftCourseSelection {
  course: CourseCatalogOption
  attempt_number: number
  registration_category: RegistrationCourseCategory
}

export interface CreateRegistrationPayload {
  student: StudentCandidate
  selectedCourses: DraftCourseSelection[]
  matchedRule: ExamFeeRule | null
  feeSummary: {
    appFee: number
    gradeFee: number
    lateFee: number
    subjectTotal: number
    total: number
  }
  remarks: string
}

export interface BulkCohortPayload {
  programId: string
  periodId: string
  schemeBatch: string
  autoApproveRegular: boolean
}

export const REG_STATUS_STYLES: Record<RegistrationStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-700',
  SUBMITTED: 'bg-blue-50 text-blue-700',
  APPROVED: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  REJECTED: 'bg-red-50 text-red-700',
  CANCELLED: 'bg-slate-200 text-slate-500',
}

export const PAY_STATUS_STYLES: Record<PaymentStatus, string> = {
  PENDING: 'bg-amber-50 text-amber-700',
  PAID: 'bg-emerald-50 text-emerald-700',
  WAIVED: 'bg-indigo-50 text-indigo-700',
  REFUNDED: 'bg-slate-100 text-slate-600',
}

export function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null
  return Array.isArray(val) ? (val[0] ?? null) : val
}

export function resolveFeeRule(
  rules: ExamFeeRule[],
  cycle: Pick<ExamCycle, 'id' | 'cycle_type'>,
  programLevel: ProgramLevel | null
): ExamFeeRule | null {
  const active = rules.filter((r) => r.is_active)
  return (
    active.find((r) => r.exam_cycle_id === cycle.id && r.program_level === programLevel) ??
    active.find((r) => r.exam_cycle_id === cycle.id && r.program_level === null) ??
    active.find((r) => r.exam_cycle_id === null && r.cycle_type === cycle.cycle_type && r.program_level === programLevel) ??
    active.find((r) => r.exam_cycle_id === null && r.cycle_type === cycle.cycle_type && r.program_level === null) ??
    null
  )
}

export function isAuditCourse(
  course: Pick<CourseCatalogOption, 'category_code'> & { course_slot_type?: string | null }
): boolean {
  const slot = String(course.course_slot_type ?? '').trim().toUpperCase()
  const cat = String(course.category_code ?? '').trim().toUpperCase()
  return slot === 'AUDIT' || cat === 'AUDIT'
}

export function computeCourseFee(
  course: Pick<CourseCatalogOption, 'is_online'> & { category_code?: string | null; course_slot_type?: string | null },
  attemptNumber: number,
  rule: ExamFeeRule | null,
  options?: {
    registrationCategory?: RegistrationCourseCategory
    feeTriggerMode?: ExamFeeTriggerMode
  }
): number {
  if (!rule) return 0
  if (isAuditCourse({ category_code: course.category_code ?? null, course_slot_type: course.course_slot_type })) return 0
  const isRegularCourse =
    options?.registrationCategory === 'REGULAR' || (!options?.registrationCategory && attemptNumber <= 1)
  if (options?.feeTriggerMode === 'ARREAR_ONLY' && isRegularCourse) return 0
  if (course.is_online) return Number(rule.online_course_fee || 0)
  if (attemptNumber <= 1) {
    return Number(rule.first_attempt_subject_fee || 0)
  }
  const subFee = Number(rule.subsequent_attempt_subject_fee || 0)
  return subFee > 0 ? subFee : options?.registrationCategory === 'ARREAR' ? Number(rule.first_attempt_subject_fee || 0) : 0
}

export function mapCycleToCourseCategory(cycleType: ExamCycle['cycle_type']): RegistrationCourseCategory {
  if (cycleType === 'ODE') return 'ODE'
  if (cycleType === 'SUMMER') return 'SUMMER'
  if (cycleType === 'ARREAR' || cycleType === 'SUPPLEMENTARY' || cycleType === 'MAKEUP') return 'ARREAR'
  return 'REGULAR'
}

export function computeRegistrationFeeSummary(params: {
  selectedCourses: DraftCourseSelection[]
  matchedRule: ExamFeeRule | null
  arrearRule?: ExamFeeRule | null
  feeTriggerMode?: ExamFeeTriggerMode
  lateFeeStartsAt: string | null | undefined
  appFeeOverride: string
  gradeCardFeeOverride: string
  lateFeeOverride: string
  now?: Date
}): {
  appFee: number
  gradeFee: number
  lateFee: number
  subjectTotal: number
  total: number
} {
  const {
    selectedCourses,
    matchedRule,
    arrearRule = null,
    feeTriggerMode,
    lateFeeStartsAt,
    appFeeOverride,
    gradeCardFeeOverride,
    lateFeeOverride,
    now = new Date(),
  } = params
  const hasArrears = selectedCourses.some((c) => c.registration_category !== 'REGULAR' || c.attempt_number > 1)
  const shouldBillBase = feeTriggerMode === 'ARREAR_ONLY' ? hasArrears : selectedCourses.length > 0 || !feeTriggerMode
  const baseRule = feeTriggerMode === 'ARREAR_ONLY' ? (arrearRule ?? matchedRule) : (matchedRule ?? arrearRule)
  const appFee =
    appFeeOverride !== '' ? Number(appFeeOverride) || 0 : shouldBillBase ? Number(baseRule?.application_fee ?? 0) : 0
  const gradeFee =
    gradeCardFeeOverride !== ''
      ? Number(gradeCardFeeOverride) || 0
      : shouldBillBase
        ? Number(baseRule?.grade_card_fee ?? 0)
        : 0
  const isLateWindow = Boolean(lateFeeStartsAt && now >= new Date(lateFeeStartsAt))
  const defaultLate = isLateWindow && shouldBillBase ? Number(baseRule?.late_fee ?? 0) : 0
  const lateFee = lateFeeOverride !== '' ? Number(lateFeeOverride) || 0 : defaultLate
  const subjectTotal = selectedCourses.reduce((sum, item) => {
    const isArr = item.registration_category !== 'REGULAR' || item.attempt_number > 1
    const rule = isArr ? (arrearRule ?? matchedRule) : matchedRule
    return (
      sum +
      computeCourseFee(item.course, item.attempt_number, rule, {
        registrationCategory: item.registration_category,
        feeTriggerMode,
      })
    )
  }, 0)
  return {
    appFee,
    gradeFee,
    lateFee,
    subjectTotal,
    total: appFee + gradeFee + subjectTotal + lateFee,
  }
}

export function sortRegistrationsByBranchAndUsn<
  T extends { program_code: string; period_name: string | null; student_reg_no: string },
>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const brCmp = (a.program_code || '').localeCompare(b.program_code || '', undefined, { numeric: true })
    if (brCmp !== 0) return brCmp
    const perCmp = (a.period_name || '').localeCompare(b.period_name || '', undefined, { numeric: true })
    if (perCmp !== 0) return perCmp
    return (a.student_reg_no || '').localeCompare(b.student_reg_no || '', undefined, { numeric: true })
  })
}

export function shouldAutoApproveCohortRegistration(params: {
  autoApproveRegular: boolean
  defaultCategory: RegistrationCourseCategory
  totalFee: number
}): boolean {
  return params.autoApproveRegular && params.defaultCategory === 'REGULAR' && params.totalFee <= 0
}
