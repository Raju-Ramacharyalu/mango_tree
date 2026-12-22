import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'

export interface ClassificationBand {
  code: string
  label: string
  min_percentage: number
}

export interface InstitutionAcademicPolicy {
  affiliation_line: string
  address_lines: string
  website_domain: string
  support_email: string
  min_attendance_pct: number
  condonation_attendance_pct: number
  ug_see_min_marks: number
  ug_total_min_marks: number
  pg_see_min_marks: number
  pg_total_min_marks: number
  see_scaling_divisor: number
  see_scaling_rounding: 'CEIL' | 'ROUND' | 'FLOOR'
  non_credit_grades: string[]
  first_year_semesters: number[]
  classification_bands: ClassificationBand[]
  course_reg_undertaking_clauses: string[]
  available_academic_years?: string[]
  active_academic_year?: string
  active_term?: 'ODD' | 'EVEN'
  active_term_updated_at?: string
}

export const GENERIC_DEFAULT_POLICY: InstitutionAcademicPolicy = {
  affiliation_line: 'Autonomous / Affiliated Higher Education Institution',
  address_lines: '',
  website_domain: '',
  support_email: '',
  min_attendance_pct: 85,
  condonation_attendance_pct: 75,
  ug_see_min_marks: 18,
  ug_total_min_marks: 40,
  pg_see_min_marks: 20,
  pg_total_min_marks: 50,
  see_scaling_divisor: 2,
  see_scaling_rounding: 'CEIL',
  non_credit_grades: ['PP', 'NP', 'EX'],
  first_year_semesters: [1, 2],
  classification_bands: [
    { code: 'FCD', label: 'First Class with Distinction', min_percentage: 70 },
    { code: 'FC', label: 'First Class', min_percentage: 60 },
    { code: 'SC', label: 'Second Class', min_percentage: 50 },
    { code: 'PASS', label: 'Pass Class', min_percentage: 40 },
  ],
  course_reg_undertaking_clauses: [
    'I will strictly follow the academic and examination regulations of {{institution_name}}.',
    'I have paid the prescribed tuition fees and examination fees for the current semester.',
    'I am aware that I must maintain a minimum of {{min_attendance_pct}}% attendance to appear for SEE.',
    'I have verified that my selected credits align with the applicable academic regulations.',
  ],
}

export function getCurrentDefaultAcademicYear(refDate = new Date()): string {
  const year = refDate.getFullYear()
  const startYear = refDate.getMonth() >= 5 ? year : year - 1
  return `${startYear}-${String(startYear + 1).slice(-2)}`
}

export function buildDynamicAcademicYears(activeAy?: string | null, extraYears: string[] = []): string[] {
  const now = new Date()
  const baseStart = now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1
  const set = new Set<string>()
  for (let offset = 1; offset >= -3; offset--) {
    const sy = baseStart + offset
    set.add(`${sy}-${String(sy + 1).slice(-2)}`)
  }
  for (const y of extraYears) {
    if (y && y.trim()) set.add(y.trim())
  }
  if (activeAy && activeAy.trim()) set.add(activeAy.trim())
  return Array.from(set).sort((a, b) => b.localeCompare(a))
}

export function renderPolicyClause(
  template: string,
  vars: { institutionName: string; minAttendancePct: number; condonationPct: number }
): string {
  return template
    .replace(/\{\{\s*institution_name\s*\}\}/gi, vars.institutionName)
    .replace(/\{\{\s*min_attendance_pct\s*\}\}/gi, String(vars.minAttendancePct))
    .replace(/\{\{\s*condonation_attendance_pct\s*\}\}/gi, String(vars.condonationPct))
}

export async function fetchInstitutionAcademicPolicy(
  institutionId: string
): Promise<InstitutionAcademicPolicy> {
  const { data, error } = await supabase.rpc('get_institution_academic_policy', {
    p_institution_id: institutionId,
  })
  if (error || !data || typeof data !== 'object') {
    return { ...GENERIC_DEFAULT_POLICY }
  }
  const raw = data as Partial<InstitutionAcademicPolicy>
  const cleanAy = typeof raw.active_academic_year === 'string' && raw.active_academic_year.trim()
    ? raw.active_academic_year.trim()
    : undefined
  const cleanTerm = raw.active_term === 'ODD' || raw.active_term === 'EVEN' ? raw.active_term : undefined
  const cleanUpdatedAt = typeof raw.active_term_updated_at === 'string' && raw.active_term_updated_at.trim()
    ? raw.active_term_updated_at.trim()
    : undefined

  return {
    ...GENERIC_DEFAULT_POLICY,
    ...raw,
    active_academic_year: cleanAy,
    active_term: cleanTerm,
    active_term_updated_at: cleanUpdatedAt,
    non_credit_grades:
      Array.isArray(raw.non_credit_grades) && raw.non_credit_grades.length > 0
        ? raw.non_credit_grades
        : GENERIC_DEFAULT_POLICY.non_credit_grades,
    first_year_semesters:
      Array.isArray(raw.first_year_semesters) && raw.first_year_semesters.length > 0
        ? raw.first_year_semesters
        : GENERIC_DEFAULT_POLICY.first_year_semesters,
    classification_bands:
      Array.isArray(raw.classification_bands) && raw.classification_bands.length > 0
        ? raw.classification_bands
        : GENERIC_DEFAULT_POLICY.classification_bands,
    course_reg_undertaking_clauses:
      Array.isArray(raw.course_reg_undertaking_clauses) && raw.course_reg_undertaking_clauses.length > 0
        ? raw.course_reg_undertaking_clauses
        : GENERIC_DEFAULT_POLICY.course_reg_undertaking_clauses,
  }
}

export async function saveInstitutionAcademicPolicy(
  institutionId: string,
  policy: Partial<InstitutionAcademicPolicy>
): Promise<InstitutionAcademicPolicy> {
  const { data, error } = await supabase.rpc('save_institution_academic_policy', {
    p_institution_id: institutionId,
    p_policy: policy,
  })
  if (error) throw error
  return { ...GENERIC_DEFAULT_POLICY, ...(data as Partial<InstitutionAcademicPolicy>) }
}

export function useInstitutionPolicy(institutionId: string | null | undefined) {
  return useQuery<InstitutionAcademicPolicy>({
    queryKey: ['institution_academic_policy', institutionId],
    enabled: Boolean(institutionId),
    staleTime: 120_000,
    placeholderData: GENERIC_DEFAULT_POLICY,
    queryFn: () => fetchInstitutionAcademicPolicy(institutionId!),
  })
}
