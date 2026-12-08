export type RemunerationCategory = 'INVIGILATION' | 'EVALUATION' | 'LAB_EXAM' | 'QP_SETTING' | 'OTHER'

export type RemunerationProgramLevel = 'ALL' | 'UG' | 'PG'
export type RemunerationCycleType = 'ALL' | 'REGULAR' | 'SUPPLEMENTARY' | 'SUMMER' | 'ODE'
export type AllowanceBasis = 'PER_LINE' | 'PER_DAY' | 'PER_VISIT'

export type RemunerationMappingMode =
  | 'AUTO_INVIGILATION'
  | 'AUTO_EVALUATION'
  | 'AUTO_LAB'
  | 'AUTO_BOE_QP'
  | 'MANUAL_ASSIGN'

export type RemunerationPayeeAudience =
  | 'ANY'
  | 'INTERNAL_FACULTY'
  | 'INTERNAL_NON_TEACHING'
  | 'INTERNAL_ALL'
  | 'EXTERNAL'

export type PayeeDirectoryGroup =
  | 'INTERNAL_FACULTY'
  | 'INTERNAL_NON_TEACHING'
  | 'INTERNAL_OTHER'
  | 'EXTERNAL'

export type RemunerationBillStatus =
  | 'DRAFT'
  | 'COE_VERIFIED'
  | 'FINANCE_APPROVED'
  | 'PAID'
  | 'ON_HOLD'
  | 'CANCELLED'

export type RemunerationPayeeType = 'INTERNAL' | 'EXTERNAL'

export interface RemunerationRateRow {
  id: string
  institution_id: string
  duty_category: RemunerationCategory
  rate_code: string
  label: string
  unit_label: string
  program_level: RemunerationProgramLevel
  cycle_type: RemunerationCycleType
  default_rate: number
  min_amount: number
  max_amount: number | null
  ta_da_allowance: number
  allowance_basis: AllowanceBasis
  mapping_mode: RemunerationMappingMode
  payee_audience: RemunerationPayeeAudience
  is_system: boolean
  is_active: boolean
}

export interface RemunerationPayeeRow {
  id: string
  institution_id: string
  payee_group: PayeeDirectoryGroup
  staff_profile_id: string | null
  payee_key: string
  payee_code: string | null
  full_name: string
  designation: string | null
  department_or_college: string | null
  phone: string | null
  email: string | null
  bank_name: string | null
  bank_account_no: string | null
  bank_ifsc: string | null
  pan_number: string | null
  is_active: boolean
  remarks: string | null
  created_at: string
  updated_at: string
}

export interface StaffDirectoryLiteRow {
  id: string
  employee_code: string
  full_name: string
  designation: string
  department_label: string | null
  branch_label: string | null
  phone: string | null
  email: string | null
  is_evaluator: boolean
}

export interface RemunerationBillRow {
  id: string
  institution_id: string
  exam_cycle_id: string
  bill_number: string
  payee_type: RemunerationPayeeType
  staff_profile_id: string | null
  payee_key: string
  payee_code: string | null
  payee_name: string
  designation: string | null
  department_or_college: string | null
  phone: string | null
  email: string | null
  bank_name: string | null
  bank_account_no: string | null
  bank_ifsc: string | null
  pan_number: string | null
  gross_amount: number
  allowance_amount: number
  deduction_amount: number
  net_payable: number
  status: RemunerationBillStatus
  verified_at: string | null
  approved_at: string | null
  paid_at: string | null
  payment_mode: string | null
  payment_reference: string | null
  settlement_batch_code?: string | null
  remarks: string | null
  created_at: string
  updated_at: string
}

export interface RemunerationBillItemRow {
  id: string
  bill_id: string
  institution_id: string
  exam_cycle_id: string
  duty_category: RemunerationCategory
  rate_code: string
  description: string
  duty_date: string | null
  quantity: number
  unit_rate: number
  allowance_amount: number
  line_total: number
  source_table: string | null
  source_ref_id: string | null
  created_at: string
}
