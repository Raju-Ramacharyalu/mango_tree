import { describe, expect, it } from 'vitest'
import {
  getNormalizedQuotaOptions,
  getQuotaLabel,
  isAdmittingProgram,
  normalizeAdmittingPrograms,
} from './programDisplay'

describe('admissions program & dropdown normalization', () => {
  it('excludes non-admitting service/common programs like COMMON, BS, HM, MAT, PHY, CHE', () => {
    expect(isAdmittingProgram({ code: 'COMMON', name: 'Common First Year' })).toBe(false)
    expect(isAdmittingProgram({ code: 'BS', name: 'Basic Sciences' })).toBe(false)
    expect(isAdmittingProgram({ code: 'HM', name: 'Humanities' })).toBe(false)
    expect(isAdmittingProgram({ code: 'BSH', name: 'Basic Sciences & Humanities' })).toBe(false)
    expect(isAdmittingProgram({ code: 'MAT', name: 'Mathematics Department' })).toBe(false)
    expect(isAdmittingProgram({ code: 'CS', name: 'Computer Science & Engineering' })).toBe(true)
    expect(isAdmittingProgram({ code: 'MBA', name: 'MBA' })).toBe(true)
  })

  it('expands cryptic abbreviations into visitor-friendly full names and sorts UG before PG', () => {
    const normalized = normalizeAdmittingPrograms([
      { id: '1', institution_id: 'i1', code: 'COMMON', name: 'COMMON', program_level: 'UG' },
      { id: '2', institution_id: 'i1', code: 'BS', name: 'BS', program_level: 'UG' },
      { id: '3', institution_id: 'i1', code: 'HM', name: 'HM', program_level: 'UG' },
      { id: '4', institution_id: 'i1', code: 'MBA', name: 'MBA', program_level: 'PG' },
      { id: '5', institution_id: 'i1', code: 'CS', name: 'CS', program_level: 'UG' },
      { id: '6', institution_id: 'i1', code: 'AI', name: 'AI', program_level: 'UG' },
    ])

    expect(normalized.map((p) => p.code)).toEqual(['AI', 'CS', 'MBA'])
    expect(normalized[0].displayName).toBe('Artificial Intelligence & Machine Learning')
    expect(normalized[0].shortTag).toBe('AIML')
    expect(normalized[1].displayName).toBe('Computer Science & Engineering')
    expect(normalized[2].displayName).toBe('Master of Business Administration (MBA)')
    expect(normalized[2].level).toBe('PG')
  })

  it('returns clean human-readable quota dropdown labels tailored to entry level and university', () => {
    const ugVtu = getNormalizedQuotaOptions(
      { name: 'AMC Engineering College', university_affiliation: 'VTU Belagavi', institution_type: 'AUTONOMOUS' },
      'UG_PUC'
    )
    expect(ugVtu.map((q) => q.value)).toEqual(['CET', 'COMEDK', 'KCET_SNQ', 'MANAGEMENT', 'NRI'])
    expect(ugVtu[0].label).toBe('KCET (KEA Government Quota)')

    const pgVtu = getNormalizedQuotaOptions(
      { name: 'AMC Engineering College', university_affiliation: 'VTU Belagavi', institution_type: 'AUTONOMOUS' },
      'PG_DEGREE'
    )
    expect(pgVtu.map((q) => q.value)).toEqual(['PGCET', 'KMAT', 'MANAGEMENT', 'NRI'])
    expect(getQuotaLabel('MERIT_BU')).toBe('Bangalore University Merit Quota')
  })
})
