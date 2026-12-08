import { describe, expect, it } from 'vitest'
import type { RemunerationBillRow } from './types'
import {
  buildCustomRateCode,
  buildNeftPayoutCsv,
  buildPayeeKey,
  classifyStaffGroup,
  computeDutyLineTotal,
  computeNetPayable,
  defaultTabForAudience,
  buildBankNeftBulkAdviceCsv,
  isValidIndianIfsc,
  summarizeRemunerationBills,
  validateBankReadiness,
} from './helpers'

function makeBill(overrides: Partial<RemunerationBillRow>): RemunerationBillRow {
  return {
    id: 'b1',
    institution_id: 'inst-1',
    exam_cycle_id: 'cyc-1',
    bill_number: 'REM-AMCEC-26-0001',
    payee_type: 'INTERNAL',
    staff_profile_id: 'sp-1',
    payee_key: 'STAFF:sp-1',
    payee_code: 'CS01',
    payee_name: 'Dr. Rao',
    designation: 'Professor',
    department_or_college: 'CSE',
    phone: '9999999999',
    email: 'rao@amcec.edu.in',
    bank_name: 'SBI',
    bank_account_no: '1234567890',
    bank_ifsc: 'SBIN0001234',
    pan_number: 'ABCDE1234F',
    gross_amount: 2000,
    allowance_amount: 500,
    deduction_amount: 0,
    net_payable: 2500,
    status: 'DRAFT',
    verified_at: null,
    approved_at: null,
    paid_at: null,
    payment_mode: null,
    payment_reference: null,
    remarks: null,
    created_at: '2026-12-04T00:00:00Z',
    updated_at: '2026-12-04T00:00:00Z',
    ...overrides,
  }
}

describe('remuneration billing helpers', () => {
  it('classifies staff groups, routes audience tabs, and builds deterministic payee keys', () => {
    expect(classifyStaffGroup('Assistant Professor', false)).toBe('INTERNAL_FACULTY')
    expect(classifyStaffGroup('Lab Attender', false)).toBe('INTERNAL_NON_TEACHING')
    expect(classifyStaffGroup('Office Clerk', false)).toBe('INTERNAL_NON_TEACHING')

    expect(defaultTabForAudience('EXTERNAL')).toBe('EXTERNAL')
    expect(defaultTabForAudience('INTERNAL_NON_TEACHING')).toBe('NON_TEACHING')
    expect(defaultTabForAudience('ANY')).toBe('FACULTY')

    expect(buildPayeeKey({ payeeGroup: 'INTERNAL_FACULTY', staffProfileId: 'sp-9', fullName: 'Dr. A' })).toBe('STAFF:sp-9')
    expect(buildPayeeKey({ payeeGroup: 'INTERNAL_OTHER', fullName: 'Ramesh Peon', phone: '+91 98450-11223' })).toBe(
      'INT_OTHER:RAMESH PEON:919845011223'
    )
    expect(buildPayeeKey({ payeeGroup: 'EXTERNAL', fullName: 'Dr. Shetty', phone: '9900112233' })).toBe(
      'EXT:DR. SHETTY:9900112233'
    )
  })

  it('computes duty line totals with minimum guarantee floor, max cap, and TA/DA', () => {
    const smallBatch = computeDutyLineTotal({
      quantity: 5,
      unitRate: 30,
      minAmount: 500,
      maxAmount: null,
      allowanceAmount: 500,
    })
    expect(smallBatch).toEqual({
      baseAmount: 150,
      effectivePay: 500,
      allowance: 500,
      lineTotal: 1000,
      minApplied: true,
      maxApplied: false,
    })

    const cappedBatch = computeDutyLineTotal({
      quantity: 80,
      unitRate: 30,
      minAmount: 500,
      maxAmount: 1800,
      allowanceAmount: 0,
    })
    expect(cappedBatch).toEqual({
      baseAmount: 2400,
      effectivePay: 1800,
      allowance: 0,
      lineTotal: 1800,
      minApplied: false,
      maxApplied: true,
    })
  })

  it('generates clean uppercase custom rate codes', () => {
    expect(buildCustomRateCode('OTHER', 'Flying Squad Visit')).toBe('CUST_OTHER_FLYING_SQUAD_VISIT')
    expect(buildCustomRateCode('QP_SETTING', 'BOE Chair / Proofing')).toBe('CUST_QPSETT_BOE_CHAIR_PROOFING')
  })

  it('computes net payable with floor at zero', () => {
    expect(computeNetPayable(1800, 500, 200)).toBe(2100)
    expect(computeNetPayable(500, 0, 900)).toBe(0)
  })

  it('summarizes active bills and excludes cancelled claims from totals', () => {
    const summary = summarizeRemunerationBills([
      makeBill({ id: '1', status: 'DRAFT', net_payable: 1000 }),
      makeBill({ id: '2', status: 'COE_VERIFIED', net_payable: 1500 }),
      makeBill({ id: '3', status: 'FINANCE_APPROVED', net_payable: 2000 }),
      makeBill({ id: '4', status: 'PAID', net_payable: 3000 }),
      makeBill({ id: '5', status: 'CANCELLED', net_payable: 9999 }),
    ])

    expect(summary).toEqual({
      totalBills: 4,
      draftCount: 1,
      verifiedCount: 1,
      approvedCount: 1,
      paidCount: 1,
      totalPayable: 7500,
      totalPaid: 3000,
      pendingPayout: 4500,
    })
  })

  it('builds escaped NEFT payout CSV excluding cancelled rows', () => {
    const csv = buildNeftPayoutCsv(
      [
        makeBill({ payee_name: 'Prof. "A" Kumar', status: 'FINANCE_APPROVED', net_payable: 2500 }),
        makeBill({ id: '2', bill_number: 'REM-AMCEC-26-0002', status: 'CANCELLED' }),
      ],
      'ODD-2026'
    )
    expect(csv).toContain('"REM-AMCEC-26-0001","ODD-2026","INTERNAL","CS01","Prof. ""A"" Kumar"')
    expect(csv).toContain('2500.00,"FINANCE_APPROVED"')
    expect(csv).not.toContain('REM-AMCEC-26-0002')
  })

  it('validates Indian IFSC codes and exports bank-ready NEFT bulk advice rows only', () => {
    expect(isValidIndianIfsc('HDFC0001234')).toBe(true)
    expect(isValidIndianIfsc('SBIN0040123')).toBe(true)
    expect(isValidIndianIfsc('INVALID123')).toBe(false)

    const sampleBills = [
      {
        id: 'b1',
        bill_number: 'REM-2026-0001',
        payee_name: 'Dr. Ananya Rao',
        bank_name: 'SBI',
        bank_account_no: '12345678901',
        bank_ifsc: 'SBIN0040123',
        net_payable: 4500,
        status: 'FINANCE_APPROVED',
      },
      {
        id: 'b2',
        bill_number: 'REM-2026-0002',
        payee_name: 'Prof. Missing Bank',
        bank_name: null,
        bank_account_no: null,
        bank_ifsc: null,
        net_payable: 2000,
        status: 'FINANCE_APPROVED',
      },
      {
        id: 'b3',
        bill_number: 'REM-2026-0003',
        payee_name: 'Prof. Bad IFSC',
        bank_name: 'HDFC',
        bank_account_no: '9988776655',
        bank_ifsc: 'HDFC123',
        net_payable: 1500,
        status: 'FINANCE_APPROVED',
      },
    ] as Parameters<typeof validateBankReadiness>[0]

    const audit = validateBankReadiness(sampleBills)
    expect(audit.ready).toHaveLength(1)
    expect(audit.missingBank).toHaveLength(1)
    expect(audit.invalidIfsc).toHaveLength(1)
    expect(audit.totalReadyAmount).toBe(4500)

    const csv = buildBankNeftBulkAdviceCsv(sampleBills, 'ODD-2026', 'NEFT-20261208')
    expect(csv).toContain('Dr. Ananya Rao')
    expect(csv).toContain('SBIN0040123')
    expect(csv).not.toContain('Prof. Missing Bank')
    expect(csv).not.toContain('Prof. Bad IFSC')
  })
})
