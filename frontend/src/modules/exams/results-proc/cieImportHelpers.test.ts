import { describe, expect, it } from 'vitest'
import type { ExamCourseResultItem } from '@/types/exams'
import {
  createCieTemplateWorkbookBuffer,
  extractMarksRecordFields,
  parseExcelMarksRecords,
} from './cieImportHelpers'

function makeRow(overrides: Partial<ExamCourseResultItem> = {}): ExamCourseResultItem {
  return {
    id: 'res-1',
    institution_id: 'inst-1',
    exam_cycle_id: 'cyc-1',
    registration_id: 'reg-1',
    registration_course_id: 'rc-1',
    student_id: 'stu-1',
    student_reg_no: '1AM25MC034',
    student_name: 'GAGAN SHAM R',
    course_id: 'crs-1',
    course_code: '25MCA102',
    course_title: 'Discrete Mathematics and Statistical Computing',
    effective_course_code: '25MCA102',
    program_id: 'prog-1',
    program_code: 'MCA',
    program_level: 'PG',
    period_name: 'Semester 3',
    credits: 4,
    is_online_exempt: false,
    cie_marks: 42,
    cie_max_marks: 50,
    see_marks: null,
    see_max_marks: 50,
    total_marks: null,
    max_total_marks: 100,
    percentage: null,
    grade_code: null,
    grade_point: null,
    result_status: 'PENDING',
    source_bundle_id: null,
    is_published: false,
    remarks: null,
    ...overrides,
  }
}

describe('cieImportHelpers', () => {
  it('matches case-insensitive and space-separated headers including exported Course_code', () => {
    expect(
      extractMarksRecordFields({
        'Full USN': ' 1am25mc034 ',
        Course_code: ' 25mca102 ',
        'CIE Marks': '46',
        'SEE Marks': '',
      })
    ).toEqual({
      usn: '1AM25MC034',
      courseCode: '25MCA102',
      cieStr: '46',
      seeStr: '',
    })
  })

  it('round-trips generated CIE Template (.xlsx) cleanly while excluding online-exempt rows', async () => {
    const buf = await createCieTemplateWorkbookBuffer({
      cycleCode: 'LEGACY-C15',
      rows: [
        makeRow(),
        makeRow({ id: 'res-2', student_reg_no: '1AM25MMD01', effective_course_code: '25MMMD311', is_online_exempt: true }),
      ],
    })

    const parsed = await parseExcelMarksRecords(buf)
    expect(parsed).toHaveLength(1)
    expect(extractMarksRecordFields(parsed[0])).toEqual({
      usn: '1AM25MC034',
      courseCode: '25MCA102',
      cieStr: '42',
      seeStr: '',
    })
  })
})
