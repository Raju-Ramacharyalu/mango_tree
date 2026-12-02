import { describe, expect, it, vi } from 'vitest'

vi.mock('@/services/supabase', () => ({ supabase: {} }))

import {
  buildDynamicAcademicYears,
  GENERIC_DEFAULT_POLICY,
  getCurrentDefaultAcademicYear,
  renderPolicyClause,
} from './institutionPolicy'

describe('institutionPolicy', () => {
  it('rolls over academic year in June dynamically without hardcoded year constants', () => {
    expect(getCurrentDefaultAcademicYear(new Date(2026, 4, 15))).toBe('2025-26')
    expect(getCurrentDefaultAcademicYear(new Date(2026, 5, 1))).toBe('2026-27')
    expect(getCurrentDefaultAcademicYear(new Date(2026, 11, 2))).toBe('2026-27')
    expect(getCurrentDefaultAcademicYear(new Date(2027, 0, 15))).toBe('2026-27')
  })

  it('merges, deduplicates, and sorts dynamic academic years descending', () => {
    const years = buildDynamicAcademicYears('2026-27', ['2021-22', '2026-27', '2028-29'])
    expect(years).toContain('2021-22')
    expect(years).toContain('2028-29')
    expect(years[0]).toBe('2028-29')
    expect(new Set(years).size).toBe(years.length)
  })

  it('interpolates undertaking clauses cleanly with zero institution-specific leakage', () => {
    const rendered = renderPolicyClause(
      'Follow {{institution_name}} rules and keep {{min_attendance_pct}}% (condonation {{condonation_attendance_pct}}%).',
      { institutionName: 'Demo Engineering College', minAttendancePct: 80, condonationPct: 70 }
    )
    expect(rendered).toBe('Follow Demo Engineering College rules and keep 80% (condonation 70%).')
    expect(JSON.stringify(GENERIC_DEFAULT_POLICY)).not.toMatch(/AMCEC|VTU|Bannerghatta|amcgroup/i)
  })
})
