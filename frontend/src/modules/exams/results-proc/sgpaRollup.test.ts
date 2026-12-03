import { describe, expect, it, vi } from 'vitest'

vi.mock('@/services/supabase', () => ({ supabase: {} }))

import { buildSemesterResultRollups, escapeCsvCell, type EvaluatedCourseUpdate } from './sgpaRollup'

function makeRow(overrides: Partial<EvaluatedCourseUpdate['row']>): EvaluatedCourseUpdate['row'] {
  return {
    registration_id: 'reg1',
    student_id: 'stu1',
    program_id: 'prog1',
    effective_course_code: '1BCS301',
    period_name: 'Semester 3',
    credits: 4,
    is_online_exempt: false,
    ...overrides,
  }
}

describe('results-proc sgpaRollup', () => {
  it('computes Regular SGPA strictly over highest parity semester subjects and excludes lower-sem arrears & non-credit PP', () => {
    const updates: EvaluatedCourseUpdate[] = [
      {
        row: makeRow({ effective_course_code: '1BCS301', credits: 4 }),
        evalOut: { grade_code: 'A+', grade_point: 9, result_status: 'PASS' },
      },
      {
        row: makeRow({ effective_course_code: '1BCS302', credits: 4 }),
        evalOut: { grade_code: 'F', grade_point: 0, result_status: 'FAIL' },
      },
      {
        row: makeRow({ effective_course_code: '1BMAT101', credits: 4, period_name: 'Semester 3' }),
        evalOut: { grade_code: 'O', grade_point: 10, result_status: 'PASS' },
      },
      {
        row: makeRow({ effective_course_code: '1BNSS309', credits: 0 }),
        evalOut: { grade_code: 'PP', grade_point: 0, result_status: 'PASS' },
      },
    ]

    const res = buildSemesterResultRollups({
      institutionId: 'inst1',
      cycle: { id: 'cyc1', cycle_type: 'REGULAR', term: 'ODD' },
      evaluatedCourseUpdates: updates,
      regPeriodMap: new Map([['reg1', 'per3']]),
      updatedBy: 'user1',
    })

    expect(res).toHaveLength(1)
    const row = res[0]
    expect(row.sgpa).toBe(4.5)
    expect(row.credits_registered).toBe(12)
    expect(row.credits_earned).toBe(8)
    expect(row.passed_courses).toBe(3)
    expect(row.failed_courses).toBe(1)
    expect(row.overall_status).toBe('FAIL')
  })

  it('sets sgpa to 0 for standalone ODE/SUMMER cycles and applies WITHHELD > PENDING > FAIL > PASS precedence', () => {
    const updates: EvaluatedCourseUpdate[] = [
      {
        row: makeRow({ student_id: 's1', effective_course_code: '1BCS101', credits: 4 }),
        evalOut: { grade_code: 'A+', grade_point: 9, result_status: 'PASS' },
      },
      {
        row: makeRow({ student_id: 's2', effective_course_code: '1BCS101', credits: 4 }),
        evalOut: { grade_code: null, grade_point: 0, result_status: 'WITHHELD' },
      },
      {
        row: makeRow({ student_id: 's2', effective_course_code: '1BCS102', credits: 4 }),
        evalOut: { grade_code: 'F', grade_point: 0, result_status: 'FAIL' },
      },
    ]

    const res = buildSemesterResultRollups({
      institutionId: 'inst1',
      cycle: { id: 'cyc14', cycle_type: 'ODE' },
      evaluatedCourseUpdates: updates,
      regPeriodMap: new Map(),
      updatedBy: null,
    })

    const s1 = res.find((r) => r.student_id === 's1')!
    const s2 = res.find((r) => r.student_id === 's2')!
    expect(s1.sgpa).toBe(0)
    expect(s1.overall_status).toBe('PASS')
    expect(s2.overall_status).toBe('WITHHELD')
  })

  it('escapes commas and quotes cleanly in CSV cells', () => {
    expect(escapeCsvCell('CS101')).toBe('CS101')
    expect(escapeCsvCell('Smith, "John", Jr')).toBe('"Smith, ""John"", Jr"')
  })
})
