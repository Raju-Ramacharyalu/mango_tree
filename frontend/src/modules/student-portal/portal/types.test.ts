import { describe, expect, it } from 'vitest'
import {
  fmtPortalSession,
  fmtPortalTime12h,
  groupConsolidatedResultsBySemester,
  isNonCreditGrade,
  type ConsolidatedResultItem,
} from './types'

describe('student-portal helpers', () => {
  it('formats 24h strings into 12h session strings cleanly', () => {
    expect(fmtPortalTime12h('09:30:00')).toBe('09:30 AM')
    expect(fmtPortalTime12h('14:00:00')).toBe('02:00 PM')
    expect(fmtPortalTime12h('00:15')).toBe('12:15 AM')
    expect(fmtPortalSession('FN', '09:30:00', '12:30:00')).toBe('FN (09:30 AM – 12:30 PM)')
    expect(fmtPortalSession('CUSTOM', '10:00', '11:00')).toBe('10:00 AM – 11:00 AM')
    expect(fmtPortalSession(null, null, null)).toBe('—')
  })

  it('detects non-credit grades and zero-credit courses', () => {
    expect(isNonCreditGrade('PP', 1)).toBe(true)
    expect(isNonCreditGrade('NP', 0)).toBe(true)
    expect(isNonCreditGrade('A+', 0)).toBe(true)
    expect(isNonCreditGrade('A+', 4)).toBe(false)
  })

  it('groups results by semester, excludes non-credit courses from totals, and respects frozen SGPA', () => {
    const rows = [
      {
        course_id: 'c1',
        course_code: 'CS101',
        course_title: 'Programming',
        semester_number: 1,
        credits: 4,
        cie_marks: 45,
        see_marks: 40,
        total_marks: 85,
        grade_code: 'A+',
        grade_point: 9,
        result_status: 'PASS',
        is_reattempt: false,
        latest_cycle_code: 'DEC25',
      },
      {
        course_id: 'c2',
        course_code: 'NSS109',
        course_title: 'Mandatory Activity',
        semester_number: 1,
        credits: 0,
        cie_marks: 80,
        see_marks: 0,
        total_marks: 80,
        grade_code: 'PP',
        grade_point: 0,
        result_status: 'PASS',
        is_reattempt: false,
        latest_cycle_code: 'DEC25',
      },
      {
        course_id: 'c3',
        course_code: 'CS201',
        course_title: 'Data Structures',
        semester_number: 2,
        credits: 4,
        cie_marks: 30,
        see_marks: 10,
        total_marks: 40,
        grade_code: 'F',
        grade_point: 0,
        result_status: 'FAIL',
        is_reattempt: false,
        latest_cycle_code: 'JUN26',
      },
    ] as unknown as ConsolidatedResultItem[]

    const groups = groupConsolidatedResultsBySemester(rows, { '1': 9.25 })
    expect(groups).toHaveLength(2)
    expect(groups[0].semNumber).toBe(1)
    expect(groups[0].marksObt).toBe(85)
    expect(groups[0].marksMax).toBe(100)
    expect(groups[0].sgpa).toBe(9.25)
    expect(groups[0].isFrozenRegularSgpa).toBe(true)
    expect(groups[0].status).toBe('PASS')

    expect(groups[1].semNumber).toBe(2)
    expect(groups[1].sgpa).toBe(0)
    expect(groups[1].status).toBe('FAIL')
  })
})
