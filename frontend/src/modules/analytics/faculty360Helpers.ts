import type {
  Faculty360AllocationItem,
  Faculty360LeaveItem,
  Faculty360RemunerationBill,
  Faculty360ResearchRecord,
  FacultyStaffDirectoryItem,
  ResearchRecordType,
  StaffCategoryType,
} from '@/types/analytics'

export const STAFF_CATEGORY_BADGES: Record<StaffCategoryType, { label: string; short: string; cls: string; dot: string }> = {
  TEACHING: { label: 'Teaching Faculty', short: 'Teaching', cls: 'bg-indigo-100 text-indigo-800', dot: 'bg-indigo-500' },
  TECHNICAL_LAB: { label: 'Technical / Lab Staff', short: 'Tech / Lab', cls: 'bg-teal-100 text-teal-800', dot: 'bg-teal-500' },
  ADMINISTRATIVE: { label: 'Office / Administrative', short: 'Office / Admin', cls: 'bg-amber-100 text-amber-900', dot: 'bg-amber-500' },
  NON_TEACHING: { label: 'Non-Teaching / Support', short: 'Non-Teaching', cls: 'bg-slate-200 text-slate-800', dot: 'bg-slate-500' },
}

export const RND_TYPE_META: Record<ResearchRecordType, { label: string; badgeCls: string }> = {
  JOURNAL: { label: 'Journal Paper', badgeCls: 'bg-indigo-100 text-indigo-800' },
  CONFERENCE: { label: 'Conference Paper', badgeCls: 'bg-sky-100 text-sky-800' },
  PATENT: { label: 'Patent', badgeCls: 'bg-purple-100 text-purple-800' },
  FUNDED_GRANT: { label: 'Funded Grant / Project', badgeCls: 'bg-emerald-100 text-emerald-800' },
  BOOK_CHAPTER: { label: 'Book / Chapter', badgeCls: 'bg-amber-100 text-amber-900' },
  FDP_WORKSHOP: { label: 'FDP / Workshop', badgeCls: 'bg-teal-100 text-teal-800' },
  PHD_GUIDANCE: { label: 'PhD Guidance', badgeCls: 'bg-rose-100 text-rose-800' },
  AWARD: { label: 'Award / Recognition', badgeCls: 'bg-orange-100 text-orange-800' },
}

export function filterStaffDirectory(
  directory: FacultyStaffDirectoryItem[],
  filters: {
    search: string
    department: string
    category: 'ALL' | StaffCategoryType
    status: 'ALL' | 'ACTIVE' | 'INACTIVE'
  }
): FacultyStaffDirectoryItem[] {
  const q = filters.search.trim().toLowerCase()
  return directory.filter((item) => {
    if (filters.category !== 'ALL' && item.staff_category !== filters.category) return false
    if (filters.status === 'ACTIVE' && !item.is_active) return false
    if (filters.status === 'INACTIVE' && item.is_active) return false
    if (filters.department !== 'ALL') {
      const deptKey = (item.branch_label || item.unit_code || item.department_label || 'GEN').toUpperCase()
      if (deptKey !== filters.department) return false
    }
    if (q) {
      const hay = `${item.full_name} ${item.employee_code} ${item.designation} ${item.department_label} ${item.branch_label} ${item.email ?? ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
}

export function computeLeaveDaysInclusive(startIso: string, endIso: string): number {
  const s = new Date(`${startIso}T00:00:00Z`).getTime()
  const e = new Date(`${endIso}T00:00:00Z`).getTime()
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 0
  return Math.floor((e - s) / 86_400_000) + 1
}

export function summarizeLeaveLogs(leaves: Faculty360LeaveItem[]): {
  entries: number
  totalDays: number
} {
  const active = leaves.filter((l) => l.status !== 'CANCELLED')
  const totalDays = active.reduce((sum, l) => sum + computeLeaveDaysInclusive(l.start_date, l.end_date), 0)
  return { entries: active.length, totalDays }
}

export function summarizeTeachingDelivery(allocations: Faculty360AllocationItem[]): {
  totalSections: number
  totalSessions: number
  totalHours: number
  lessonCompletionPct: number | null
  cieApprovedCount: number
} {
  const totalSections = allocations.length
  const totalSessions = allocations.reduce((s, a) => s + Number(a.sessions_logged || 0), 0)
  const totalHours = Number(
    allocations.reduce((s, a) => s + Number(a.hours_logged || 0), 0).toFixed(1)
  )
  const topicsTotal = allocations.reduce((s, a) => s + Number(a.lesson_topics_total || 0), 0)
  const topicsDone = allocations.reduce((s, a) => s + Number(a.lesson_topics_completed || 0), 0)
  const lessonCompletionPct =
    topicsTotal > 0 ? Math.round((topicsDone / topicsTotal) * 100) : null
  const cieApprovedCount = allocations.filter((a) => a.cie_status === 'APPROVED').length
  return { totalSections, totalSessions, totalHours, lessonCompletionPct, cieApprovedCount }
}

export function summarizeRemunerationBills(bills: Faculty360RemunerationBill[]): {
  totalBills: number
  totalNet: number
  paidNet: number
  pendingNet: number
} {
  const valid = bills.filter((b) => b.status !== 'CANCELLED')
  const totalNet = Number(valid.reduce((s, b) => s + Number(b.net_payable || 0), 0).toFixed(2))
  const paidNet = Number(
    valid
      .filter((b) => b.status === 'PAID')
      .reduce((s, b) => s + Number(b.net_payable || 0), 0)
      .toFixed(2)
  )
  const pendingNet = Number(Math.max(0, totalNet - paidNet).toFixed(2))
  return { totalBills: valid.length, totalNet, paidNet, pendingNet }
}

export function summarizeResearchRecords(records: Faculty360ResearchRecord[]): {
  total: number
  verified: number
  pending: number
  publications: number
  patents: number
  fdps: number
  grantsTotal: number
} {
  const valid = records.filter((r) => r.verification_status !== 'REJECTED')
  return {
    total: valid.length,
    verified: valid.filter((r) => r.verification_status === 'VERIFIED').length,
    pending: valid.filter((r) => r.verification_status === 'PENDING').length,
    publications: valid.filter((r) => ['JOURNAL', 'CONFERENCE', 'BOOK_CHAPTER'].includes(r.record_type)).length,
    patents: valid.filter((r) => r.record_type === 'PATENT').length,
    fdps: valid.filter((r) => r.record_type === 'FDP_WORKSHOP').length,
    grantsTotal: Number(valid.reduce((s, r) => s + Number(r.grant_amount || 0), 0).toFixed(2)),
  }
}

function csvCell(val: string | number | null | undefined): string {
  return `"${String(val ?? '').replace(/"/g, '""')}"`
}

export function buildResearchNaacCsv(
  staff: { employee_code: string; full_name: string; department_label: string },
  records: Faculty360ResearchRecord[]
): string {
  const header = [
    'Employee_Code',
    'Faculty_Name',
    'Department',
    'Category',
    'Title',
    'Journal_Agency_Venue',
    'Indexing_Level',
    'Academic_Year',
    'Date',
    'DOI_Patent_Ref',
    'Grant_Amount_INR',
    'Role',
    'Verification_Status',
  ].join(',')

  const lines = records.map((r) =>
    [
      csvCell(staff.employee_code),
      csvCell(staff.full_name),
      csvCell(staff.department_label),
      csvCell(RND_TYPE_META[r.record_type]?.label ?? r.record_type),
      csvCell(r.title),
      csvCell(r.venue_or_agency ?? ''),
      csvCell(r.indexing_or_level ?? ''),
      csvCell(r.academic_year ?? ''),
      csvCell(r.event_date ?? ''),
      csvCell(r.doi_or_ref ?? ''),
      csvCell(r.grant_amount ?? ''),
      csvCell(r.role_label ?? ''),
      csvCell(r.verification_status),
    ].join(',')
  )

  return '\uFEFF' + [header, ...lines].join('\r\n')
}
