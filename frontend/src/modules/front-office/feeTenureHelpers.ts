export type FeeTenurePlanType = 'ANNUAL_1' | 'TWO_TERM' | 'THREE_TERM' | 'CUSTOM'

export type FeeInstallmentStatus = 'UNPAID' | 'PARTIAL' | 'PAID' | 'DEFERRED' | 'WAIVED'

export type SubsidyAccountingMode = 'COLLEGE_OFFSET' | 'STUDENT_DBT'

export type SubsidyStatus = 'APPLIED' | 'VERIFIED_BY_COLLEGE' | 'SANCTIONED' | 'CREDITED' | 'REJECTED'

export type EducationLoanStatus =
  | 'APPLIED'
  | 'SANCTIONED_AWAITING_DISBURSEMENT'
  | 'PARTIALLY_DISBURSED'
  | 'DISBURSED'
  | 'REJECTED'

export interface StudentFeeInstallmentRow {
  id: string
  allocation_id: string
  installment_no: number
  label: string
  due_date: string
  due_amount: number
  paid_amount: number
  late_fee_amount: number
  grace_days: number
  status: FeeInstallmentStatus
  payment_channel: string | null
  payment_reference: string | null
  paid_at: string | null
  submitted_by_student: boolean
  remarks: string | null
}

export interface StudentFeeSubsidyRow {
  id: string
  allocation_id: string
  scheme_name: string
  accounting_mode: SubsidyAccountingMode
  application_ref: string | null
  claimed_amount: number
  sanctioned_amount: number
  disbursed_amount: number
  status: SubsidyStatus
  deferred_until: string | null
  utr_reference: string | null
  submitted_by_student: boolean
  remarks: string | null
}

export interface StudentEducationLoanRow {
  id: string
  allocation_id: string
  bank_name: string
  branch_name: string | null
  loan_account_ref: string | null
  sanctioned_amount: number
  disbursed_amount: number
  expected_disbursement_date: string | null
  status: EducationLoanStatus
  utr_reference: string | null
  disbursed_at: string | null
  submitted_by_student: boolean
  remarks: string | null
}

export interface InstallmentDraft {
  installment_no: number
  label: string
  due_date: string
  due_amount: number
}

export const TENURE_PLAN_OPTIONS: ReadonlyArray<{
  id: FeeTenurePlanType
  label: string
  hint: string
}> = [
  { id: 'ANNUAL_1', label: '1 Term (Full Annual)', hint: '100% payable at commencement' },
  { id: 'TWO_TERM', label: '2 Terms (Semester-Wise 60% / 40%)', hint: '60% Odd Sem + 40% Even Sem' },
  { id: 'THREE_TERM', label: '3 Terms (40% / 30% / 30%)', hint: '40% Term 1 + 30% Term 2 + 30% Term 3' },
  { id: 'CUSTOM', label: 'Custom Specific Amounts', hint: 'Specify exact Rupee amounts & due dates per installment' },
]

export const SUBSIDY_SCHEME_PRESETS = [
  'SSP Post-Matric Scholarship (SC/ST)',
  'SSP Post-Matric Scholarship (OBC / 2A / 3B)',
  'Vidyasiri Food & Accommodation / Fee Assist',
  'SNQ (Supernumerary Quota Tuition Waiver)',
  'NSP Central Sector / Minority Scholarship',
  'Institutional Merit / Sports Waiver',
]

function addDaysIso(baseIso: string, days: number): string {
  const dt = new Date(`${baseIso}T00:00:00Z`)
  if (Number.isNaN(dt.getTime())) return baseIso
  dt.setUTCDate(dt.getUTCDate() + days)
  return dt.toISOString().slice(0, 10)
}

export function generateTenureSchedule(params: {
  targetAmount: number
  planType: FeeTenurePlanType
  firstDueDateIso: string
}): InstallmentDraft[] {
  const total = Math.max(0, Number(params.targetAmount) || 0)
  const start = params.firstDueDateIso || new Date().toISOString().slice(0, 10)

  if (params.planType === 'ANNUAL_1') {
    return [{ installment_no: 1, label: 'Annual Fee (Full Term)', due_date: start, due_amount: Number(total.toFixed(2)) }]
  }

  if (params.planType === 'TWO_TERM') {
    const t1 = Math.round(total * 0.6)
    const t2 = Number((total - t1).toFixed(2))
    return [
      { installment_no: 1, label: 'Term 1 (Odd Semester — 60%)', due_date: start, due_amount: t1 },
      { installment_no: 2, label: 'Term 2 (Even Semester — 40%)', due_date: addDaysIso(start, 150), due_amount: t2 },
    ]
  }

  if (params.planType === 'THREE_TERM') {
    const t1 = Math.round(total * 0.4)
    const t2 = Math.round(total * 0.3)
    const t3 = Number((total - t1 - t2).toFixed(2))
    return [
      { installment_no: 1, label: 'Term 1 (Commencement — 40%)', due_date: start, due_amount: t1 },
      { installment_no: 2, label: 'Term 2 (Mid-Year — 30%)', due_date: addDaysIso(start, 90), due_amount: t2 },
      { installment_no: 3, label: 'Term 3 (Pre-Final — 30%)', due_date: addDaysIso(start, 180), due_amount: t3 },
    ]
  }

  const half = Math.round(total / 2)
  return [
    { installment_no: 1, label: 'Custom Installment 1', due_date: start, due_amount: half },
    { installment_no: 2, label: 'Custom Installment 2', due_date: addDaysIso(start, 90), due_amount: Number((total - half).toFixed(2)) },
  ]
}

export function computeLayeredFeeSummary(params: {
  grossAmount: number
  concessionAmount: number
  amountPaid: number
  installments: Array<Pick<StudentFeeInstallmentRow, 'due_date' | 'due_amount' | 'paid_amount' | 'status' | 'grace_days'>>
  subsidies: Array<Pick<StudentFeeSubsidyRow, 'accounting_mode' | 'sanctioned_amount' | 'disbursed_amount' | 'status' | 'deferred_until'>>
  loans: Array<Pick<StudentEducationLoanRow, 'sanctioned_amount' | 'disbursed_amount' | 'status' | 'expected_disbursement_date'>>
  todayIso: string
}): {
  grossDemand: number
  concession: number
  collegeSubsidyOffset: number
  govtReceivablePending: number
  loanSanctionedTotal: number
  loanAwaitingShield: number
  loanDisbursedTotal: number
  studentSelfPayable: number
  totalBalanceDue: number
  currentlyDueNow: number
  hasActiveDeferralShield: boolean
  hallTicketFeeClear: boolean
} {
  const grossDemand = Math.max(0, Number(params.grossAmount) || 0)
  const concession = Math.max(0, Number(params.concessionAmount) || 0)
  const netAfterConcession = Math.max(0, grossDemand - concession)
  const paid = Math.max(0, Number(params.amountPaid) || 0)

  let collegeSubsidyOffset = 0
  let govtReceivablePending = 0
  let hasActiveDbtDeferral = false

  for (const s of params.subsidies) {
    if (s.status === 'REJECTED') continue
    if (s.accounting_mode === 'COLLEGE_OFFSET' && (s.status === 'SANCTIONED' || s.status === 'CREDITED')) {
      const sanc = Math.max(0, Number(s.sanctioned_amount) || 0)
      const disb = Math.max(0, Number(s.disbursed_amount) || 0)
      collegeSubsidyOffset += Math.max(sanc, disb)
      if (s.status === 'SANCTIONED') {
        govtReceivablePending += Math.max(0, sanc - disb)
      }
    } else if (
      s.accounting_mode === 'STUDENT_DBT' &&
      (s.status === 'VERIFIED_BY_COLLEGE' || s.status === 'SANCTIONED') &&
      s.deferred_until &&
      s.deferred_until >= params.todayIso
    ) {
      hasActiveDbtDeferral = true
    }
  }

  let loanSanctionedTotal = 0
  let loanDisbursedTotal = 0
  let loanAwaitingShield = 0

  for (const l of params.loans) {
    if (l.status === 'REJECTED') continue
    const sanc = Math.max(0, Number(l.sanctioned_amount) || 0)
    const disb = Math.max(0, Number(l.disbursed_amount) || 0)
    if (l.status === 'SANCTIONED_AWAITING_DISBURSEMENT' || l.status === 'PARTIALLY_DISBURSED' || l.status === 'DISBURSED') {
      loanSanctionedTotal += sanc
      loanDisbursedTotal += disb
      const awaiting = Math.max(0, sanc - disb)
      const withinGrace = !l.expected_disbursement_date || l.expected_disbursement_date >= params.todayIso
      if (awaiting > 0 && withinGrace) {
        loanAwaitingShield += awaiting
      }
    }
  }

  const studentSelfPayable = Math.max(0, Number((netAfterConcession - collegeSubsidyOffset - loanSanctionedTotal).toFixed(2)))
  const totalBalanceDue = Math.max(0, Number((netAfterConcession - paid).toFixed(2)))

  let rawInstallmentDueNow = 0
  if (params.installments.length > 0) {
    for (const inst of params.installments) {
      if (inst.status === 'PAID' || inst.status === 'WAIVED' || inst.status === 'DEFERRED') continue
      if (inst.due_date <= params.todayIso) {
        rawInstallmentDueNow += Math.max(0, Number(inst.due_amount || 0) - Number(inst.paid_amount || 0))
      }
    }
  } else {
    rawInstallmentDueNow = totalBalanceDue
  }

  const protectedAmount = govtReceivablePending + loanAwaitingShield
  const effectiveDueNow = hasActiveDbtDeferral
    ? 0
    : Math.max(0, Number((Math.min(rawInstallmentDueNow, totalBalanceDue) - protectedAmount).toFixed(2)))

  return {
    grossDemand: Number(grossDemand.toFixed(2)),
    concession: Number(concession.toFixed(2)),
    collegeSubsidyOffset: Number(collegeSubsidyOffset.toFixed(2)),
    govtReceivablePending: Number(govtReceivablePending.toFixed(2)),
    loanSanctionedTotal: Number(loanSanctionedTotal.toFixed(2)),
    loanAwaitingShield: Number(loanAwaitingShield.toFixed(2)),
    loanDisbursedTotal: Number(loanDisbursedTotal.toFixed(2)),
    studentSelfPayable,
    totalBalanceDue,
    currentlyDueNow: effectiveDueNow,
    hasActiveDeferralShield: protectedAmount > 0 || hasActiveDbtDeferral,
    hallTicketFeeClear: effectiveDueNow <= 0,
  }
}

export function validateCustomInstallmentSum(
  installments: InstallmentDraft[],
  expectedTotal: number
): { valid: boolean; sum: number; diff: number } {
  const sum = Number(installments.reduce((s, r) => s + Math.max(0, Number(r.due_amount) || 0), 0).toFixed(2))
  const diff = Number((sum - expectedTotal).toFixed(2))
  return { valid: Math.abs(diff) <= 1, sum, diff }
}
