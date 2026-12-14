import { describe, expect, it } from 'vitest'
import { buildPriorCieMaps, normalizeBaseCourseKey, resolvePriorCieMarks } from './cieLookupHelpers'

describe('cieLookupHelpers (non-regular CIE DB lookup)', () => {
  it('normalizes branch-suffixed course codes to their base code', () => {
    expect(normalizeBaseCourseKey('1BESC104AAE')).toBe('1BESC104A')
    expect(normalizeBaseCourseKey('1BMATS101AI')).toBe('1BMATS101')
    expect(normalizeBaseCourseKey('1BESC104B')).toBe('1BESC104B')
  })

  it('resolves exact (student_id, course_id) prior results and falls back to base code + scaling', () => {
    const maps = buildPriorCieMaps({
      priorCourseResults: [
        { student_id: 's1', course_id: 'c1', effective_course_code: '1BESC104B', cie_marks: 33, cie_max_marks: 50 },
        { student_id: 's1', course_id: 'c2', effective_course_code: '1BMATS101', cie_marks: 24, cie_max_marks: 40 },
      ],
      cieMarksRows: [],
    })

    expect(
      resolvePriorCieMarks({ studentId: 's1', courseId: 'c1', courseCode: '1BESC104B', targetCieMax: 50, maps })
    ).toBe(33)

    // Fallback via base code + scaling 24/40 -> 30/50
    expect(
      resolvePriorCieMarks({ studentId: 's1', courseId: 'other-id', courseCode: '1BMATS101AI', targetCieMax: 50, maps })
    ).toBe(30)
  })
})
