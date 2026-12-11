import { describe, expect, it } from 'vitest'
import {
  ADMISSIONS_MASTER_PRESETS,
  normalizeAdmissionCode,
  resolveInstitutionAdmissionsMasters,
} from './admissionsMasterHelpers'
import { evaluateRankMatches } from './cutoffEstimatorHelpers'

describe('multi-tenant admissions & kiosk master helpers', () => {
  it('normalizes arbitrary state/national exam and category codes cleanly', () => {
    expect(normalizeAdmissionCode('mht-cet (cap)')).toBe('MHT_CET_CAP')
    expect(normalizeAdmissionCode('  OBC-NCL ')).toBe('OBC_NCL')
  })

  it('resolves non-Karnataka regional presets (Maharashtra CAP, Generic National)', () => {
    const mh = resolveInstitutionAdmissionsMasters(ADMISSIONS_MASTER_PRESETS.MH_CET_ENGG.config)
    expect(mh.entrance_exams_json.map((e) => e.code)).toContain('MHT_CET')
    expect(mh.seat_categories_json.map((c) => c.code)).toContain('TFWS')

    const national = resolveInstitutionAdmissionsMasters(null)
    expect(national.preset_applied).toBe('GENERIC_NATIONAL')
    expect(national.entrance_exams_json[0].code).toBe('JEE_MAIN')
  })

  it('evaluates rank matches and maps custom exams & categories to tenant fee structures', () => {
    const mh = resolveInstitutionAdmissionsMasters(ADMISSIONS_MASTER_PRESETS.MH_CET_ENGG.config)
    const matches = evaluateRankMatches({
      rank: 12000,
      examType: 'MHT_CET',
      categoryCode: 'TFWS',
      examOptions: mh.entrance_exams_json,
      categoryOptions: mh.seat_categories_json,
      cutoffs: [
        {
          id: 'c1',
          institution_id: 'i1',
          academic_year: '2026-27',
          program_id: 'p1',
          program_code: 'CS',
          program_name: 'Computer Science',
          program_level: 'UG',
          duration_years: 4,
          exam_type: 'MHT_CET',
          category_code: 'OPEN',
          round_label: 'CAP R2',
          opening_rank: 5000,
          closing_rank: 15000,
          annual_tuition_fee: null,
          annual_other_fee: 0,
          remarks: null,
          is_active: true,
        },
      ],
      feeStructures: [
        {
          id: 'f1',
          program_id: null,
          program_level: 'UG',
          admission_route: 'SCHOLARSHIP',
          template_name: 'TFWS Fee Waiver',
          total_amount: 18500,
          fee_heads_json: [{ head_name: 'University & Exam Fee', amount: 18500 }],
        },
      ],
    })
    expect(matches).toHaveLength(1)
    expect(matches[0].band).toBe('HIGH')
    expect(matches[0].used_category_fallback).toBe(true)
    expect(matches[0].matched_category).toBe('OPEN')
    expect(matches[0].annual_fee_total).toBe(18500)
  })
})
