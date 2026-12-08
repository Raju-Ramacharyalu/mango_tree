import { describe, expect, it } from 'vitest'
import {
  classifyRankChance,
  evaluateRankMatches,
  type CutoffBandRow,
  type KioskFeeStructureLite,
} from './cutoffEstimatorHelpers'

describe('KCET / COMEDK / PGCET cutoff & fee estimator helpers', () => {
  it('classifies rank probability bands accurately against closing rank', () => {
    expect(classifyRankChance(30000, 40000)).toBe('HIGH')
    expect(classifyRankChance(42000, 40000)).toBe('BORDERLINE')
    expect(classifyRankChance(52000, 40000)).toBe('STRETCH')
    expect(classifyRankChance(85000, 40000)).toBe('DIRECT_OPTION')
  })

  it('matches exact category cutoffs with GM fallback and resolves live Year-1 fee structures', () => {
    const cutoffs: CutoffBandRow[] = [
      {
        id: 'c1',
        institution_id: 'inst-1',
        academic_year: '2026-27',
        program_id: 'p-cs',
        program_code: 'CS',
        program_name: 'Computer Science & Engineering',
        program_level: 'UG',
        duration_years: 4,
        exam_type: 'KCET',
        category_code: 'GM',
        round_label: 'R2 Closing',
        opening_rank: null,
        closing_rank: 36000,
        annual_tuition_fee: null,
        annual_other_fee: 0,
        remarks: null,
        is_active: true,
      },
      {
        id: 'c2',
        institution_id: 'inst-1',
        academic_year: '2026-27',
        program_id: 'p-ec',
        program_code: 'EC',
        program_name: 'Electronics & Communication Engineering',
        program_level: 'UG',
        duration_years: 4,
        exam_type: 'KCET',
        category_code: '2AG',
        round_label: 'R2 Closing',
        opening_rank: null,
        closing_rank: 72000,
        annual_tuition_fee: 105000,
        annual_other_fee: 15000,
        remarks: null,
        is_active: true,
      },
    ]

    const feeStructures: KioskFeeStructureLite[] = [
      {
        id: 'f1',
        program_id: null,
        program_level: 'UG',
        admission_route: 'KCET',
        template_name: 'UG KCET Year-1',
        total_amount: 112410,
        fee_heads_json: [{ head_name: 'KEA Tuition Fee', amount: 112410 }],
      },
    ]

    const matches = evaluateRankMatches({
      rank: 40000,
      examType: 'KCET',
      categoryCode: '2AG',
      cutoffs,
      feeStructures,
    })

    expect(matches.map((m) => m.program_code)).toEqual(['EC', 'CS'])
    expect(matches[0].band).toBe('HIGH')
    expect(matches[0].used_category_fallback).toBe(false)
    expect(matches[0].annual_fee_total).toBe(112410)
    expect(matches[1].band).toBe('BORDERLINE')
    expect(matches[1].used_category_fallback).toBe(true)
  })
})
