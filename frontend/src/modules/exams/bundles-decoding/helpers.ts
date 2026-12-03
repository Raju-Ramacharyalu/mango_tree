import type { BundleStatus, CourseResultStatus, ExamBundleScriptItem, ExamScriptBundle } from '@/types/exams'

export const BUNDLE_STATUS_STYLES: Record<BundleStatus, string> = {
  CREATED: 'bg-slate-100 text-slate-700',
  DISPATCHED: 'bg-blue-50 text-blue-700',
  EVALUATED: 'bg-amber-50 text-amber-800',
  DECODED: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  LOCKED: 'bg-purple-50 text-purple-800 border border-purple-200',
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

export function scaleSeeMarks(rawMarks: number | null, seeMax: number, seeScaleTo: number): number | null {
  if (rawMarks === null) return null
  return Number(((rawMarks / Math.max(1, seeMax)) * seeScaleTo).toFixed(2))
}

export function resolveUniqueBundleCode(
  plan: {
    bundle_code: string
    bundle_sequence: number
    effective_course_code: string
    program_code: string
    usn_series_prefix: string | null
  },
  existingCodes: Set<string>
): { code: string; sequence: number } {
  let code = plan.bundle_code
  let sequence = plan.bundle_sequence
  while (existingCodes.has(code)) {
    sequence += 1
    const pad = String(sequence).padStart(2, '0')
    code = plan.usn_series_prefix
      ? `${plan.effective_course_code}-${plan.program_code}-${plan.usn_series_prefix}-B${pad}`
      : `${plan.effective_course_code}-${plan.program_code}-B${pad}`
  }
  return { code, sequence }
}

export function buildDecodedCourseResultRow(params: {
  institutionId: string
  cycleId: string
  bundle: Pick<ExamScriptBundle, 'id' | 'effective_course_code' | 'see_max_marks'>
  script: Pick<
    ExamBundleScriptItem,
    | 'registration_id'
    | 'registration_course_id'
    | 'student_id'
    | 'course_id'
    | 'program_id'
    | 'see_marks_raw'
    | 'see_marks_scaled'
    | 'final_see_marks'
    | 'is_absent'
    | 'is_malpractice'
  >
  credits: number
  defaultCieMax: number
  seeMaxScaled: number
  existingCie?: { cie: number | null; cieMax: number }
  updatedBy: string | null
}): Record<string, unknown> {
  const { institutionId, cycleId, bundle, script, credits, defaultCieMax, seeMaxScaled, existingCie, updatedBy } =
    params
  const rowCieMax = existingCie?.cieMax ?? defaultCieMax
  const effectiveRaw = script.final_see_marks ?? script.see_marks_raw
  const seeVal =
    script.see_marks_scaled !== null
      ? script.see_marks_scaled
      : scaleSeeMarks(effectiveRaw, bundle.see_max_marks, seeMaxScaled)
  const resultStatus: CourseResultStatus = script.is_malpractice
    ? 'MALPRACTICE'
    : script.is_absent
      ? 'ABSENT'
      : 'PENDING'

  return {
    institution_id: institutionId,
    exam_cycle_id: cycleId,
    registration_id: script.registration_id,
    registration_course_id: script.registration_course_id,
    student_id: script.student_id,
    course_id: script.course_id,
    program_id: script.program_id,
    effective_course_code: bundle.effective_course_code,
    credits,
    is_online_exempt: false,
    cie_marks: existingCie?.cie ?? null,
    cie_max_marks: rowCieMax,
    see_marks: seeVal,
    see_max_marks: seeMaxScaled,
    max_total_marks: rowCieMax + seeMaxScaled,
    result_status: resultStatus,
    source_bundle_id: bundle.id,
    updated_by: updatedBy,
  }
}
