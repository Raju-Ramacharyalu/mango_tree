import { describe, expect, it } from 'vitest'
import { getDefaultAcademicYear } from './academicYear'

describe('getDefaultAcademicYear', () => {
  it('maps May through December to current-next academic year', () => {
    expect(getDefaultAcademicYear(new Date(2026, 4, 1))).toBe('2026-27')
    expect(getDefaultAcademicYear(new Date(2026, 11, 11))).toBe('2026-27')
  })

  it('maps January through April to previous-current academic year', () => {
    expect(getDefaultAcademicYear(new Date(2027, 0, 15))).toBe('2026-27')
    expect(getDefaultAcademicYear(new Date(2027, 3, 30))).toBe('2026-27')
  })

  it('rolls over automatically when the new session starts in May', () => {
    expect(getDefaultAcademicYear(new Date(2027, 4, 1))).toBe('2027-28')
  })
})
