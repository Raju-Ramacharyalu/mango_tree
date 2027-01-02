import { describe, expect, it } from 'vitest'
import {
  computeLeaveDaysInclusive,
  filterStaffDirectory,
  summarizeLeaveLogs,
  summarizeRemunerationBills,
  summarizeTeachingDelivery,
} from './faculty360Helpers'
import type { FacultyStaffDirectoryItem } from '@/types/analytics'

const sampleDir: FacultyStaffDirectoryItem[] = [
  {
    id: '1',
    employee_code: 'CS2401',
    full_name: 'Dr. Asha Rao',
    email: 'asha@amc.edu',
    phone: null,
    designation: 'Professor',
    department_label: 'Computer Science',
    branch_label: 'CS',
    unit_code: 'CS',
    unit_name: 'Computer Science',
    is_evaluator: true,
    is_active: true,
    has_pin: true,
    has_portal_user: true,
    payee_group: 'INTERNAL_FACULTY',
    staff_category: 'TEACHING',
    allocations_count: 3,
    exam_duties_count: 5,
  },
  {
    id: '2',
    employee_code: 'ADM09',
    full_name: 'Ramesh Kumar',
    email: 'ramesh@amc.edu',
    phone: null,
    designation: 'Office Superintendent',
    department_label: 'Front Office',
    branch_label: 'ADMIN',
    unit_code: 'ADMIN',
    unit_name: 'Front Office',
    is_evaluator: false,
    is_active: true,
    has_pin: false,
    has_portal_user: true,
    payee_group: 'INTERNAL_NON_TEACHING',
    staff_category: 'NON_TEACHING',
    allocations_count: 0,
    exam_duties_count: 2,
  },
]

describe('faculty360Helpers', () => {
  it('filters teaching & non-teaching staff by category, department, status, and search text', () => {
    expect(
      filterStaffDirectory(sampleDir, { search: '', department: 'ALL', category: 'NON_TEACHING', status: 'ACTIVE' })
    ).toHaveLength(1)
    expect(
      filterStaffDirectory(sampleDir, { search: 'cs2401', department: 'CS', category: 'TEACHING', status: 'ALL' })[0]
        .full_name
    ).toBe('Dr. Asha Rao')
  })

  it('computes inclusive leave days and ignores cancelled leaves', () => {
    expect(computeLeaveDaysInclusive('2026-10-01', '2026-10-01')).toBe(1)
    expect(computeLeaveDaysInclusive('2026-10-01', '2026-10-03')).toBe(3)
    const sum = summarizeLeaveLogs([
      { id: 'l1', start_date: '2026-10-01', end_date: '2026-10-03', leave_type: 'CASUAL', reason: null, status: 'APPROVED' },
      { id: 'l2', start_date: '2026-10-10', end_date: '2026-10-12', leave_type: 'MEDICAL', reason: null, status: 'CANCELLED' },
    ])
    expect(sum).toEqual({ entries: 1, totalDays: 3 })
  })

  it('summarizes teaching delivery metrics and remuneration settlement split', () => {
    const teach = summarizeTeachingDelivery([
      {
        id: 'a1',
        academic_year: '2026-27',
        term: 'ODD',
        program_code: 'CS',
        program_name: 'CSE',
        semester_number: 3,
        section_name: 'A',
        course_code: 'BCS301',
        course_title: 'DSA',
        credits: 4,
        is_active: true,
        sessions_logged: 24,
        hours_logged: 28.5,
        avg_attendance_pct: 84,
        last_session_date: '2026-11-12',
        lesson_topics_total: 40,
        lesson_topics_completed: 30,
        cie_status: 'APPROVED',
        cie_submitted_at: null,
        cie_approved_at: null,
      },
    ])
    expect(teach).toEqual({
      totalSections: 1,
      totalSessions: 24,
      totalHours: 28.5,
      lessonCompletionPct: 75,
      cieApprovedCount: 1,
    })

    const rem = summarizeRemunerationBills([
      {
        id: 'b1',
        bill_number: 'REM-001',
        cycle_code: 'C15',
        gross_amount: 3000,
        allowance_amount: 500,
        deduction_amount: 0,
        net_payable: 3500,
        status: 'PAID',
        payment_mode: 'NEFT',
        payment_reference: 'UTR1',
        paid_at: '2026-12-01',
        settlement_batch_code: 'B1',
        created_at: '2026-11-28',
      },
      {
        id: 'b2',
        bill_number: 'REM-002',
        cycle_code: 'C16',
        gross_amount: 2000,
        allowance_amount: 0,
        deduction_amount: 0,
        net_payable: 2000,
        status: 'COE_VERIFIED',
        payment_mode: null,
        payment_reference: null,
        paid_at: null,
        settlement_batch_code: null,
        created_at: '2026-12-20',
      },
    ])
    expect(rem).toEqual({ totalBills: 2, totalNet: 5500, paidNet: 3500, pendingNet: 2000 })
  })
})
