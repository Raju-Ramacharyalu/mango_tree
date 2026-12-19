import { describe, expect, it } from 'vitest'
import {
  canFacultyEditQuestion,
  dedupeFacultyCourses,
  resolveFacultyCourseSchemeYear,
  summarizeFacultyContributions,
} from './facultyQbankHelpers'
import type { FacultySectionAllocationItem } from '@/types/facultyPortal'

describe('facultyQbankHelpers', () => {
  it('deduplicates multi-section faculty allocations by course_id and resolves active scheme year', () => {
    const allocs: FacultySectionAllocationItem[] = [
      {
        id: 'a1',
        exam_cycle_id: null,
        academic_year: '2026-27',
        term: 'ODD',
        program_id: 'p1',
        program_code: 'CSE',
        program_name: 'Computer Science',
        academic_unit_id: 'u1',
        semester_number: 3,
        section_name: 'A',
        course_id: 'c1',
        course_code: 'CS301',
        course_title: 'Data Structures',
        course_type: 'THEORY',
        department_name: 'CSE',
      },
      {
        id: 'a2',
        exam_cycle_id: null,
        academic_year: '2026-27',
        term: 'ODD',
        program_id: 'p1',
        program_code: 'CSE',
        program_name: 'Computer Science',
        academic_unit_id: 'u1',
        semester_number: 3,
        section_name: 'B',
        course_id: 'c1',
        course_code: 'CS301',
        course_title: 'Data Structures',
        course_type: 'THEORY',
        department_name: 'CSE',
      },
    ]

    const courses = dedupeFacultyCourses(allocs)
    expect(courses).toHaveLength(1)
    expect(courses[0].section_labels).toEqual(['CSE S3-A', 'CSE S3-B'])

    const mappings = new Map([
      ['c1', [{ course_id: 'c1', scheme_year: 24, semester_number: 3, program_level: 'UG' }]],
    ])
    expect(
      resolveFacultyCourseSchemeYear({
        courseId: 'c1',
        semesterNumber: 3,
        courseSchemeMappings: mappings as never,
        schemeMatrix: [] as never,
      })
    ).toBe(24)

    expect(
      resolveFacultyCourseSchemeYear({
        courseId: 'c-unmapped',
        semesterNumber: 1,
        courseSchemeMappings: mappings as never,
        schemeMatrix: [{ program_level: 'UG', semester_number: 1, scheme_year: 26, cohort_label: '1st Year' }] as never,
      })
    ).toBe(26)
  })

  it('summarizes faculty contribution statuses and enforces BOE lock on approved/retired items', () => {
    const stats = summarizeFacultyContributions([
      { status: 'DRAFT' },
      { status: 'SUBMITTED' },
      { status: 'SUBMITTED' },
      { status: 'BOE_APPROVED' },
      { status: 'REJECTED' },
    ])
    expect(stats).toEqual({ total: 5, draft: 1, submitted: 2, approved: 1, rejected: 1, retired: 0 })
    expect(canFacultyEditQuestion('DRAFT')).toBe(true)
    expect(canFacultyEditQuestion('SUBMITTED')).toBe(true)
    expect(canFacultyEditQuestion('REJECTED')).toBe(true)
    expect(canFacultyEditQuestion('BOE_APPROVED')).toBe(false)
    expect(canFacultyEditQuestion('RETIRED')).toBe(false)
  })
})
