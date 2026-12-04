export type AdmissionStage =
  | 'ENQUIRY'
  | 'PROSPECTUS_ISSUED'
  | 'APPLICATION_SUBMITTED'
  | 'DOCUMENTS_VERIFIED'
  | 'SEAT_APPROVED'
  | 'ADMITTED'
  | 'WAITLISTED'
  | 'REJECTED'
  | 'DROPPED'

export type AdmissionEntryType = 'REGULAR' | 'LATERAL' | 'TRANSFER' | 'PG'
export type AdmissionApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED'
export type AdmissionFeeStatus = 'PENDING' | 'PARTIAL' | 'PAID' | 'WAIVED'
export type AdmissionFeeHead = 'PROSPECTUS' | 'APPLICATION' | 'REGISTRATION' | 'SEAT_BLOCKING' | 'TUITION_ADVANCE'
export type AdmissionPaymentMode = 'CASH' | 'UPI' | 'NEFT_RTGS' | 'CARD' | 'DD_CHEQUE' | 'ONLINE_GATEWAY'

export interface GroupOrganizationInfo {
  id: string
  code: string
  name: string
}

export interface GroupInstitutionOption {
  id: string
  code: string
  name: string
  short_name: string | null
  university_affiliation: string | null
  institution_type: string
}

export interface GroupProgramOption {
  id: string
  institution_id: string
  code: string
  name: string
  program_level: string
}

export interface GroupPeriodOption {
  id: string
  institution_id: string
  code: string
  name: string
  sequence_number: number
}

export interface AdmissionsGroupScope {
  organization: GroupOrganizationInfo | null
  institutions: GroupInstitutionOption[]
  programs: GroupProgramOption[]
  periods: GroupPeriodOption[]
}

export interface AdmissionDocumentsChecklist {
  sslc?: boolean
  puc_or_diploma?: boolean
  tc?: boolean
  migration?: boolean
  allotment_order?: boolean
  caste_income?: boolean
  photos?: boolean
  id_proof?: boolean
}

export interface AdmissionApplicationRow {
  id: string
  organization_id: string | null
  target_institution_id: string
  academic_year: string
  application_no: string
  stage: AdmissionStage
  full_name: string
  phone: string
  email: string | null
  dob: string | null
  gender: string | null
  parent_name: string | null
  parent_phone: string | null
  city: string | null
  state: string | null
  source_channel: string
  counselor_name: string | null
  target_program_id: string | null
  target_program_code: string | null
  entry_type: AdmissionEntryType
  admission_quota: string
  qualifying_exam: string | null
  qualifying_percentage: number | null
  entrance_rank: string | null
  routed_to_role: string
  approval_status: AdmissionApprovalStatus
  approved_by: string | null
  approved_at: string | null
  approval_remarks: string | null
  prospectus_fee_amount: number
  application_fee_amount: number
  fee_paid_amount: number
  fee_payment_status: AdmissionFeeStatus
  documents_checklist: AdmissionDocumentsChecklist
  admitted_student_id: string | null
  admitted_enrollment_id: string | null
  admitted_temp_id: string | null
  admitted_at: string | null
  visit_lane?: 'GREEN_ALLOTTED' | 'BLUE_EXPLORE' | 'AMBER_MANAGEMENT' | null
  counselling_round?: 'ROUND_1' | 'ROUND_2' | 'ROUND_3_EXTENDED' | 'DIRECT' | 'WALK_IN' | null
  preferred_branches?: string[] | null
  queue_token?: string | null
  token_date?: string | null
  token_status?: 'WAITING' | 'CALLED' | 'SERVED' | 'NO_SHOW' | null
  assigned_counter?: string | null
  token_issued_at?: string | null
  token_called_at?: string | null
  token_served_at?: string | null
  remarks: string | null
  created_at: string
  updated_at: string
}

export interface AdmissionFeeReceiptRow {
  id: string
  application_id: string
  organization_id: string | null
  target_institution_id: string
  receipt_no: string
  fee_head: AdmissionFeeHead
  amount: number
  payment_mode: AdmissionPaymentMode
  payment_reference: string | null
  collected_by_name: string | null
  received_at: string
  remarks: string | null
}
