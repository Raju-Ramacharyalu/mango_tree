import { describe, expect, it } from 'vitest'
import {
  buildResearchNaacCsv,
  computeLeaveDaysInclusive,
  filterStaffDirectory,
  summarizeLeaveLogs,
  summarizeRemunerationBills,
  summarizeResearchRecords,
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
    staff_category: 'ADMINISTRATIVE',
    allocations_count: 0,
    exam_duties_count: 2,
  },
]

describe('faculty360Helpers', () => {
  it('filters teaching & administrative staff by category, department, status, and search text', () => {
    expect(
      filterStaffDirectory(sampleDir, { search: '', department: 'ALL', category: 'ADMINISTRATIVE', status: 'ACTIVE' })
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

  it('summarizes teaching delivery, remuneration bills, and R&D / NAAC export', () => {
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
    expect(teach.lessonCompletionPct).toBe(75)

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
    ])
    expect(rem.paidNet).toBe(3500)

    const rndRecords = [
      {
        id: 'r1',
        record_type: 'JOURNAL' as const,
        title: 'AI in Autonomous Grading',
        venue_or_agency: 'IEEE Access',
        indexing_or_level: 'SCIE',
        academic_year: '2026-27',
        event_date: '2026-09-12',
        doi_or_ref: '10.1109/ACCESS.123',
        grant_amount: null,
        role_label: 'First Author',
        remarks: null,
        verification_status: 'VERIFIED' as const,
        verified_at: '2026-09-15',
        created_at: '2026-09-12',
      },
      {
        id: 'r2',
        record_type: 'FUNDED_GRANT' as const,
        title: 'Smart Campus IoT Lab',
        venue_or_agency: 'VGST Karnataka',
        indexing_or_level: 'State Govt',
        academic_year: '2026-27',
        event_date: '2026-10-01',
        doi_or_ref: 'VGST/2026/09',
        grant_amount: 500000,
        role_label: 'PI',
        remarks: null,
        verification_status: 'PENDING' as const,
        verified_at: null,
        created_at: '2026-10-01',
      },
    ]
    const rndSum = summarizeResearchRecords(rndRecords)
    expect(rndSum).toEqual({
      total: 2,
      verified: 1,
      pending: 1,
      publications: 1,
      patents: 0,
      fdps: 0,
      grantsTotal: 500000,
    })

    const csv = buildResearchNaacCsv(
      { employee_code: 'CS2401', full_name: 'Dr. Asha Rao', department_label: 'CSE' },
      rndRecords
    )
    expect(csv.startsWith('\uFEFFEmployee_Code,')).toBe(true)
    expect(csv).toContain('"IEEE Access","SCIE"')
  })
})
