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
