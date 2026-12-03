import { describe, expect, it } from 'vitest'
import { buildDecodedCourseResultRow, resolveUniqueBundleCode, scaleSeeMarks } from './helpers'

describe('bundles-decoding helpers', () => {
  it('scales raw SEE marks cleanly and preserves null values', () => {
    expect(scaleSeeMarks(null, 100, 50)).toBeNull()
    expect(scaleSeeMarks(73, 100, 50)).toBe(36.5)
    expect(scaleSeeMarks(85, 100, 40)).toBe(34)
    expect(scaleSeeMarks(45, 50, 50)).toBe(45)
  })

  it('bumps bundle sequence numbers when bundle codes already exist', () => {
    const existing = new Set(['1BCS301-CS-1AM-B01', '1BCS301-CS-1AM-B02'])
    const withPrefix = resolveUniqueBundleCode(
      {
        bundle_code: '1BCS301-CS-1AM-B01',
        bundle_sequence: 1,
        effective_course_code: '1BCS301',
        program_code: 'CS',
        usn_series_prefix: '1AM',
      },
      existing
    )
    expect(withPrefix).toEqual({ code: '1BCS301-CS-1AM-B03', sequence: 3 })

    const noPrefix = resolveUniqueBundleCode(
      {
        bundle_code: '1BEC301-EC-B01',
        bundle_sequence: 1,
        effective_course_code: '1BEC301',
        program_code: 'EC',
        usn_series_prefix: null,
      },
      new Set(['1BEC301-EC-B01'])
    )
    expect(noPrefix).toEqual({ code: '1BEC301-EC-B02', sequence: 2 })
  })

  it('builds decoded course result rows preserving existing CIE, moderated SEE, and MPC/ABSENT flags', () => {
    const row = buildDecodedCourseResultRow({
      institutionId: 'inst-1',
      cycleId: 'cyc-1',
      bundle: { id: 'b-1', effective_course_code: '1BCS301', see_max_marks: 100 },
      script: {
        registration_id: 'reg-1',
        registration_course_id: 'rc-1',
        student_id: 'stu-1',
        course_id: 'crs-1',
        program_id: 'prog-1',
        see_marks_raw: 64,
        see_marks_scaled: null,
        final_see_marks: 72,
        is_absent: false,
        is_malpractice: false,
      },
      credits: 4,
      defaultCieMax: 50,
      seeMaxScaled: 50,
      existingCie: { cie: 42, cieMax: 50 },
      updatedBy: 'coe-1',
    })

    expect(row.cie_marks).toBe(42)
    expect(row.see_marks).toBe(36)
    expect(row.max_total_marks).toBe(100)
    expect(row.result_status).toBe('PENDING')

    const mpcRow = buildDecodedCourseResultRow({
      institutionId: 'inst-1',
      cycleId: 'cyc-1',
      bundle: { id: 'b-1', effective_course_code: '1BCS301', see_max_marks: 100 },
      script: {
        registration_id: 'reg-2',
        registration_course_id: 'rc-2',
        student_id: 'stu-2',
        course_id: 'crs-1',
        program_id: 'prog-1',
        see_marks_raw: null,
        see_marks_scaled: null,
        final_see_marks: null,
        is_absent: false,
        is_malpractice: true,
      },
      credits: 4,
      defaultCieMax: 50,
      seeMaxScaled: 50,
      updatedBy: 'coe-1',
    })
    expect(mpcRow.result_status).toBe('MALPRACTICE')
    expect(mpcRow.cie_marks).toBeNull()
  })
})
