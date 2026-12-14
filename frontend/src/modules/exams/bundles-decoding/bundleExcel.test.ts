import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { allocateShortPocketPrefix } from '../bundleEngine'
import { createLockedBundleWorkbookBuffer, parseLockedBundleExcelFile, type BundleExcelExportBundle, type BundleExcelScriptInput } from './bundleExcel'

describe('pocket bundle coding & locked Excel round-trip', () => {
  it('allocates collision-free 2-letter unambiguous pocket prefixes', () => {
    const used = new Set<string>(['AB'])
    const p1 = allocateShortPocketPrefix(used, 'LEGACY-C14::B1')
    const p2 = allocateShortPocketPrefix(used, 'LEGACY-C14::B2')
    expect(p1).toMatch(/^[A-HJ-NP-Z]{2}$/)
    expect(p2).toMatch(/^[A-HJ-NP-Z]{2}$/)
    expect(p1).not.toBe(p2)
    expect(p1).not.toBe('AB')
  })

  it('generates locked Marks Entry + Print workbook and parses evaluator entries even without cached formula results', async () => {
    const buf = await createLockedBundleWorkbookBuffer({
      bundle: {
        id: 'b1',
        institution_id: 'i1',
        exam_cycle_id: 'c1',
        course_id: 'crs1',
        effective_course_code: '1BMATS101',
        course_title: 'Calculus and Linear Algebra',
        program_id: 'p1',
        program_code: 'CS',
        program_level: 'UG',
        usn_series_prefix: '1AM',
        bundle_code: '1BMATS101-CS-1AM-B01',
        bundle_sequence: 1,
        max_bundle_size: 20,
        script_count: 2,
        see_max_marks: 100,
        see_scale_to: 50,
        evaluator_staff_id: null,
        evaluator_name: null,
        status: 'CREATED',
        dispatched_at: null,
        evaluated_at: null,
        decoded_at: null,
        remarks: null,
        created_at: new Date().toISOString(),
        evaluation_pattern_code: 'VTU_10Q_5MOD_OR',
      } as BundleExcelExportBundle,
      scripts: [
        {
          id: 'sc1',
          bundle_id: 'b1',
          seat_allotment_id: null,
          registration_id: 'r1',
          registration_course_id: 'rc1',
          student_id: 'st1',
          student_reg_no: '1AM25CS001',
          student_name: 'Student One',
          course_id: 'crs1',
          program_id: 'p1',
          script_sequence: 1,
          dummy_code: 'KX1',
          booklet_number: null,
          see_marks_raw: null,
          see_marks_scaled: null,
          is_absent: false,
          is_malpractice: false,
          evaluation_status: 'PENDING',
          evaluator_remarks: null,
        },
        {
          id: 'sc2',
          bundle_id: 'b1',
          seat_allotment_id: null,
          registration_id: 'r2',
          registration_course_id: 'rc2',
          student_id: 'st2',
          student_reg_no: '1AM25CS002',
          student_name: 'Student Two',
          course_id: 'crs1',
          program_id: 'p1',
          script_sequence: 2,
          dummy_code: 'KX2',
          booklet_number: null,
          see_marks_raw: null,
          see_marks_scaled: null,
          is_absent: true,
          is_malpractice: false,
          evaluation_status: 'PENDING',
          evaluator_remarks: null,
        },
      ] as unknown as BundleExcelScriptInput[],
      cycle: {
        id: 'c1',
        institution_id: 'i1',
        academic_year: '2026-27',
        code: 'LEGACY-C14',
        name: 'ODE Nov 2026',
        cycle_type: 'ODE',
        status: 'OPEN',
        is_active: true,
      } as never,
      branding: {
        name: 'Demo Engineering College',
        address_line: 'Campus Road',
        university_affiliation: 'Autonomous',
      } as never,
    })

    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buf)
    const ws = wb.getWorksheet('Marks Entry')!
    const wsPrint = wb.getWorksheet('Print')!
    expect(ws.pageSetup.paperSize).toBe(9)
    expect(ws.pageSetup.orientation).toBe('landscape')
    expect(ws.pageSetup.fitToWidth).toBe(1)
    expect(wsPrint.pageSetup.paperSize).toBe(9)
    expect(wsPrint.pageSetup.orientation).toBe('portrait')
    expect(ws.getCell(10, 3).protection?.locked).toBe(false)
    expect(ws.getCell(10, 2).protection?.locked).not.toBe(false)
    ws.getCell(10, 3).value = 8
    ws.getCell(10, 4).value = 7
    ws.getCell(10, 7).value = 12
    ws.getCell(10, 11).value = 18
    ws.getCell(10, 44).value = 42
    ws.getCell(14, 3).value = 'Dr. K. Rao'

    const filledBuf = (await wb.xlsx.writeBuffer()) as ArrayBuffer
    const parsed = await parseLockedBundleExcelFile(filledBuf)

    expect(parsed.bundle_code_hint).toBe('1BMATS101-CS-1AM-B01')
    expect(parsed.evaluator_name).toBe('Dr. K. Rao')
    expect(parsed.rows).toHaveLength(2)
    expect(parsed.rows[0]).toMatchObject({
      dummy_code: 'KX1',
      see_marks_raw: 33,
      moderation_marks: 42,
      final_see_marks: 42,
    })
    expect(parsed.rows[1].status_text).toBe('ABSENT')
  })
})
