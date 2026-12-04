import { describe, expect, it } from 'vitest'
import type { RemunerationBillRow } from './types'
import { buildNeftPayoutCsv, computeNetPayable, summarizeRemunerationBills } from './helpers'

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
})
