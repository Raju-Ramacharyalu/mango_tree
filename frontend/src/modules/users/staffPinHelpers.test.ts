import { describe, expect, it } from 'vitest'
import {
  buildStaffPinCsv,
  formatStaffPortalReadiness,
  generateFourDigitPin,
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

  it('classifies portal readiness accurately for linked, PIN-ready, and missing-PIN staff', () => {
    expect(formatStaffPortalReadiness(true, true).label).toBe('Active (Linked)')
    expect(formatStaffPortalReadiness(false, true).label).toBe('Ready for 1st PIN Login')
    expect(formatStaffPortalReadiness(false, false).label).toBe('PIN Missing')
  })

  it('builds a BOM-prefixed CSV with staff PINs and portal status', () => {
    const csv = buildStaffPinCsv([
      {
        employee_code: 'EC2619',
        full_name: 'Ms. Anupama T',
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
    expect(csv).toContain('"EC2619","Ms. Anupama T"')
    expect(csv).toContain('"4821","Ready for 1st PIN Login","ACTIVE"')
  })
})
