import { describe, expect, it } from 'vitest'
import {
  buildCsvString,
  inferGradePoint,
  normalizeLegacyResultStatus,
  sanitizeCsvCell,
  validateDay1Rows,
} from './day1Templates'

describe('day1 universal migration templates & validators', () => {
  it('sanitizes Excel BOM, NBSP, and whitespace cleanly', () => {
    expect(sanitizeCsvCell('\uFEFF 1AM24CS001\u00A0 ')).toBe('1AM24CS001')
    expect(normalizeLegacyResultStatus('P')).toBe('PASS')
    expect(normalizeLegacyResultStatus('NE')).toBe('FAIL')
    expect(normalizeLegacyResultStatus('AB')).toBe('ABSENT')
    expect(normalizeLegacyResultStatus('PP')).toBe('EXEMPT')
    expect(inferGradePoint('A+', 'PASS')).toBe(9)
    expect(inferGradePoint('F', 'FAIL')).toBe(0)
  })

  it('validates historical results including VTU/NPTEL total-only ONLINE courses and auto-totals', () => {
    const rows = validateDay1Rows('HISTORICAL_RESULTS', [
      {
        usn: '1am24cs001',
        cycle_code: 'dec-2025-reg',
        academic_year: '2025-26',
        cycle_type: 'REGULAR',
        semester_no: '3',
        course_code: '25 MCS 214C',
        course_name: 'Advanced Algorithms',
        credits: '4',
        cie_marks: '40',
        see_marks: '36',
        total_marks: '',
        grade_code: 'A',
        grade_point: '',
        result_status: 'P',
      },
      {
        usn: '1AM24CS001',
        cycle_code: 'MAY-2026-REG',
        academic_year: '2025-26',
        cycle_type: 'REGULAR',
        semester_no: '4',
        course_code: 'NPTEL24CS01',
        course_name: 'NPTEL Online',
        credits: '2',
        cie_marks: '',
        see_marks: '',
        total_marks: '82',
        grade_code: 'A',
        grade_point: '8',
        result_status: 'PASS',
      },
      {
        usn: '1AM24CS002',
        cycle_code: 'DEC-2025-REG',
        academic_year: '2025-26',
        semester_no: '99',
        course_code: 'BCS301',
        result_status: 'PASS',
      },
    ])

    expect(rows[0].status).toBe('READY')
    expect(rows[0].normalized.course_code).toBe('25MCS214C')
    expect(rows[0].normalized.total_marks).toBe(76)
    expect(rows[0].normalized.grade_point).toBe(8)
    expect(rows[0].normalized.is_online_exempt).toBe(false)

    expect(rows[1].status).toBe('READY')
    expect(rows[1].normalized.is_online_exempt).toBe(true)

    expect(rows[2].status).toBe('ERROR')
    expect(rows[2].message).toContain('Invalid semester_no')
  })

  it('validates student lifecycle rows (detained/graduated/lateral) and outputs UTF-8 BOM CSV', () => {
    const rows = validateDay1Rows('STUDENT_LIFECYCLE', [
      { usn: '1AM22CS045', semester_no: '5', enrollment_status: 'DETAINED', student_category: 'REGULAR' },
      { usn: '1AM21CS012', semester_no: '8', enrollment_status: 'GRADUATED' },
      { usn: '1AM22CS099', semester_no: '3', enrollment_status: 'DISCONTINUED' },
      { usn: '', enrollment_status: 'ACTIVE' },
    ])
    expect(rows[0].status).toBe('READY')
    expect(rows[1].status).toBe('READY')
    expect(rows[2].status).toBe('READY')
    expect(rows[3].status).toBe('ERROR')

    const csv = buildCsvString(['usn', 'notes'], [['1AM24CS001', 'Hello, World']])
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('"Hello, World"')
  })
})
