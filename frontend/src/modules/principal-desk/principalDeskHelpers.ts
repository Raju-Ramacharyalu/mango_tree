export type CircularDocType = 'CIRCULAR' | 'OFFICE_ORDER' | 'MEMO' | 'NOTICE'
export type CircularAudience = 'ALL' | 'FACULTY' | 'NON_TEACHING' | 'HODS' | 'STUDENTS'
export type CircularPriority = 'NORMAL' | 'IMPORTANT' | 'URGENT'
export type CircularStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'

export type TapalEntryType = 'INWARD' | 'OUTWARD'
export type TapalStatus = 'OPEN' | 'IN_PROGRESS' | 'CLOSED'
export type TapalPriority = 'NORMAL' | 'HIGH' | 'URGENT'

export interface PrincipalBriefMetrics {
  active_students: number
  total_active_staff: number
  teaching_count: number
  technical_lab_count: number
  admin_staff_count: number
  non_teaching_count: number
  fsr_ratio: number | null
  staff_on_leave_today: number
  pending_leaves_count: number
  pending_rnd_count: number
  pending_vacancies_count: number
  pending_hr_offers_count: number
  pending_indents_count: number
  pending_results_publish_count: number
  published_circulars_count: number
  open_tapal_count: number
  overdue_tapal_count: number
}

export interface PrincipalCircularRow {
  id: string
  ref_number: string
  doc_type: CircularDocType
  academic_year: string
  issue_date: string
  subject: string
  body_text: string
  target_audience: CircularAudience
  priority: CircularPriority
  status: CircularStatus
  copy_to_list: string | null
  signatory_label: string
  include_signature: boolean
  published_at: string | null
  created_at: string
}

export interface PrincipalTapalRow {
  id: string
  entry_type: TapalEntryType
  register_number: string
  entry_date: string
  source_body: string
  counterparty_name: string
  letter_ref_no: string | null
  subject: string
  assigned_to_label: string | null
  due_date: string | null
  priority: TapalPriority
  status: TapalStatus
  action_notes: string | null
  closed_at: string | null
  created_at: string
}

export const CIRCULAR_DOC_LABELS: Record<CircularDocType, string> = {
  CIRCULAR: 'Circular',
  OFFICE_ORDER: 'Office Order',
  MEMO: 'Official Memo',
  NOTICE: 'Campus Notice',
}

export const AUDIENCE_LABELS: Record<CircularAudience, string> = {
  ALL: 'All Staff & Students',
  FACULTY: 'Teaching Faculty',
  NON_TEACHING: 'Non-Teaching & Office Staff',
  HODS: 'HODs, Deans & Leads',
  STUDENTS: 'Students',
}

export function computeTotalPendingApprovals(metrics: Partial<PrincipalBriefMetrics> | null | undefined): number {
  if (!metrics) return 0
  return (
    Number(metrics.pending_leaves_count ?? 0) +
    Number(metrics.pending_rnd_count ?? 0) +
    Number(metrics.pending_vacancies_count ?? 0) +
    Number(metrics.pending_hr_offers_count ?? 0) +
    Number(metrics.pending_indents_count ?? 0)
  )
}

export function buildNextTapalRegisterNo(
  entryType: TapalEntryType,
  existingRegisterNumbers: string[],
  yearTwoDigits: string
): string {
  const prefix = entryType === 'INWARD' ? 'INW' : 'OUT'
  const cleanYr = yearTwoDigits.replace(/\D/g, '').slice(-2) || '27'
  const pattern = new RegExp(`^${prefix}-${cleanYr}-(\\d+)$`, 'i')
  let maxSeq = 0
  for (const reg of existingRegisterNumbers) {
    const m = pattern.exec(reg.trim())
    if (m) {
      const n = Number(m[1])
      if (n > maxSeq) maxSeq = n
    }
  }
  return `${prefix}-${cleanYr}-${String(maxSeq + 1).padStart(4, '0')}`
}

export function classifyTapalDueStatus(
  dueDateIso: string | null | undefined,
  status: TapalStatus,
  todayIso: string
): 'CLOSED' | 'OVERDUE' | 'DUE_SOON' | 'ON_TRACK' {
  if (status === 'CLOSED') return 'CLOSED'
  if (!dueDateIso) return 'ON_TRACK'
  const dueMs = new Date(`${dueDateIso}T00:00:00Z`).getTime()
  const todayMs = new Date(`${todayIso}T00:00:00Z`).getTime()
  if (Number.isNaN(dueMs) || Number.isNaN(todayMs)) return 'ON_TRACK'
  const diffDays = Math.floor((dueMs - todayMs) / 86_400_000)
  if (diffDays < 0) return 'OVERDUE'
  if (diffDays <= 3) return 'DUE_SOON'
  return 'ON_TRACK'
}

function csvCell(v: string | number | null | undefined): string {
  return `"${String(v ?? '').replace(/"/g, '""')}"`
}

export function buildTapalCsv(rows: PrincipalTapalRow[]): string {
  const header = [
    'Register_No',
    'Type',
    'Date',
    'Body_Agency',
    'Sender_Recipient',
    'Letter_Ref_No',
    'Subject',
    'Assigned_Owner',
    'Due_Date',
    'Priority',
    'Status',
    'Action_Notes',
  ].join(',')

  const lines = rows.map((r) =>
    [
      csvCell(r.register_number),
      csvCell(r.entry_type),
      csvCell(r.entry_date),
      csvCell(r.source_body),
      csvCell(r.counterparty_name),
      csvCell(r.letter_ref_no ?? ''),
      csvCell(r.subject),
      csvCell(r.assigned_to_label ?? ''),
      csvCell(r.due_date ?? ''),
      csvCell(r.priority),
      csvCell(r.status),
      csvCell(r.action_notes ?? ''),
    ].join(',')
  )

  return '\uFEFF' + [header, ...lines].join('\r\n')
}
