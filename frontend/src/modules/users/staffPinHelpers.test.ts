import { describe, expect, it } from 'vitest'
import {
  buildStaffPinCsv,
  formatStaffPortalReadiness,
  generateFourDigitPin,
  normalizeStaffCategory,
  parseBulkStaffCsvRows,
  sanitizeStaffPinInput,
} from './staffPinHelpers'

describe('staffPinHelpers', () => {
  it('generates valid 4-digit PINs and strips non-digits from user input', () => {
    const pin = generateFourDigitPin()
    expect(pin).toMatch(/^\d{4}$/)
    expect(Number(pin)).toBeGreaterThanOrEqual(1000)
    expect(Number(pin)).toBeLessThanOrEqual(9999)
    expect(sanitizeStaffPinInput('ab12-34cd5678')).toBe('123456')
  })

  it('normalizes teaching, technical lab, administrative, and non-teaching categories', () => {
    expect(normalizeStaffCategory('ADMIN')).toBe('ADMINISTRATIVE')
    expect(normalizeStaffCategory('', 'Lab Instructor')).toBe('TECHNICAL_LAB')
    expect(normalizeStaffCategory('', 'Office Clerk')).toBe('ADMINISTRATIVE')
    expect(normalizeStaffCategory('', 'Attender')).toBe('NON_TEACHING')
    expect(normalizeStaffCategory('', 'Assistant Professor')).toBe('TEACHING')
  })

  it('classifies portal readiness accurately for linked, PIN-ready, and missing-PIN staff', () => {
    expect(formatStaffPortalReadiness(true, true).label).toBe('Active (Linked)')
    expect(formatStaffPortalReadiness(false, true).label).toBe('Ready for 1st PIN Login')
    expect(formatStaffPortalReadiness(false, false).label).toBe('PIN Missing')
  })

  it('builds a BOM-prefixed CSV and parses bulk staff imports with auto-PIN generation', () => {
    const csv = buildStaffPinCsv([
      {
        employee_code: 'EC2619',
        full_name: 'Ms. Anupama T',
        staff_category: 'TEACHING',
        designation: 'Assistant Professor',
        department_label: 'ECE',
        branch_label: 'EC',
        email: null,
        phone: null,
        staff_pin: '4821',
        user_id: null,
        is_active: true,
      },
    ])
    expect(csv.startsWith('\uFEFFStaff_Code,')).toBe(true)
    expect(csv).toContain('"EC2619","Ms. Anupama T","TEACHING"')
    expect(csv).toContain('"4821","Ready for 1st PIN Login","ACTIVE"')

    const parsed = parseBulkStaffCsvRows(
      [
        {
          employee_code: 'OFF01',
          full_name: 'Suresh N',
          designation: 'Exam Section Clerk',
          category: 'OFFICE',
          department: 'COE OFFICE',
          branch: 'ADMIN',
        },
        { employee_code: '', full_name: 'Blank Code' },
      ],
      () => '7788'
    )
    expect(parsed.skipped).toBe(1)
    expect(parsed.valid).toHaveLength(1)
    expect(parsed.valid[0].staff_category).toBe('ADMINISTRATIVE')
    expect(parsed.valid[0].staff_pin).toBe('7788')
  })
})
