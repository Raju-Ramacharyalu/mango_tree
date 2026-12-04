export type RemunerationCategory = 'INVIGILATION' | 'EVALUATION' | 'LAB_EXAM' | 'QP_SETTING' | 'OTHER'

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
  default_rate: number
  ta_da_allowance: number
  is_active: boolean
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
  quantity: number
  unit_rate: number
  allowance_amount: number
  line_total: number
  source_table: string | null
  source_ref_id: string | null
  created_at: string
}
