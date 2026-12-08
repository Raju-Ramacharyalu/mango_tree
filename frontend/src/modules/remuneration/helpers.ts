import type {
  PayeeDirectoryGroup,
  RemunerationBillRow,
  RemunerationBillStatus,
  RemunerationCategory,
  RemunerationPayeeAudience,
} from './types'

export const BILL_STATUS_META: Record<RemunerationBillStatus, { label: string; cls: string }> = {
  DRAFT: { label: 'Draft (COE)', cls: 'bg-slate-100 text-slate-700' },
  COE_VERIFIED: { label: 'COE Verified', cls: 'bg-blue-50 text-blue-800 border border-blue-200' },
  FINANCE_APPROVED: { label: 'Finance Approved', cls: 'bg-amber-50 text-amber-900 border border-amber-200' },
  PAID: { label: 'Paid', cls: 'bg-emerald-50 text-emerald-800 border border-emerald-200' },
  ON_HOLD: { label: 'On Hold', cls: 'bg-orange-50 text-orange-800' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-red-50 text-red-700' },
}

export const AUDIENCE_LABELS: Record<RemunerationPayeeAudience, string> = {
  ANY: 'Any (Internal / External)',
  INTERNAL_FACULTY: 'Internal Faculty',
  INTERNAL_NON_TEACHING: 'Non-Teaching / Others',
  INTERNAL_ALL: 'All Internal Staff',
  EXTERNAL: 'External Examiners',
}

export function classifyStaffGroup(designation: string | null | undefined, isEvaluator: boolean): PayeeDirectoryGroup {
  const d = (designation ?? '').toLowerCase()
  if (
    d.includes('prof') ||
    d.includes('lecturer') ||
    d.includes('hod') ||
    d.includes('dean') ||
    d.includes('principal') ||
    d.includes('faculty') ||
    isEvaluator
  ) {
    return 'INTERNAL_FACULTY'
  }
  return 'INTERNAL_NON_TEACHING'
}

export function defaultTabForAudience(
  audience: RemunerationPayeeAudience | null | undefined
): 'FACULTY' | 'NON_TEACHING' | 'EXTERNAL' {
  if (audience === 'EXTERNAL') return 'EXTERNAL'
  if (audience === 'INTERNAL_NON_TEACHING') return 'NON_TEACHING'
  return 'FACULTY'
}

export function buildPayeeKey(params: {
  payeeGroup: PayeeDirectoryGroup
  staffProfileId?: string | null
  fullName: string
  phone?: string | null
}): string {
  if (params.staffProfileId) return `STAFF:${params.staffProfileId}`
  const name = params.fullName.trim().toUpperCase().replace(/\s+/g, ' ')
  const phone = (params.phone ?? '').replace(/[^0-9]/g, '')
  if (params.payeeGroup === 'EXTERNAL') {
    return `EXT:${name}:${phone}`
  }
  return `INT_OTHER:${name}:${phone}`
}

export function computeDutyLineTotal(params: {
  quantity: number
  unitRate: number
  minAmount?: number | null
  maxAmount?: number | null
  allowanceAmount?: number | null
}): {
  baseAmount: number
  effectivePay: number
  allowance: number
  lineTotal: number
  minApplied: boolean
  maxApplied: boolean
} {
  const qty = Math.max(0, Number(params.quantity) || 0)
  const rate = Math.max(0, Number(params.unitRate) || 0)
  const floor = Math.max(0, Number(params.minAmount) || 0)
  const cap =
    params.maxAmount !== null && params.maxAmount !== undefined && String(params.maxAmount) !== ''
      ? Math.max(0, Number(params.maxAmount))
      : null
  const allowance = Math.max(0, Number(params.allowanceAmount) || 0)

  const baseAmount = Number((qty * rate).toFixed(2))
  let effectivePay = baseAmount
  let minApplied = false
  let maxApplied = false

  if (floor > 0 && effectivePay < floor) {
    effectivePay = floor
    minApplied = true
  }
  if (cap !== null && cap > 0 && effectivePay > cap) {
    effectivePay = cap
    maxApplied = true
  }

  return {
    baseAmount,
    effectivePay: Number(effectivePay.toFixed(2)),
    allowance: Number(allowance.toFixed(2)),
    lineTotal: Number((effectivePay + allowance).toFixed(2)),
    minApplied,
    maxApplied,
  }
}

export function buildCustomRateCode(category: RemunerationCategory, label: string): string {
  const catPrefix = category.replace(/[^A-Z]/g, '').slice(0, 6) || 'CUSTOM'
  const slug = label
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20)
  return `CUST_${catPrefix}_${slug || 'HEAD'}`
}

export function computeNetPayable(gross: number, allowance: number, deduction: number): number {
  const g = Math.max(0, Number(gross) || 0)
  const a = Math.max(0, Number(allowance) || 0)
  const d = Math.max(0, Number(deduction) || 0)
  return Number(Math.max(0, g + a - d).toFixed(2))
}

export function summarizeRemunerationBills(bills: RemunerationBillRow[]): {
  totalBills: number
  draftCount: number
  verifiedCount: number
  approvedCount: number
  paidCount: number
  totalPayable: number
  totalPaid: number
  pendingPayout: number
} {
  let draftCount = 0
  let verifiedCount = 0
  let approvedCount = 0
  let paidCount = 0
  let totalPayable = 0
  let totalPaid = 0
  let pendingPayout = 0

  for (const b of bills) {
    if (b.status === 'CANCELLED') continue
    const net = Number(b.net_payable || 0)
    totalPayable += net
    if (b.status === 'DRAFT') {
      draftCount += 1
      pendingPayout += net
    } else if (b.status === 'COE_VERIFIED') {
      verifiedCount += 1
      pendingPayout += net
    } else if (b.status === 'FINANCE_APPROVED') {
      approvedCount += 1
      pendingPayout += net
    } else if (b.status === 'PAID') {
      paidCount += 1
      totalPaid += net
    } else if (b.status === 'ON_HOLD') {
      pendingPayout += net
    }
  }

  return {
    totalBills: bills.filter((b) => b.status !== 'CANCELLED').length,
    draftCount,
    verifiedCount,
    approvedCount,
    paidCount,
    totalPayable: Number(totalPayable.toFixed(2)),
    totalPaid: Number(totalPaid.toFixed(2)),
    pendingPayout: Number(pendingPayout.toFixed(2)),
  }
}

export function buildNeftPayoutCsv(bills: RemunerationBillRow[], cycleCode: string): string {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const header =
    'Bill_No,Cycle,Payee_Type,Staff_Code,Payee_Name,Designation,Dept_Or_College,Bank_Name,Account_No,IFSC,PAN,Gross_INR,Allowance_INR,Deduction_INR,Net_Payable_INR,Status,Payment_Ref'
  const rows = bills
    .filter((b) => b.status !== 'CANCELLED')
    .map((b) =>
      [
        esc(b.bill_number),
        esc(cycleCode),
        esc(b.payee_type),
        esc(b.payee_code ?? ''),
        esc(b.payee_name),
        esc(b.designation ?? ''),
        esc(b.department_or_college ?? ''),
        esc(b.bank_name ?? ''),
        esc(b.bank_account_no ?? ''),
        esc(b.bank_ifsc ?? ''),
        esc(b.pan_number ?? ''),
        Number(b.gross_amount || 0).toFixed(2),
        Number(b.allowance_amount || 0).toFixed(2),
        Number(b.deduction_amount || 0).toFixed(2),
        Number(b.net_payable || 0).toFixed(2),
        esc(b.status),
        esc(b.payment_reference ?? ''),
      ].join(',')
    )

  return '\uFEFF' + [header, ...rows].join('\r\n')
}

const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/

export function isValidIndianIfsc(ifsc: string | null | undefined): boolean {
  const clean = String(ifsc ?? '').trim().toUpperCase()
  return IFSC_REGEX.test(clean)
}

export function validateBankReadiness(bills: RemunerationBillRow[]): {
  ready: RemunerationBillRow[]
  missingBank: RemunerationBillRow[]
  invalidIfsc: RemunerationBillRow[]
  totalReadyAmount: number
} {
  const ready: RemunerationBillRow[] = []
  const missingBank: RemunerationBillRow[] = []
  const invalidIfsc: RemunerationBillRow[] = []
  let totalReadyAmount = 0

  for (const b of bills) {
    if (b.status === 'CANCELLED') continue
    const acc = (b.bank_account_no ?? '').trim()
    const ifsc = (b.bank_ifsc ?? '').trim().toUpperCase()
    if (!acc || !ifsc) {
      missingBank.push(b)
    } else if (!isValidIndianIfsc(ifsc)) {
      invalidIfsc.push(b)
    } else {
      ready.push(b)
      totalReadyAmount += Number(b.net_payable || 0)
    }
  }

  return {
    ready,
    missingBank,
    invalidIfsc,
    totalReadyAmount: Number(totalReadyAmount.toFixed(2)),
  }
}

export function buildBankNeftBulkAdviceCsv(
  bills: RemunerationBillRow[],
  cycleCode: string,
  batchCode: string
): string {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const header =
    'Sl_No,Payment_Type,Beneficiary_Name,Beneficiary_Account_No,IFSC_Code,Bank_Name,Amount_INR,Bill_No,Batch_Ref,Narration,PAN,Email,Mobile'
  const { ready } = validateBankReadiness(bills)
  const rows = ready.map((b, idx) =>
    [
      idx + 1,
      esc(b.payment_mode || 'NEFT'),
      esc(b.payee_name),
      esc((b.bank_account_no ?? '').trim()),
      esc((b.bank_ifsc ?? '').trim().toUpperCase()),
      esc(b.bank_name ?? ''),
      Number(b.net_payable || 0).toFixed(2),
      esc(b.bill_number),
      esc(batchCode),
      esc(`Exam Remuneration ${cycleCode} - ${b.bill_number}`),
      esc(b.pan_number ?? ''),
      esc(b.email ?? ''),
      esc(b.phone ?? ''),
    ].join(',')
  )
  return '\uFEFF' + [header, ...rows].join('\r\n')
}
