import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import type { AppearingRow } from '@/types/exams'
import { createDateWiseAppearingWorkbookBuffer } from './appearingListExcel'

function makeRow(overrides: Partial<AppearingRow>): AppearingRow {
  return {
    reg_course_id: 'rc-1',
    registration_id: 'reg-1',
    registration_status: 'APPROVED',
    payment_status: 'PAID',
    student_id: 'stu-1',
    student_reg_no: '1AM25MC034',
    student_name: 'GAGAN SHAM R',
    program_id: 'prog-mca',
    program_code: 'MCA',
    program_name: 'Master of Computer Applications',
    period_id: 'per-3',
    period_name: 'Semester 3',
    section_name: 'A',
    course_id: 'crs-1',
    course_code: '25MCA102',
    course_title: 'Discrete Mathematics and Statistical Computing',
    attempt_number: 4,
    registration_category: 'ARREAR',
    is_online_exempt: false,
    eligibility_status: 'ELIGIBLE',
    exam_date: '2026-12-23',
    session_code: 'AN',
    start_time: '13:30:00',
    end_time: '16:30:00',
    is_omr_exam: false,
    ...overrides,
  }
}

describe('appearingListExcel', () => {
  it('generates Summary, All_Date_Wise, Compact_Date_USNs, and per-date sheets with full USNs for Regular & Arrear', async () => {
    const rows: AppearingRow[] = [
      makeRow({ reg_course_id: 'rc-2', student_id: 'stu-2', student_reg_no: '1AM25MC077', student_name: 'R VEDHATHRI' }),
      makeRow({ reg_course_id: 'rc-1', student_id: 'stu-1', student_reg_no: '1AM25MC034', student_name: 'GAGAN SHAM R' }),
      makeRow({
        reg_course_id: 'rc-3',
        student_id: 'stu-1',
        student_reg_no: '1AM25MC034',
        course_id: 'crs-2',
        course_code: '25MCAE311A',
        course_title: 'Ethical Hacking',
        attempt_number: 1,
        registration_category: 'REGULAR',
        exam_date: '2026-12-28',
      }),
    ]

    const buf = await createDateWiseAppearingWorkbookBuffer({
      cycle: { code: 'LEGACY-C15', name: 'Semester End Examination-MCA(ODD)-AY 2026-27' },
      rows,
      branding: { name: 'Test Autonomous College', address_line: 'Bengaluru', university_affiliation: 'VTU' },
    })

    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buf)
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Summary',
      'All_Date_Wise',
      'Compact_Date_USNs',
      '2026-12-23',
      '2026-12-28',
    ])

    const wsAll = wb.getWorksheet('All_Date_Wise')!
    expect(wsAll.getCell('F5').value).toBe('1AM25MC034')
    expect(wsAll.getCell('F6').value).toBe('1AM25MC077')
    expect(wsAll.getCell('K5').value).toBe('ARREAR')
    expect(wsAll.getCell('D7').value).toBe('25MCAE311A')

    const wsCmp = wb.getWorksheet('Compact_Date_USNs')!
    expect(wsCmp.getCell('H5').value).toBe('1AM25MC034, 1AM25MC077')
  })
})
