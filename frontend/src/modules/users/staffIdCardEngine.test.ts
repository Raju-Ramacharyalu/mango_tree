import { describe, expect, it } from 'vitest'
import {
  buildStaffIdDocumentTitle,
  groupStaffIdCards,
  paginateStaffIdCardsForA4,
  sortStaffIdCards,
  type StaffIdCardPayload,
} from './staffIdCardEngine'

const sampleStaff: StaffIdCardPayload[] = [
  {
    id: '1',
    employee_code: 'OFF02',
    full_name: 'Suresh N',
    designation: 'Office Clerk',
    staff_category: 'ADMINISTRATIVE',
    department_label: 'COE OFFICE',
    branch_label: 'ADMIN',
  },
  {
    id: '2',
    employee_code: 'EC2619',
    full_name: 'Ms. Anupama T',
    designation: 'Assistant Professor',
    staff_category: 'TEACHING',
    department_label: 'ECE',
    branch_label: 'EC',
  },
  {
    id: '3',
    employee_code: 'CS2402',
    full_name: 'Dr. Kiran Kumar',
    designation: 'Professor',
    staff_category: 'TEACHING',
    department_label: 'CSE',
    branch_label: 'CS',
  },
  {
    id: '4',
    employee_code: 'CS2401',
    full_name: 'Dr. Asha Rao',
    designation: 'Professor',
    staff_category: 'TEACHING',
    department_label: 'CSE',
    branch_label: 'CS',
  },
]

describe('staffIdCardEngine', () => {
  it('sorts cards by category rank, branch/unit, and employee code numerically', () => {
    expect(sortStaffIdCards(sampleStaff).map((c) => c.employee_code)).toEqual([
      'CS2401',
      'CS2402',
      'EC2619',
      'OFF02',
    ])
  })

  it('groups cards by category + unit and paginates 12-up A4 sheets cleanly', () => {
    const groups = groupStaffIdCards(sampleStaff)
    expect(groups.map((g) => `${g.category}:${g.unit_code}:${g.cards.length}`)).toEqual([
      'TEACHING:CS:2',
      'TEACHING:EC:1',
      'ADMINISTRATIVE:ADMIN:1',
    ])

    const splitPages = paginateStaffIdCardsForA4(sampleStaff, { splitByGroup: true })
    expect(splitPages).toHaveLength(3)
    expect(splitPages[0].sheetLabel).toBe('FACULTY · CS')
    expect(splitPages[2].sheetLabel).toBe('ADMIN / OFFICE · ADMIN')

    const combinedPages = paginateStaffIdCardsForA4(sampleStaff, { splitByGroup: false })
    expect(combinedPages).toHaveLength(1)
    expect(combinedPages[0].cards).toHaveLength(4)
  })

  it('builds clean filenames for single and batch Staff ID exports', () => {
    expect(
      buildStaffIdDocumentTitle({ categoryFilter: 'ALL', deptFilter: 'ALL', count: 1, singleCode: 'EC2619' })
    ).toBe('Staff_ID_EC2619')
    expect(
      buildStaffIdDocumentTitle({ categoryFilter: 'TEACHING', deptFilter: 'EC', count: 18 })
    ).toBe('Staff_ID_Cards_TEACHING_EC_18')
  })
})
