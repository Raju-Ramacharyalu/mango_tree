import type { Faculty360ResearchRecord, ResearchRecordType } from '@/types/analytics'
import { RND_TYPE_META } from './faculty360Helpers'

export interface EnrichedCampusRndRow extends Faculty360ResearchRecord {
  staff_profile_id: string
  employee_code: string
  full_name: string
  designation: string
  department_label: string
  branch_code: string
  staff_category: string
}

export interface DeptRndSummaryRow {
  branch_code: string
  department_label: string
  faculty_count: number
  journals: number
  conferences: number
  patents: number
  grants_count: number
  grants_amount: number
  books: number
  fdps: number
  phd_awards: number
  verified_count: number
  pending_count: number
  total: number
}

export interface CampusRndTotals {
  total: number
  verified: number
  pending: number
  journals: number
  conferences: number
  patents: number
  grantsCount: number
  grantsAmount: number
  books: number
  fdps: number
  phdAwards: number
  contributingFaculty: number
}

export function filterCampusRndRows(
  rows: EnrichedCampusRndRow[],
  filters: {
    academicYear: string
    branch: string
    recordType: 'ALL' | ResearchRecordType
    status: 'NON_REJECTED' | 'VERIFIED' | 'PENDING' | 'ALL'
    search: string
  }
): EnrichedCampusRndRow[] {
  const q = filters.search.trim().toLowerCase()
  return rows.filter((r) => {
    if (filters.status === 'NON_REJECTED' && r.verification_status === 'REJECTED') return false
    if (filters.status === 'VERIFIED' && r.verification_status !== 'VERIFIED') return false
    if (filters.status === 'PENDING' && r.verification_status !== 'PENDING') return false
    if (filters.academicYear !== 'ALL' && (r.academic_year || 'Unspecified') !== filters.academicYear) return false
    if (filters.branch !== 'ALL' && r.branch_code !== filters.branch) return false
    if (filters.recordType !== 'ALL' && r.record_type !== filters.recordType) return false
    if (q) {
      const hay = `${r.employee_code} ${r.full_name} ${r.department_label} ${r.branch_code} ${r.title} ${r.venue_or_agency ?? ''} ${r.indexing_or_level ?? ''} ${r.doi_or_ref ?? ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
}

export function aggregateCampusRndByDepartment(rows: EnrichedCampusRndRow[]): {
  departments: DeptRndSummaryRow[]
  totals: CampusRndTotals
} {
  const map = new Map<string, DeptRndSummaryRow & { staffSet: Set<string> }>()
  const globalStaff = new Set<string>()

  const totals: CampusRndTotals = {
    total: 0,
    verified: 0,
    pending: 0,
    journals: 0,
    conferences: 0,
    patents: 0,
    grantsCount: 0,
    grantsAmount: 0,
    books: 0,
    fdps: 0,
    phdAwards: 0,
    contributingFaculty: 0,
  }

  for (const r of rows) {
    if (r.verification_status === 'REJECTED') continue
    const key = r.branch_code || 'GEN'
    let entry = map.get(key)
    if (!entry) {
      entry = {
        branch_code: key,
        department_label: r.department_label || key,
        faculty_count: 0,
        journals: 0,
        conferences: 0,
        patents: 0,
        grants_count: 0,
        grants_amount: 0,
        books: 0,
        fdps: 0,
        phd_awards: 0,
        verified_count: 0,
        pending_count: 0,
        total: 0,
        staffSet: new Set<string>(),
      }
      map.set(key, entry)
    }

    entry.staffSet.add(r.staff_profile_id)
    globalStaff.add(r.staff_profile_id)
    entry.total += 1
    totals.total += 1

    if (r.verification_status === 'VERIFIED') {
      entry.verified_count += 1
      totals.verified += 1
    } else if (r.verification_status === 'PENDING') {
      entry.pending_count += 1
      totals.pending += 1
    }

    const amt = Number(r.grant_amount || 0)
    switch (r.record_type) {
      case 'JOURNAL':
        entry.journals += 1
        totals.journals += 1
        break
      case 'CONFERENCE':
        entry.conferences += 1
        totals.conferences += 1
        break
      case 'PATENT':
        entry.patents += 1
        totals.patents += 1
        break
      case 'FUNDED_GRANT':
        entry.grants_count += 1
        totals.grantsCount += 1
        break
      case 'BOOK_CHAPTER':
        entry.books += 1
        totals.books += 1
        break
      case 'FDP_WORKSHOP':
        entry.fdps += 1
        totals.fdps += 1
        break
      case 'PHD_GUIDANCE':
      case 'AWARD':
        entry.phd_awards += 1
        totals.phdAwards += 1
        break
    }

    if (amt > 0) {
      entry.grants_amount = Number((entry.grants_amount + amt).toFixed(2))
      totals.grantsAmount = Number((totals.grantsAmount + amt).toFixed(2))
    }
  }

  totals.contributingFaculty = globalStaff.size
  const departments = Array.from(map.values())
    .map(({ staffSet, ...rest }) => ({ ...rest, faculty_count: staffSet.size }))
    .sort((a, b) => b.total - a.total || a.branch_code.localeCompare(b.branch_code))

  return { departments, totals }
}

function csvCell(val: string | number | null | undefined): string {
  return `"${String(val ?? '').replace(/"/g, '""')}"`
}

export function buildNaacCriterion3MasterCsv(rows: EnrichedCampusRndRow[]): string {
  const header = [
    'Academic_Year',
    'Branch_Code',
    'Department',
    'Employee_Code',
    'Faculty_Name',
    'Designation',
    'Staff_Category',
    'Record_Category',
    'Title',
    'Journal_Agency_Organizer',
    'Indexing_Level',
    'Event_Date',
    'DOI_Patent_Sanction_Ref',
    'Grant_Amount_INR',
    'Role',
    'Verification_Status',
  ].join(',')

  const lines = rows.map((r) =>
    [
      csvCell(r.academic_year ?? ''),
      csvCell(r.branch_code),
      csvCell(r.department_label),
      csvCell(r.employee_code),
      csvCell(r.full_name),
      csvCell(r.designation),
      csvCell(r.staff_category),
      csvCell(RND_TYPE_META[r.record_type]?.label ?? r.record_type),
      csvCell(r.title),
      csvCell(r.venue_or_agency ?? ''),
      csvCell(r.indexing_or_level ?? ''),
      csvCell(r.event_date ?? ''),
      csvCell(r.doi_or_ref ?? ''),
      csvCell(r.grant_amount ?? ''),
      csvCell(r.role_label ?? ''),
      csvCell(r.verification_status),
    ].join(',')
  )

  return '\uFEFF' + [header, ...lines].join('\r\n')
}
