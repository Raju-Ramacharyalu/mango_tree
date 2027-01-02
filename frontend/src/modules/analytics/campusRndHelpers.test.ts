import { describe, expect, it } from 'vitest'
import {
  aggregateCampusRndByDepartment,
  buildNaacCriterion3MasterCsv,
  filterCampusRndRows,
  type EnrichedCampusRndRow,
} from './campusRndHelpers'

const sampleRows: EnrichedCampusRndRow[] = [
  {
    id: 'r1',
    staff_profile_id: 's1',
    employee_code: 'CS2401',
    full_name: 'Dr. Asha Rao',
    designation: 'Professor',
    department_label: 'Computer Science & Engineering',
    branch_code: 'CS',
    staff_category: 'TEACHING',
    record_type: 'JOURNAL',
    title: 'Deep Learning for OMR Sheet Verification',
    venue_or_agency: 'IEEE Access',
    indexing_or_level: 'SCIE',
    academic_year: '2026-27',
    event_date: '2026-10-12',
    doi_or_ref: '10.1109/ACCESS.2026',
    grant_amount: null,
    role_label: 'First Author',
    remarks: null,
    verification_status: 'VERIFIED',
    verified_at: '2026-10-15',
    created_at: '2026-10-12',
  },
  {
    id: 'r2',
    staff_profile_id: 's1',
    employee_code: 'CS2401',
    full_name: 'Dr. Asha Rao',
    designation: 'Professor',
    department_label: 'Computer Science & Engineering',
    branch_code: 'CS',
    staff_category: 'TEACHING',
    record_type: 'FUNDED_GRANT',
    title: 'Autonomous Assessment Lab',
    venue_or_agency: 'VGST',
    indexing_or_level: 'State Govt',
    academic_year: '2026-27',
    event_date: '2026-11-01',
    doi_or_ref: 'VGST/2026/05',
    grant_amount: 450000,
    role_label: 'PI',
    remarks: null,
    verification_status: 'PENDING',
    verified_at: null,
    created_at: '2026-11-01',
  },
  {
    id: 'r3',
    staff_profile_id: 's2',
    employee_code: 'EC2619',
    full_name: 'Ms. Anupama T',
    designation: 'Assistant Professor',
    department_label: 'Electronics & Communication',
    branch_code: 'EC',
    staff_category: 'TEACHING',
    record_type: 'FDP_WORKSHOP',
    title: 'VLSI Design Automation FDP',
    venue_or_agency: 'AICTE ATAL',
    indexing_or_level: 'National',
    academic_year: '2025-26',
    event_date: '2026-02-10',
    doi_or_ref: 'ATAL/2026/99',
    grant_amount: null,
    role_label: 'Participant',
    remarks: null,
    verification_status: 'VERIFIED',
    verified_at: '2026-02-12',
    created_at: '2026-02-10',
  },
  {
    id: 'r4',
    staff_profile_id: 's2',
    employee_code: 'EC2619',
    full_name: 'Ms. Anupama T',
    designation: 'Assistant Professor',
    department_label: 'Electronics & Communication',
    branch_code: 'EC',
    staff_category: 'TEACHING',
    record_type: 'PATENT',
    title: 'Rejected Duplicate Patent',
    venue_or_agency: 'IPO',
    indexing_or_level: 'Filed',
    academic_year: '2026-27',
    event_date: null,
    doi_or_ref: null,
    grant_amount: null,
    role_label: null,
    remarks: null,
    verification_status: 'REJECTED',
    verified_at: null,
    created_at: '2026-11-10',
  },
]

describe('campusRndHelpers', () => {
  it('filters records by status, academic year, branch, type, and search term', () => {
    expect(
      filterCampusRndRows(sampleRows, {
        academicYear: 'ALL',
        branch: 'ALL',
        recordType: 'ALL',
        status: 'NON_REJECTED',
        search: '',
      })
    ).toHaveLength(3)

    expect(
      filterCampusRndRows(sampleRows, {
        academicYear: '2026-27',
        branch: 'CS',
        recordType: 'JOURNAL',
        status: 'VERIFIED',
        search: 'ieee',
      })
    ).toHaveLength(1)
  })

  it('aggregates department-wise NAAC metrics and ignores rejected rows', () => {
    const { departments, totals } = aggregateCampusRndByDepartment(sampleRows)
    expect(totals).toEqual({
      total: 3,
      verified: 2,
      pending: 1,
      journals: 1,
      conferences: 0,
      patents: 0,
      grantsCount: 1,
      grantsAmount: 450000,
      books: 0,
      fdps: 1,
      phdAwards: 0,
      contributingFaculty: 2,
    })
    expect(departments).toHaveLength(2)
    expect(departments[0].branch_code).toBe('CS')
    expect(departments[0].faculty_count).toBe(1)
    expect(departments[0].grants_amount).toBe(450000)
  })

  it('exports a BOM-prefixed NAAC Criterion 3 master CSV', () => {
    const csv = buildNaacCriterion3MasterCsv(sampleRows.slice(0, 2))
    expect(csv.startsWith('\uFEFFAcademic_Year,Branch_Code,Department,')).toBe(true)
    expect(csv).toContain('"2026-27","CS","Computer Science & Engineering","CS2401"')
    expect(csv).toContain('"450000"')
  })
})
