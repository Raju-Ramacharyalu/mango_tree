import { describe, expect, it } from 'vitest'
import {
  computeLayeredFeeSummary,
  generateTenureSchedule,
  validateCustomInstallmentSum,
} from './feeTenureHelpers'

describe('fee tenure, education loan & govt subsidy ledger helpers', () => {
  it('generates exact 2-term and 3-term schedules summing to target demand', () => {
    const two = generateTenureSchedule({ targetAmount: 112410, planType: 'TWO_TERM', firstDueDateIso: '2026-08-15' })
    expect(two).toHaveLength(2)
    expect(validateCustomInstallmentSum(two, 112410).valid).toBe(true)

    const three = generateTenureSchedule({ targetAmount: 100000, planType: 'THREE_TERM', firstDueDateIso: '2026-08-15' })
    expect(three).toHaveLength(3)
    expect(three.map((t) => t.due_amount)).toEqual([40000, 30000, 30000])
  })

  it('keeps hall ticket fee-clear when current term is paid and pending balance is covered by future terms, sanctioned loan, or SSP college offset', () => {
    const summary = computeLayeredFeeSummary({
      grossAmount: 120000,
      concessionAmount: 0,
      amountPaid: 20000,
      installments: [
        { due_date: '2026-08-15', due_amount: 20000, paid_amount: 20000, status: 'PAID', grace_days: 7 },
        { due_date: '2027-01-15', due_amount: 20000, paid_amount: 0, status: 'UNPAID', grace_days: 7 },
      ],
      subsidies: [
        {
          accounting_mode: 'COLLEGE_OFFSET',
          sanctioned_amount: 30000,
          disbursed_amount: 0,
          status: 'SANCTIONED',
          deferred_until: null,
        },
      ],
      loans: [
        {
          sanctioned_amount: 50000,
          disbursed_amount: 0,
          status: 'SANCTIONED_AWAITING_DISBURSEMENT',
          expected_disbursement_date: '2026-12-31',
        },
      ],
      todayIso: '2026-12-11',
    })

    expect(summary.studentSelfPayable).toBe(40000)
    expect(summary.govtReceivablePending).toBe(30000)
    expect(summary.loanAwaitingShield).toBe(50000)
    expect(summary.currentlyDueNow).toBe(0)
    expect(summary.hallTicketFeeClear).toBe(true)
  })
})
