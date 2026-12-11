import { describe, expect, it } from 'vitest'
import {
  computeEquivalenceCreditDelta,
  doesBosRuleMatchStudentPriorCourses,
  evaluateVtuVerticalRisk,
} from './bosEquivalenceHelpers'

describe('VTU vertical progression & BOS scheme equivalence helpers', () => {
  it('distinguishes 2022-scheme Python students (exempt + substitute) from Web/Java students (regular Python)', () => {
    const pythonRule = {
      rule_type: 'EXCLUDE_AND_SUBSTITUTE' as const,
      prior_course_code: 'BPLCK105B',
      prior_course_title: 'Introduction to Python Programming',
    }

    const stuA = doesBosRuleMatchStudentPriorCourses(pythonRule, ['BMATS101', 'BPLCK105B'])
    const stuB = doesBosRuleMatchStudentPriorCourses(pythonRule, ['BMATS101', 'BPLCK105A'])
    expect(stuA.matched).toBe(true)
    expect(stuB.matched).toBe(false)

    const delta = computeEquivalenceCreditDelta([
      { rule_type: 'EXCLUDE_AND_SUBSTITUTE', excluded_credits: 3, substitute_credits: 3 },
    ])
    expect(delta.isCreditNeutral).toBe(true)
    expect(delta.netDelta).toBe(0)
  })

  it('enforces VTU 16-credit backlog cap and 7th-sem Year-1 clearance gate for Regular vs Lateral students', () => {
    const caution = evaluateVtuVerticalRisk({
      enrollmentStatus: 'ACTIVE',
      currentSem: 4,
      studentCategory: 'REGULAR',
      failedCredits: 13,
      maxFailedCredits: 16,
      year1PendingBacklogs: 1,
    })
    expect(caution.level).toBe('CAUTION')
    expect(caution.headroomCredits).toBe(3)

    const regularBlocked7th = evaluateVtuVerticalRisk({
      enrollmentStatus: 'ACTIVE',
      currentSem: 6,
      studentCategory: 'REGULAR',
      failedCredits: 4,
      maxFailedCredits: 16,
      year1PendingBacklogs: 1,
    })
    expect(regularBlocked7th.level).toBe('CRITICAL')
    expect(regularBlocked7th.blocksFourthYear).toBe(true)

    const lateralExemptYr1 = evaluateVtuVerticalRisk({
      enrollmentStatus: 'ACTIVE',
      currentSem: 6,
      studentCategory: 'LATERAL_ENTRY',
      failedCredits: 4,
      maxFailedCredits: 16,
      year1PendingBacklogs: 1,
    })
    expect(lateralExemptYr1.level).toBe('SAFE')
    expect(lateralExemptYr1.blocksFourthYear).toBe(false)
  })
})
