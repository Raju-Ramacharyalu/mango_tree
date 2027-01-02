import type {
  Faculty360AllocationItem,
  Faculty360LeaveItem,
  Faculty360RemunerationBill,
  FacultyStaffDirectoryItem,
  StaffCategoryType,
} from '@/types/analytics'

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
