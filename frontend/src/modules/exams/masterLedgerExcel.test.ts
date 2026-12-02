import { describe, expect, it, vi } from 'vitest'

vi.mock('@/services/supabase', () => ({ supabase: {} }))

import type { ExamSemesterResultItem } from '@/types/exams'
import {
  buildRankedStudentRows,
  classifyStudentAward,
  compareVtuCourseCodes,
  inferCourseSemester,
  type ExtendedCourseRow,
} from './masterLedgerExcel'

describe('masterLedgerExcel', () => {
  it('sorts course codes numerically and infers semester from code or fallback period', () => {
    expect(['1BPRJ258', '1BMATC101', '1BPHYS102'].sort(compareVtuCourseCodes)).toEqual([
      '1BMATC101',
      '1BPHYS102',
      '1BPRJ258',
    ])
    expect(inferCourseSemester('1BMATC101')).toBe(1)
    expect(inferCourseSemester('25MCS214C')).toBe(2)
    expect(inferCourseSemester('GENERIC_ELEC', 'Semester 4')).toBe(4)
  })

  it('classifies awards using default and custom tenant classification bands', () => {
    expect(classifyStudentAward('PASS', false, 8.2, 720, 1000).award).toBe('FCD')
    expect(classifyStudentAward('PASS', false, 6.5, 650, 1000).award).toBe('FC')
    expect(classifyStudentAward('WITHHELD', true, 9.0, 900, 1000).award).toBe('WITHHELD')
    expect(classifyStudentAward('FAIL', false, 5.0, 500, 1000).award).toBe('FAIL')

    const stricterBands = [
      { code: 'FCD', label: 'Distinction', min_percentage: 75 },
      { code: 'FC', label: 'First Class', min_percentage: 60 },
      { code: 'PASS', label: 'Pass', min_percentage: 40 },
    ]
    expect(classifyStudentAward('PASS', false, 7.2, 720, 1000, stricterBands).award).toBe('FC')
    expect(classifyStudentAward('PASS', false, 7.8, 780, 1000, stricterBands).award).toBe('FCD')
  })

  it('excludes non-credit courses from totals, handles ties, and respects grace exclusion', () => {
    const semRows = [
      {
        student_id: 's1',
        student_reg_no: 'INST25CS001',
        student_name: 'Alice',
        program_code: 'CS',
        program_name: 'Computer Science',
        program_level: 'UG',
        period_name: 'Sem 1',
        total_courses: 2,
        passed_courses: 2,
        failed_courses: 0,
        credits_registered: 4,
        credits_earned: 4,
        sgpa: 9.0,
        overall_status: 'PASS',
        is_withheld: false,
      },
      {
        student_id: 's2',
        student_reg_no: 'INST25CS002',
        student_name: 'Bob (Graced)',
        program_code: 'CS',
        program_name: 'Computer Science',
        program_level: 'UG',
        period_name: 'Sem 1',
        total_courses: 1,
        passed_courses: 1,
        failed_courses: 0,
        credits_registered: 4,
        credits_earned: 4,
        sgpa: 9.5,
        overall_status: 'PASS',
        is_withheld: false,
      },
      {
        student_id: 's3',
        student_reg_no: 'INST25CS003',
        student_name: 'Charlie (Tie)',
        program_code: 'CS',
        program_name: 'Computer Science',
        program_level: 'UG',
        period_name: 'Sem 1',
        total_courses: 1,
        passed_courses: 1,
        failed_courses: 0,
        credits_registered: 4,
        credits_earned: 4,
        sgpa: 9.0,
        overall_status: 'PASS',
        is_withheld: false,
      },
    ] as unknown as ExamSemesterResultItem[]

    const courseRows = [
      { student_id: 's1', total_marks: 88, max_total_marks: 100, credits: 4, grade_code: 'A+', is_online_exempt: false, is_graced: false },
      { student_id: 's1', total_marks: 100, max_total_marks: 100, credits: 0, grade_code: 'PP', is_online_exempt: false, is_graced: false },
      { student_id: 's2', total_marks: 92, max_total_marks: 100, credits: 4, grade_code: 'O', is_online_exempt: false, is_graced: true },
      { student_id: 's3', total_marks: 88, max_total_marks: 100, credits: 4, grade_code: 'A+', is_online_exempt: false, is_graced: false },
    ] as unknown as ExtendedCourseRow[]

    const strictRanked = buildRankedStudentRows(semRows, courseRows, true)
    const alice = strictRanked.find((r) => r.student_id === 's1')!
    const bob = strictRanked.find((r) => r.student_id === 's2')!
    const charlie = strictRanked.find((r) => r.student_id === 's3')!

    expect(alice.total_obtained).toBe(88)
    expect(alice.total_max).toBe(100)
    expect(alice.rank).toBe(1)
    expect(charlie.rank).toBe(1)
    expect(bob.rank).toBeNull()

    const includeGraced = buildRankedStudentRows(semRows, courseRows, false)
    expect(includeGraced.find((r) => r.student_id === 's2')!.rank).toBe(1)
  })
})
