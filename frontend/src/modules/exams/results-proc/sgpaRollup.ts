import type {
  CourseResultStatus,
  ExamCourseResultItem,
  ExamCycle,
  SemesterResultStatus,
} from '@/types/exams'
import { inferCourseSemester } from '../masterLedgerExcel'

export const RESULT_BADGES: Record<CourseResultStatus, string> = {
  PENDING: 'bg-slate-100 text-slate-600',
  PASS: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  FAIL: 'bg-red-50 text-red-700 border border-red-200',
  ABSENT: 'bg-red-100 text-red-800',
  MALPRACTICE: 'bg-amber-100 text-amber-900',
  EXEMPT: 'bg-indigo-50 text-indigo-700',
  WITHHELD: 'bg-amber-50 text-amber-800',
}

export function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null
  return Array.isArray(val) ? (val[0] ?? null) : val
}

export function escapeCsvCell(val: string | number | null | undefined): string {
  const s = String(val ?? '').trim()
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const csvBody = [headers, ...rows].map((line) => line.map(escapeCsvCell).join(',')).join('\r\n')
  const blob = new Blob(['\uFEFF' + csvBody], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export interface EvaluatedCourseOutcome {
  grade_code: string | null
  grade_point: number | null
  result_status: CourseResultStatus
}

export interface EvaluatedCourseUpdate {
  row: Pick<
    ExamCourseResultItem,
    'registration_id' | 'student_id' | 'program_id' | 'effective_course_code' | 'period_name' | 'credits' | 'is_online_exempt'
  >
  evalOut: EvaluatedCourseOutcome
}

export interface SemesterResultRollupPayload {
  institution_id: string
  exam_cycle_id: string
  registration_id: string
  student_id: string
  program_id: string
  academic_period_id: string | null
  total_courses: number
  passed_courses: number
  failed_courses: number
  credits_registered: number
  credits_earned: number
  total_grade_points: number
  sgpa: number
  overall_status: SemesterResultStatus
  updated_by: string | null
}

export function buildSemesterResultRollups(params: {
  institutionId: string
  cycle: Pick<ExamCycle, 'id' | 'cycle_type' | 'term'>
  evaluatedCourseUpdates: EvaluatedCourseUpdate[]
  regPeriodMap: Map<string, string | null>
  updatedBy: string | null
}): SemesterResultRollupPayload[] {
  const { institutionId, cycle, evaluatedCourseUpdates, regPeriodMap, updatedBy } = params
  const isRegularCycle = (cycle.cycle_type || 'REGULAR').toUpperCase() === 'REGULAR'
  const cycleTerm = (cycle.term || '').toUpperCase()

  const regularSemByStudent = new Map<string, number>()
  if (isRegularCycle) {
    for (const { row } of evaluatedCourseUpdates) {
      const s = inferCourseSemester(row.effective_course_code, row.period_name)
      const matchesParity =
        (cycleTerm === 'ODD' && s % 2 === 1) ||
        (cycleTerm === 'EVEN' && s % 2 === 0) ||
        (cycleTerm !== 'ODD' && cycleTerm !== 'EVEN')
      if (matchesParity) {
        const cur = regularSemByStudent.get(row.student_id) ?? 0
        if (s > cur) regularSemByStudent.set(row.student_id, s)
      }
    }
  }

  const byStudent = new Map<
    string,
    {
      registration_id: string
      student_id: string
      program_id: string
      academic_period_id: string | null
      totalCourses: number
      passedCourses: number
      failedCourses: number
      pendingCourses: number
      withheldCourses: number
      creditsRegistered: number
      creditsEarned: number
      totalGradePoints: number
      gradedCredits: number
    }
  >()

  for (const { row, evalOut } of evaluatedCourseUpdates) {
    const agg = byStudent.get(row.student_id) ?? {
      registration_id: row.registration_id,
      student_id: row.student_id,
      program_id: row.program_id,
      academic_period_id: regPeriodMap.get(row.registration_id) ?? null,
      totalCourses: 0,
      passedCourses: 0,
      failedCourses: 0,
      pendingCourses: 0,
      withheldCourses: 0,
      creditsRegistered: 0,
      creditsEarned: 0,
      totalGradePoints: 0,
      gradedCredits: 0,
    }
    const grd = (evalOut.grade_code ?? '').trim().toUpperCase()
    const isNonCredit =
      row.is_online_exempt || grd === 'PP' || grd === 'NP' || grd === 'EX' || Number(row.credits ?? 0) === 0
    const courseSem = inferCourseSemester(row.effective_course_code, row.period_name)
    const regSem = regularSemByStudent.get(row.student_id)
    const countsForRegularSgpa = isRegularCycle && !isNonCredit && (regSem === undefined || courseSem === regSem)

    agg.totalCourses += 1
    if (!isNonCredit) agg.creditsRegistered += row.credits

    if (evalOut.result_status === 'PASS') {
      agg.passedCourses += 1
      if (!isNonCredit) agg.creditsEarned += row.credits
      if (countsForRegularSgpa) {
        agg.gradedCredits += row.credits
        agg.totalGradePoints += row.credits * Number(evalOut.grade_point ?? 0)
      }
    } else if (evalOut.result_status === 'EXEMPT') {
      agg.passedCourses += 1
      if (!isNonCredit) agg.creditsEarned += row.credits
    } else if (
      evalOut.result_status === 'FAIL' ||
      evalOut.result_status === 'ABSENT' ||
      evalOut.result_status === 'MALPRACTICE'
    ) {
      agg.failedCourses += 1
      if (countsForRegularSgpa) {
        agg.gradedCredits += row.credits
      }
    } else if (evalOut.result_status === 'WITHHELD') {
      agg.withheldCourses += 1
    } else {
      agg.pendingCourses += 1
    }
    byStudent.set(row.student_id, agg)
  }

  return Array.from(byStudent.values()).map((a) => {
    const sgpa = isRegularCycle && a.gradedCredits > 0 ? Number((a.totalGradePoints / a.gradedCredits).toFixed(2)) : 0
    let overall: SemesterResultStatus = 'PASS'
    if (a.withheldCourses > 0) overall = 'WITHHELD'
    else if (a.pendingCourses > 0) overall = 'PENDING'
    else if (a.failedCourses > 0) overall = 'FAIL'

    return {
      institution_id: institutionId,
      exam_cycle_id: cycle.id,
      registration_id: a.registration_id,
      student_id: a.student_id,
      program_id: a.program_id,
      academic_period_id: a.academic_period_id,
      total_courses: a.totalCourses,
      passed_courses: a.passedCourses,
      failed_courses: a.failedCourses,
      credits_registered: Number(a.creditsRegistered.toFixed(2)),
      credits_earned: Number(a.creditsEarned.toFixed(2)),
      total_grade_points: Number(a.totalGradePoints.toFixed(2)),
      sgpa,
      overall_status: overall,
      updated_by: updatedBy,
    }
  })
}
