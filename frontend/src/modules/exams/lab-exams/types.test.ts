import { describe, expect, it } from 'vitest'
import { buildMarksDraftMap, computeLabStudentMarks, isPracticalCourse, type LabBatchStudentRow } from './types'

describe('lab-exams helpers', () => {
  it('identifies practical, integrated, workshop, and lab-coded courses accurately', () => {
    expect(isPracticalCourse({ course_code: 'BCS304', title: 'Data Structures', course_type: 'IPCC' })).toBe(true)
    expect(isPracticalCourse({ course_code: 'BCSL305', title: 'DSA Experiments', course_type: 'THEORY' })).toBe(true)
    expect(isPracticalCourse({ course_code: 'BCEDK103', title: 'Engineering Drawing', course_type: 'THEORY' })).toBe(true)
    expect(isPracticalCourse({ course_code: 'BME105', title: 'Mechanical Workshop', course_type: 'THEORY' })).toBe(true)
    expect(isPracticalCourse({ course_code: 'BCS301', title: 'Data Structures Lab', course_type: 'THEORY' })).toBe(true)
    expect(isPracticalCourse({ course_code: 'BCS302', title: 'Collaborative Systems', course_type: 'THEORY' })).toBe(false)
  })

  it('clamps practical SEE components to 10/30/10 and zeroes non-present candidates', () => {
    const present = computeLabStudentMarks({ attendance: 'PRESENT', w: '12', e: '28.5', v: '9.5' })
    expect(present).toEqual({
      writeup_marks: 10,
      execution_marks: 28.5,
      viva_marks: 9.5,
      total_see_marks: 48,
    })

    const partial = computeLabStudentMarks({ attendance: 'PRESENT', w: '', e: '20', v: '-3' })
    expect(partial).toEqual({
      writeup_marks: null,
      execution_marks: 20,
      viva_marks: 0,
      total_see_marks: 20,
    })

    const absent = computeLabStudentMarks({ attendance: 'ABSENT', w: '10', e: '30', v: '10' })
    expect(absent).toEqual({
      writeup_marks: null,
      execution_marks: null,
      viva_marks: null,
      total_see_marks: 0,
    })
  })

  it('hydrates draft entries cleanly from saved batch student rows', () => {
    const rows: LabBatchStudentRow[] = [
      {
        id: 'row-1',
        batch_id: 'b-1',
        student_id: 's-1',
        usn: 'INST25CS001',
        student_name: 'Alice',
        program_code: 'CS',
        section_name: 'A',
        registration_category: 'REGULAR',
        station_number: 1,
        attendance_status: 'PRESENT',
        writeup_marks: 8,
        execution_marks: 25,
        viva_marks: null,
        total_see_marks: 33,
      },
    ]
    expect(buildMarksDraftMap(rows)).toEqual({
      'row-1': { attendance: 'PRESENT', w: '8', e: '25', v: '' },
    })
  })
})
