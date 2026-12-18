export type CourseSlotType =
  | 'CORE'
  | 'LAB'
  | 'INTEGRATED'
  | 'PROJECT'
  | 'PE'
  | 'OE'
  | 'SPEC_ELECTIVE'
  | 'AUDIT'
  | 'EQUIVALENCE'

export interface CourseSlotMeta {
  code: CourseSlotType
  label: string
  shortLabel: string
  group: 'Standard' | 'Elective & Track' | 'Special Courses'
  isSpecial: boolean
  isElective: boolean
  badgeCls: string
}

export const COURSE_SLOT_TYPES: CourseSlotMeta[] = [
  { code: 'CORE', label: 'Core Theory', shortLabel: 'Core', group: 'Standard', isSpecial: false, isElective: false, badgeCls: 'bg-slate-100 text-slate-700 border-slate-200' },
  { code: 'LAB', label: 'Laboratory / Practical', shortLabel: 'Lab', group: 'Standard', isSpecial: false, isElective: false, badgeCls: 'bg-cyan-50 text-cyan-800 border-cyan-200' },
  { code: 'INTEGRATED', label: 'Integrated (Theory + Lab)', shortLabel: 'Integrated', group: 'Standard', isSpecial: false, isElective: false, badgeCls: 'bg-sky-50 text-sky-800 border-sky-200' },
  { code: 'PROJECT', label: 'Project / Seminar / Internship', shortLabel: 'Project', group: 'Standard', isSpecial: false, isElective: false, badgeCls: 'bg-teal-50 text-teal-800 border-teal-200' },
  { code: 'PE', label: 'Professional Elective (PE)', shortLabel: 'PE', group: 'Elective & Track', isSpecial: false, isElective: true, badgeCls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  { code: 'OE', label: 'Open Elective (OE — Cross-Dept)', shortLabel: 'OE', group: 'Elective & Track', isSpecial: false, isElective: true, badgeCls: 'bg-violet-50 text-violet-800 border-violet-200' },
  { code: 'SPEC_ELECTIVE', label: 'Specialization Elective (PG / Track)', shortLabel: 'Spec Elective', group: 'Elective & Track', isSpecial: false, isElective: true, badgeCls: 'bg-fuchsia-50 text-fuchsia-800 border-fuchsia-200' },
  { code: 'AUDIT', label: 'Special: Audit Course (Non-Credit)', shortLabel: 'Special · Audit', group: 'Special Courses', isSpecial: true, isElective: false, badgeCls: 'bg-amber-50 text-amber-900 border-amber-300' },
  { code: 'EQUIVALENCE', label: 'Special: Equivalence / Bridge Course', shortLabel: 'Special · Equivalence', group: 'Special Courses', isSpecial: true, isElective: false, badgeCls: 'bg-rose-50 text-rose-900 border-rose-300' },
]

export const COURSE_SLOT_MAP = new Map<CourseSlotType, CourseSlotMeta>(
  COURSE_SLOT_TYPES.map((s) => [s.code, s])
)

export function isSpecialCourseSlot(slot: string | null | undefined): boolean {
  const s = String(slot ?? '').trim().toUpperCase()
  return s === 'AUDIT' || s === 'EQUIVALENCE'
}

export function inferSlotFromCategoryCode(categoryCode: string | null | undefined): CourseSlotType {
  const code = String(categoryCode ?? '').trim().toUpperCase()
  if (code === 'AUDIT' || code === 'NON_CREDIT' || code === 'NC') return 'AUDIT'
  if (code === 'EQUIVALENCE' || code === 'BRIDGE' || code === 'TRANSITORY') return 'EQUIVALENCE'
  if (code === 'OE' || code === 'OPEN_ELECTIVE') return 'OE'
  if (code === 'PE' || code === 'PROF_ELECTIVE' || code === 'ELECTIVE') return 'PE'
  if (code === 'SPEC_ELECTIVE' || code === 'SPECIALIZATION') return 'SPEC_ELECTIVE'
  if (code === 'LAB' || code === 'LABORATORY' || code === 'PRACTICAL') return 'LAB'
  if (code === 'INTEGRATED' || code === 'IPCC') return 'INTEGRATED'
  if (code === 'PROJECT' || code === 'INTERNSHIP' || code === 'SEMINAR') return 'PROJECT'
  return 'CORE'
}

export interface ElectiveScopeRow {
  home_academic_unit_id: string | null
  offering_academic_unit_id: string | null
  course_slot_type: string
}

export function filterRegistrationsByDeptView<T extends ElectiveScopeRow>(
  rows: T[],
  viewMode: 'HOME_DEPT' | 'OFFERING_DEPT' | 'ALL',
  scopedUnitIds: string[] | null | undefined
): T[] {
  if (viewMode === 'ALL' || !scopedUnitIds || scopedUnitIds.length === 0) return rows
  const unitSet = new Set(scopedUnitIds)
  if (viewMode === 'HOME_DEPT') {
    return rows.filter((r) => r.home_academic_unit_id !== null && unitSet.has(r.home_academic_unit_id))
  }
  return rows.filter((r) => r.offering_academic_unit_id !== null && unitSet.has(r.offering_academic_unit_id))
}

export function isCrossDepartmentRegistration(row: ElectiveScopeRow): boolean {
  return Boolean(
    row.home_academic_unit_id &&
      row.offering_academic_unit_id &&
      row.home_academic_unit_id !== row.offering_academic_unit_id
  )
}
