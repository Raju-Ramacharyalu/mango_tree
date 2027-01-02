export type StaffCategoryCode = 'TEACHING' | 'NON_TEACHING' | 'TECHNICAL_LAB' | 'ADMINISTRATIVE'

export const STAFF_CATEGORY_OPTIONS: ReadonlyArray<{
  value: StaffCategoryCode
  label: string
  short: string
  badgeCls: string
}> = [
  { value: 'TEACHING', label: 'Teaching Faculty', short: 'Teaching', badgeCls: 'bg-indigo-100 text-indigo-800' },
  { value: 'TECHNICAL_LAB', label: 'Technical / Lab Staff', short: 'Tech / Lab', badgeCls: 'bg-teal-100 text-teal-800' },
  { value: 'ADMINISTRATIVE', label: 'Office / Administrative', short: 'Office / Admin', badgeCls: 'bg-amber-100 text-amber-900' },
  { value: 'NON_TEACHING', label: 'Non-Teaching / Support', short: 'Non-Teaching', badgeCls: 'bg-slate-200 text-slate-800' },
]

export function normalizeStaffCategory(raw: string | null | undefined, designation?: string | null): StaffCategoryCode {
  const up = String(raw ?? '').trim().toUpperCase().replace(/[\s/-]+/g, '_')
  if (up === 'TEACHING' || up === 'FACULTY') return 'TEACHING'
  if (up === 'TECHNICAL_LAB' || up === 'TECHNICAL' || up === 'LAB' || up === 'LAB_STAFF') return 'TECHNICAL_LAB'
  if (up === 'ADMINISTRATIVE' || up === 'ADMIN' || up === 'OFFICE' || up === 'NON_TEACHING_ADMIN') return 'ADMINISTRATIVE'
  if (up === 'NON_TEACHING' || up === 'SUPPORT' || up === 'NONTEACHING') return 'NON_TEACHING'

  const d = String(designation ?? '').toLowerCase()
  if (/(lab\s*instructor|lab\s*assistant|technician|programmer|workshop)/.test(d)) return 'TECHNICAL_LAB'
  if (/(clerk|office|account|librar|superintendent|registrar|counselor|reception|admin|hr\b)/.test(d) && !/(prof|dean|hod|principal|director)/.test(d)) {
    return 'ADMINISTRATIVE'
  }
  if (/(attender|peon|driver|security|helper|watchman|nurse|store)/.test(d)) return 'NON_TEACHING'
  return 'TEACHING'
}

export function generateFourDigitPin(): string {
  return String(1000 + Math.floor(Math.random() * 9000))
}

export function sanitizeStaffPinInput(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6)
}

export function formatStaffPortalReadiness(
  hasPortalUser: boolean,
  hasPin: boolean
): { label: string; tone: 'emerald' | 'amber' | 'rose' } {
  if (hasPortalUser) {
    return { label: 'Active (Linked)', tone: 'emerald' }
  }
  if (hasPin) {
    return { label: 'Ready for 1st PIN Login', tone: 'amber' }
  }
  return { label: 'PIN Missing', tone: 'rose' }
}

export interface StaffPinExportRow {
  employee_code: string
  full_name: string
  designation: string
  staff_category?: string | null
  department_label?: string | null
  branch_label?: string | null
  email?: string | null
  phone?: string | null
  staff_pin?: string | null
  user_id?: string | null
  is_active: boolean
}

function csvCell(val: string | number | null | undefined): string {
  const s = String(val ?? '')
  return `"${s.replace(/"/g, '""')}"`
}

export function buildStaffPinCsv(rows: StaffPinExportRow[]): string {
  const header = [
    'Staff_Code',
    'Full_Name',
    'Category',
    'Designation',
    'Department',
    'Branch',
    'Email',
    'Phone',
    'Portal_4Digit_PIN',
    'Portal_Status',
    'Active_Status',
  ].join(',')

  const lines = rows.map((r) => {
    const pin = (r.staff_pin ?? '').trim()
    const status = formatStaffPortalReadiness(Boolean(r.user_id), Boolean(pin)).label
    return [
      csvCell(r.employee_code),
      csvCell(r.full_name),
      csvCell(normalizeStaffCategory(r.staff_category, r.designation)),
      csvCell(r.designation),
      csvCell(r.department_label ?? ''),
      csvCell(r.branch_label ?? ''),
      csvCell(r.email ?? ''),
      csvCell(r.phone ?? ''),
      csvCell(pin),
      csvCell(status),
      csvCell(r.is_active ? 'ACTIVE' : 'INACTIVE'),
    ].join(',')
  })

  return '\uFEFF' + [header, ...lines].join('\r\n')
}

export interface ParsedBulkStaffRow {
  employee_code: string
  full_name: string
  designation: string
  staff_category: StaffCategoryCode
  department_label: string | null
  branch_label: string | null
  email: string | null
  phone: string | null
  is_evaluator: boolean
  staff_pin: string
}

export function parseBulkStaffCsvRows(
  rawRows: Array<Record<string, unknown>>,
  pinFactory: () => string = generateFourDigitPin
): { valid: ParsedBulkStaffRow[]; skipped: number } {
  const valid: ParsedBulkStaffRow[] = []
  let skipped = 0

  for (const row of rawRows) {
    const norm: Record<string, string> = {}
    for (const [k, v] of Object.entries(row)) {
      norm[k.trim().toLowerCase().replace(/[\s-]+/g, '_')] = String(v ?? '').trim()
    }
    const code = (norm.employee_code || norm.staff_code || norm.emp_code || norm.id || '').toUpperCase()
    const name = norm.full_name || norm.name || norm.staff_name || ''
    const designation = norm.designation || norm.role || 'Staff'
    if (!code || !name) {
      skipped += 1
      continue
    }
    const cat = normalizeStaffCategory(norm.staff_category || norm.category, designation)
    const rawPin = sanitizeStaffPinInput(norm.staff_pin || norm.pin || norm.portal_4digit_pin || '')
    const evalRaw = (norm.is_evaluator || norm.evaluator || '').toLowerCase()
    valid.push({
      employee_code: code,
      full_name: name,
      designation,
      staff_category: cat,
      department_label: (norm.department_label || norm.department || norm.dept || '').toUpperCase() || null,
      branch_label: (norm.branch_label || norm.branch || norm.unit || '').toUpperCase() || null,
      email: (norm.email || '').toLowerCase() || null,
      phone: norm.phone || norm.mobile || null,
      is_evaluator: evalRaw === 'yes' || evalRaw === 'true' || evalRaw === '1',
      staff_pin: rawPin.length >= 4 ? rawPin : pinFactory(),
    })
  }

  return { valid, skipped }
}
