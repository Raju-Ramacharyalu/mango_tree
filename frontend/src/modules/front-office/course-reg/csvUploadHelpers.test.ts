import { describe, expect, it } from 'vitest'
import {
  buildElectiveTemplateCsv,
  buildSpecializationTemplateCsv,
  parseElectiveCsvRecords,
  parseSpecializationCsvRecords,
  resolveSpecializationId,
} from './csvUploadHelpers'
import { evaluateCourseGrade } from '@/modules/exams/bundleEngine'

describe('course-reg CSV upload helpers & CIE-only PP grading', () => {
  it('parses primary and dual MBA/MCA specializations and resolves by code or name', () => {
    const specs = [
      { id: 'sp-fin', code: 'FIN', name: 'Finance' },
      { id: 'sp-mkt', code: 'MKT', name: 'Marketing' },
      { id: 'sp-ba', code: 'BA', name: 'Business Analytics' },
    ]
    const parsed = parseSpecializationCsvRecords([
      { USN: '1xx25ba001', primary_specialization: 'FIN', secondary_specialization: 'Marketing' },
      { Registration_Number: '1XX25MC002', specialization: 'Business Analytics' },
      { usn: '', specialization: 'FIN' },
    ])
    expect(parsed).toHaveLength(2)
    expect(resolveSpecializationId(parsed[0].primary_spec, specs)).toBe('sp-fin')
    expect(resolveSpecializationId(parsed[0].secondary_spec, specs)).toBe('sp-mkt')
    expect(resolveSpecializationId(parsed[1].primary_spec, specs)).toBe('sp-ba')

    const tpl = buildSpecializationTemplateCsv(['1XX25BA001'], ['FIN', 'MKT'])
    expect(tpl.split('\r\n')[0]).toBe('usn,primary_specialization,secondary_specialization')
  })

  it('parses both tall and wide OE/PE/Spec elective CSV formats', () => {
    const parsed = parseElectiveCsvRecords([
      { USN: '1xx24cs001', pe_course_code: 'BCS515B', oe_course_code: 'BME 554A' },
      { usn: '1XX24CS002', course_code: '25MBA304', slot_type: 'SPEC_ELECTIVE', basket_code: 'FIN-1' },
    ])
    expect(parsed).toHaveLength(3)
    expect(parsed[0]).toMatchObject({ usn: '1XX24CS001', course_code: 'BCS515B', slot_type: 'PE' })
    expect(parsed[1]).toMatchObject({ usn: '1XX24CS001', course_code: 'BME554A', slot_type: 'OE' })
    expect(parsed[2]).toMatchObject({
      usn: '1XX24CS002',
      course_code: '25MBA304',
      slot_type: 'SPEC_ELECTIVE',
      basket_code: 'FIN-1',
    })

    const tpl = buildElectiveTemplateCsv(['1XX24CS001'])
    expect(tpl.split('\r\n')[0]).toContain('pe_course_code,oe_course_code')
  })

  it('grades 0-credit CIE-only PP subjects as PASS (PP) at >= 40% (40/100) and FAIL (NP) below 40%', () => {
    const pass40 = evaluateCourseGrade({
      is_online_exempt: false,
      current_status: 'PENDING',
      credits: 0,
      cie_marks: 40,
      cie_max_marks: 100,
      see_marks: null,
      see_max_marks: 0,
      min_cie_percent: 40,
      min_see_percent: 35,
      min_total_percent: 40,
      scaleItems: [],
    })
    expect(pass40.result_status).toBe('PASS')
    expect(pass40.grade_code).toBe('PP')
    expect(pass40.grade_point).toBe(0)
    expect(pass40.total_marks).toBe(40)

    const pass40LegacyMax = evaluateCourseGrade({
      is_online_exempt: false,
      current_status: 'PENDING',
      credits: 0,
      cie_marks: 40,
      cie_max_marks: 50,
      see_marks: null,
      see_max_marks: 50,
      min_cie_percent: 40,
      min_see_percent: 35,
      min_total_percent: 40,
      scaleItems: [],
    })
    expect(pass40LegacyMax.result_status).toBe('PASS')
    expect(pass40LegacyMax.grade_code).toBe('PP')

    const fail39 = evaluateCourseGrade({
      is_online_exempt: false,
      current_status: 'PENDING',
      credits: 0,
      cie_marks: 39,
      cie_max_marks: 100,
      see_marks: null,
      see_max_marks: 0,
      min_cie_percent: 40,
      min_see_percent: 35,
      min_total_percent: 40,
      scaleItems: [],
    })
    expect(fail39.result_status).toBe('FAIL')
    expect(fail39.grade_code).toBe('NP')
  })
})
