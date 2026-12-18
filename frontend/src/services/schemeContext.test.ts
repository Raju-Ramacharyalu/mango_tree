import { describe, expect, it } from 'vitest'
import {
  buildDefaultSchemeMatrix,
  filterAndBuildContextualCourseOptions,
  type CourseSchemeMapping,
} from './schemeContext'

describe('schemeContext (Running Cohort-to-Scheme Matrix & Dept Scoping)', () => {
  it('builds AY 2026-27 ODD running cohort-to-scheme matrix defaults cleanly', () => {
    const matrix = buildDefaultSchemeMatrix('2026-27', 'ODD')
    const ugPairs = matrix
      .filter((r) => r.program_level === 'UG')
      .map((r) => [r.semester_number, r.scheme_year])
    expect(ugPairs).toEqual([
      [1, 26],
      [3, 25],
      [5, 24],
      [7, 22],
    ])
  })

  it('filters OpenBook courses strictly by running AY scheme context and BOE department scope', () => {
    const matrix = buildDefaultSchemeMatrix('2026-27', 'ODD')
    const courses = [
      { id: 'c1', course_code: '2BESC104C', title: 'Intro to ECE', academic_unit_id: 'u-ece', unit_code: 'ECE', unit_name: 'Electronics & Comm' },
      { id: 'c2', course_code: '25EC301', title: 'Analog Circuits', academic_unit_id: 'u-ece', unit_code: 'ECE', unit_name: 'Electronics & Comm' },
      { id: 'c3', course_code: '22EC301', title: 'Old 22 Scheme Analog', academic_unit_id: 'u-ece', unit_code: 'ECE', unit_name: 'Electronics & Comm' },
      { id: 'c4', course_code: '25CS301', title: 'Data Structures', academic_unit_id: 'u-cse', unit_code: 'CSE', unit_name: 'Computer Science' },
    ]
    const mappings = new Map<string, CourseSchemeMapping[]>([
      ['c1', [{ course_id: 'c1', scheme_year: 26, semester_number: 1, program_id: 'p-ece', program_code: 'EC', program_level: 'UG', academic_unit_id: 'u-ece' }]],
      ['c2', [{ course_id: 'c2', scheme_year: 25, semester_number: 3, program_id: 'p-ece', program_code: 'EC', program_level: 'UG', academic_unit_id: 'u-ece' }]],
      ['c3', [{ course_id: 'c3', scheme_year: 22, semester_number: 3, program_id: 'p-ece', program_code: 'EC', program_level: 'UG', academic_unit_id: 'u-ece' }]],
      ['c4', [{ course_id: 'c4', scheme_year: 25, semester_number: 3, program_id: 'p-cse', program_code: 'CS', program_level: 'UG', academic_unit_id: 'u-cse' }]],
    ])

    // ECE BOE Chair in ACTIVE_CONTEXT should see ONLY 2BESC104C (26S S1) & 25EC301 (25S S3) — NOT 22EC301 (old scheme) and NOT 25CS301 (other dept)
    const res = filterAndBuildContextualCourseOptions({
      courses,
      mappingsByCourseId: mappings,
      matrix,
      schemeFilter: 'ACTIVE_CONTEXT',
      scope: { isInstitutionWide: false, allowedUnitIds: ['u-ece'] },
    })
    expect(res.filteredCourses.map((c) => c.course_code)).toEqual(['2BESC104C', '25EC301'])
    expect(res.options[0].badge).toContain('26S')

    // Filtering explicitly to 22 Scheme reveals only ECE's 22 Scheme course
    const res22 = filterAndBuildContextualCourseOptions({
      courses,
      mappingsByCourseId: mappings,
      matrix,
      schemeFilter: 22,
      scope: { isInstitutionWide: false, allowedUnitIds: ['u-ece'] },
    })
    expect(res22.filteredCourses.map((c) => c.course_code)).toEqual(['22EC301'])
  })
})
