import { describe, expect, it } from 'vitest'
import type { HrCandidateRow } from './types'
import {
  clampEvaluationScore,
  getCandidateStageStyle,
  suggestEmployeeCodePrefix,
  summarizeHrPipeline,
} from './helpers'

describe('hr-recruitment helpers', () => {
  it('clamps interview and demo lecture scores between 0 and 10', () => {
    expect(clampEvaluationScore('')).toBeNull()
    expect(clampEvaluationScore(null)).toBeNull()
    expect(clampEvaluationScore('8.5')).toBe(8.5)
    expect(clampEvaluationScore('14')).toBe(10)
    expect(clampEvaluationScore('-2')).toBe(0)
  })

  it('generates clean department + year employee code prefixes', () => {
    expect(suggestEmployeeCodePrefix('CSE', '2026-27')).toBe('CSE26')
    expect(suggestEmployeeCodePrefix('ec-dept', '2025-26')).toBe('ECDE25')
    expect(suggestEmployeeCodePrefix(null, '2026-27')).toBe('STF26')
  })

  it('summarizes recruitment pipeline stages accurately', () => {
    const base = {
      id: 'c1',
      organization_id: 'org1',
      target_institution_id: 'inst1',
      academic_unit_id: null,
      vacancy_id: null,
      candidate_code: 'HR-AMCEC-26-0001',
      staff_category: 'TEACHING',
      designation_applied: 'Assistant Professor',
      full_name: 'Dr. Test',
      phone: '9999999999',
      email: null,
      qualification: 'Ph.D',
      specialization: 'AI/ML',
      experience_years: 4,
      current_organization: null,
      expected_ctc: null,
      notice_period_days: 30,
      source_channel: 'WALK_IN',
      stage: 'APPLIED',
      interview_date: null,
      interview_panel: null,
      interview_score: null,
      demo_topic: null,
      demo_score: null,
      hod_remarks: null,
      principal_remarks: null,
      offered_ctc: null,
      expected_joining_date: null,
      onboarded_staff_id: null,
      onboarded_employee_code: null,
      joined_at: null,
      remarks: null,
      created_at: '2026-12-04T00:00:00Z',
      updated_at: '2026-12-04T00:00:00Z',
    } as HrCandidateRow

    const stats = summarizeHrPipeline([
      { ...base, id: '1', stage: 'INTERVIEW_ATTENDED' },
      { ...base, id: '2', stage: 'DEMO_LECTURE' },
      { ...base, id: '3', stage: 'PRINCIPAL_ROUND' },
      { ...base, id: '4', stage: 'OFFER_ISSUED' },
      { ...base, id: '5', stage: 'JOINED' },
    ])

    expect(stats).toEqual({
      total: 5,
      inEvaluation: 2,
      awaitingPrincipal: 1,
      offersIssued: 1,
      joined: 1,
    })
    expect(getCandidateStageStyle('DEMO_LECTURE').label).toBe('Demo Lecture')
  })
})
