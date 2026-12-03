export type LabSubTab = 'batches' | 'marks' | 'infra'
export type LabType =
  | 'COMPUTER'
  | 'ELECTRONICS'
  | 'CAD'
  | 'WORKSHOP'
  | 'PHYSICS'
  | 'CHEMISTRY'
  | 'CIVIL'
  | 'OTHER'

export const LAB_TYPES: readonly LabType[] = [
  'COMPUTER',
  'ELECTRONICS',
  'CAD',
  'WORKSHOP',
  'PHYSICS',
  'CHEMISTRY',
  'CIVIL',
  'OTHER',
] as const

export interface LabFacilityRow {
  id: string
  academic_unit_id: string | null
  lab_code: string
  lab_name: string
  lab_type: LabType
  block_name: string | null
  floor_label: string | null
  room_number: string | null
  total_stations: number
  working_stations: number
  exam_usable_capacity: number
  software_equipment_tags: string | null
  incharge_staff_id: string | null
  is_active: boolean
  remarks: string | null
}

export interface LabBatchRow {
  id: string
  exam_cycle_id: string
  course_id: string
  course_code: string
  lab_facility_id: string
  batch_code: string
  batch_number: number
  exam_date: string
  session_code: 'FN' | 'AN' | 'CUSTOM'
  start_time: string
  end_time: string
  internal_examiner_id: string | null
  internal_examiner_name: string | null
  external_examiner_name: string | null
  external_examiner_college: string | null
  external_examiner_mobile: string | null
  lab_attender_name: string | null
  max_batch_size: number
  student_count: number
  status: 'DRAFT' | 'PUBLISHED' | 'MARKS_ENTERED' | 'LOCKED'
}

export interface LabBatchStudentRow {
  id: string
  batch_id: string
  student_id: string
  usn: string
  student_name: string
  program_code: string
  section_name: string | null
  registration_category: string
  station_number: number
  attendance_status: 'PRESENT' | 'ABSENT' | 'MALPRACTICE'
  writeup_marks: number | null
  execution_marks: number | null
  viva_marks: number | null
  total_see_marks: number | null
}

export interface LabUnitOption {
  id: string
  code: string
  name: string
}

export interface LabStaffOption {
  id: string
  employee_code: string
  full_name: string
  designation: string
  department_label: string | null
  branch_label: string | null
  unit_code: string | null
  unit_name: string | null
}

export interface LabCourseOption {
  id: string
  course_code: string
  title: string
  default_credits: number
  course_type: string
  unit_code: string | null
  unit_name: string | null
}

export interface LabMarksDraftEntry {
  attendance: 'PRESENT' | 'ABSENT' | 'MALPRACTICE'
  w: string
  e: string
  v: string
}

export interface SaveLabFacilityPayload {
  labCode: string
  labName: string
  labType: LabType
  labUnitId: string
  labBlock: string
  labRoom: string
  totalStations: string
  workingStations: string
  examCap: string
  labTags: string
  labInchargeId: string
}

export interface AutoGenerateBatchesPayload {
  courseId: string
  labId: string
  startDate: string
  sessionsMode: 'BOTH' | 'FN' | 'AN'
  batchSize: string
  skipSunday: boolean
  separateArrear: boolean
}

export interface SaveExaminersPayload {
  batchId: string
  internalExaminerId: string
  externalExaminerName: string
  externalExaminerCollege: string
  externalExaminerMobile: string
  labAttenderName: string
}

export function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null
  return Array.isArray(val) ? (val[0] ?? null) : val
}

export function extractErr(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return String((err as { message: string }).message)
  }
  return fallback
}

export function isPracticalCourse(c: { course_code: string; title: string; course_type?: string | null }): boolean {
  const t = String(c.course_type ?? '').toUpperCase()
  if (['LAB', 'LABORATORY', 'PRACTICAL', 'INTEGRATED', 'IPCC', 'PROJECT'].includes(t)) return true
  if (/\b(LAB|LABORATORY|PRACTICAL|WORKSHOP|CAED|DESIGN LAB)\b/i.test(c.title)) return true
  if (/L\d{2,3}$|CED/i.test(c.course_code)) return true
  return false
}

export function computeLabStudentMarks(draft: LabMarksDraftEntry): {
  writeup_marks: number | null
  execution_marks: number | null
  viva_marks: number | null
  total_see_marks: number
} {
  if (draft.attendance !== 'PRESENT') {
    return {
      writeup_marks: null,
      execution_marks: null,
      viva_marks: null,
      total_see_marks: 0,
    }
  }
  const w = Math.min(10, Math.max(0, parseFloat(draft.w) || 0))
  const e = Math.min(30, Math.max(0, parseFloat(draft.e) || 0))
  const v = Math.min(10, Math.max(0, parseFloat(draft.v) || 0))
  const total = Number((w + e + v).toFixed(2))
  return {
    writeup_marks: draft.w !== '' ? w : null,
    execution_marks: draft.e !== '' ? e : null,
    viva_marks: draft.v !== '' ? v : null,
    total_see_marks: total,
  }
}

export function buildMarksDraftMap(rows: LabBatchStudentRow[]): Record<string, LabMarksDraftEntry> {
  const nextDraft: Record<string, LabMarksDraftEntry> = {}
  for (const r of rows) {
    nextDraft[r.id] = {
      attendance: r.attendance_status,
      w: r.writeup_marks != null ? String(r.writeup_marks) : '',
      e: r.execution_marks != null ? String(r.execution_marks) : '',
      v: r.viva_marks != null ? String(r.viva_marks) : '',
    }
  }
  return nextDraft
}
