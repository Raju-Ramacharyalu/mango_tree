import { describe, expect, it } from 'vitest'
import { computeOdeFeeBreakdown, computeSummerFeeBreakdown } from './types'

describe('course-reg fee calculators', () => {
  it('computes Summer Rules 1-3 fees with base 400 and tiered Rule 2 discounts', () => {
    expect(computeSummerFeeBreakdown([])).toEqual({
      baseFee: 0,
      subjectFeeTotal: 0,
      total: 0,
      perItemFees: [],
    })

    const res = computeSummerFeeBreakdown([
      { summerRule: 'RULE_1' },
      { summerRule: 'RULE_2' },
      { summerRule: 'RULE_2' },
      { summerRule: 'RULE_3' },
    ])
    expect(res.baseFee).toBe(400)
    expect(res.perItemFees).toEqual([5600, 2000, 1000, 600])
    expect(res.subjectFeeTotal).toBe(9200)
    expect(res.total).toBe(9600)
  })

  it('computes ODE fees with 6000 for attempt 1, 3000 for attempt 2+, plus 100 app + 600 grade card', () => {
    expect(computeOdeFeeBreakdown([]).total).toBe(0)

    const res = computeOdeFeeBreakdown([
      { attemptNum: 1 },
      { attemptNum: 1 },
      { attemptNum: 2 },
    ])
    expect(res.att1Count).toBe(2)
    expect(res.att2Count).toBe(1)
    expect(res.appFee).toBe(100)
    expect(res.gradeCardFee).toBe(600)
    expect(res.subjectFeeTotal).toBe(15000)
    expect(res.total).toBe(15700)
  })
})
