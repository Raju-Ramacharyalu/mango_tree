export type CandidateStage =
  | 'APPLIED'
  | 'SHORTLISTED'
  | 'INTERVIEW_ATTENDED'
  | 'DEMO_LECTURE'
  | 'PRINCIPAL_ROUND'
  | 'OFFER_ISSUED'
  | 'JOINED'
  | 'ON_HOLD'
  | 'REJECTED'

export type StaffCategory = 'TEACHING' | 'TECHNICAL_LAB' | 'NON_TEACHING_ADMIN'

export interface HrOrganizationInfo {
  id: string
  code: string
  name: string
}

export interface HrInstitutionOption {
  id: string
  code: string
  name: string
  university_affiliation: string | null
  institution_type: string
}

export interface HrUnitOption {
  id: string
  institution_id: string
  code: string
  name: string
}

export interface HrOpenVacancyOption {
  id: string
  institution_id: string
  academic_year: string
  academic_unit_id: string
  designation: string
  specialization: string
  positions_count: number
  status: string
}

export interface HrGroupScope {
  organization: HrOrganizationInfo | null
  institutions: HrInstitutionOption[]
  units: HrUnitOption[]
  vacancies: HrOpenVacancyOption[]
}

export interface HrCandidateRow {
  id: string
  organization_id: string | null
  target_institution_id: string
  academic_unit_id: string | null
  vacancy_id: string | null
  candidate_code: string
  staff_category: StaffCategory
  designation_applied: string
  full_name: string
  phone: string
  email: string | null
  qualification: string | null
  specialization: string | null
  experience_years: number
  current_organization: string | null
  expected_ctc: number | null
  notice_period_days: number | null
  source_channel: string
  stage: CandidateStage
  interview_date: string | null
  interview_panel: string | null
  interview_score: number | null
  demo_topic: string | null
  demo_score: number | null
  hod_remarks: string | null
  principal_remarks: string | null
  offered_ctc: number | null
  expected_joining_date: string | null
  onboarded_staff_id: string | null
  onboarded_employee_code: string | null
  joined_at: string | null
  remarks: string | null
  created_at: string
  updated_at: string
}
