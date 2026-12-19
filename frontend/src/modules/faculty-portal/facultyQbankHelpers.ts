import type { FacultySectionAllocationItem } from '@/types/facultyPortal'
import type { CourseSchemeMapping, SchemeMatrixEntry } from '@/services/schemeContext'
import type { QuestionBankItem, QuestionStatus } from '@/modules/qp-vault/jitQpEngine'

export interface FacultyCourseOption {
  course_id: string
  course_code: string
  course_title: string
  course_type: string
  academic_unit_id: string | null
  semester_number: number
  program_codes: string[]
  section_labels: string[]
}

export interface FacultyContributionSummary {
  total: number
  draft: number
  submitted: number
  approved: number
  rejected: number
  retired: number
}

export function dedupeFacultyCourses(allocations: FacultySectionAllocationItem[]): FacultyCourseOption[] {
  const byCourse = new Map<string, FacultyCourseOption>()
  for (const a of allocations) {
    const existing = byCourse.get(a.course_id)
    const secLabel = `${a.program_code} S${a.semester_number}-${a.section_name}`
    if (!existing) {
      byCourse.set(a.course_id, {
        course_id: a.course_id,
        course_code: a.course_code,
        course_title: a.course_title,
        course_type: a.course_type,
        academic_unit_id: a.academic_unit_id ?? null,
        semester_number: a.semester_number,
        program_codes: [a.program_code],
        section_labels: [secLabel],
      })
    } else {
      if (!existing.program_codes.includes(a.program_code)) {
        existing.program_codes.push(a.program_code)
      }
      if (!existing.section_labels.includes(secLabel)) {
        existing.section_labels.push(secLabel)
      }
    }
  }
  return Array.from(byCourse.values()).sort((a, b) => a.course_code.localeCompare(b.course_code))
}

export function resolveFacultyCourseSchemeYear(params: {
  courseId: string
  semesterNumber: number
  courseSchemeMappings?: Map<string, CourseSchemeMapping[]>
  schemeMatrix?: SchemeMatrixEntry[]
  fallbackYear?: number
}): number {
  const { courseId, semesterNumber, courseSchemeMappings, schemeMatrix = [], fallbackYear = 25 } = params
  const mapped = courseSchemeMappings?.get(courseId)
  if (mapped && mapped.length > 0) {
    const exactSem = mapped.find((m) => Number(m.semester_number) === Number(semesterNumber))
    if (exactSem?.scheme_year) return Number(exactSem.scheme_year)
    const latest = [...mapped].sort((a, b) => Number(b.scheme_year) - Number(a.scheme_year))[0]
    if (latest?.scheme_year) return Number(latest.scheme_year)
  }
  const matrixHit = schemeMatrix.find((row) => Number(row.semester_number) === Number(semesterNumber))
  if (matrixHit?.scheme_year) return Number(matrixHit.scheme_year)
  return schemeMatrix[0]?.scheme_year ? Number(schemeMatrix[0].scheme_year) : fallbackYear
}

export function canFacultyEditQuestion(status: QuestionStatus): boolean {
  return status === 'DRAFT' || status === 'SUBMITTED' || status === 'REJECTED'
}

export function summarizeFacultyContributions(
  items: Pick<QuestionBankItem, 'status'>[]
): FacultyContributionSummary {
  const summary: FacultyContributionSummary = {
    total: items.length,
    draft: 0,
    submitted: 0,
    approved: 0,
    rejected: 0,
    retired: 0,
  }
  for (const item of items) {
    if (item.status === 'DRAFT') summary.draft += 1
    else if (item.status === 'SUBMITTED') summary.submitted += 1
    else if (item.status === 'BOE_APPROVED') summary.approved += 1
    else if (item.status === 'REJECTED') summary.rejected += 1
    else if (item.status === 'RETIRED') summary.retired += 1
  }
  return summary
}
