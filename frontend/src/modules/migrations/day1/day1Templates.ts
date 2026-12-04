import JSZip from 'jszip'

export type Day1DatasetId =
  | 'STUDENT_LIFECYCLE'
  | 'HISTORICAL_RESULTS'
  | 'FACULTY_ALLOCATIONS'
  | 'COURSE_REGISTRATIONS'
  | 'EXAM_ROOMS'
  | 'PAYEE_BANK_DIRECTORY'
  | 'FEE_OPENING_BALANCES'

export interface Day1DatasetSpec {
  id: Day1DatasetId
  step: number
  title: string
  shortLabel: string
  description: string
  fileName: string
  headers: string[]
  requiredHeaders: string[]
  sampleRows: string[][]
  notes: string
}

export interface Day1PreviewRow {
  rowNumber: number
  raw: Record<string, string>
  normalized: Record<string, unknown>
  status: 'READY' | 'ERROR'
  message: string
}

export const DAY1_DATASETS: ReadonlyArray<Day1DatasetSpec> = [
  {
    id: 'STUDENT_LIFECYCLE',
    step: 1,
    title: 'Student Lifecycle, Current Semester & Sections (3rd/5th/7th, Detained, Graduated)',
    shortLabel: '1. Student Lifecycle & Sections',
    description:
      'Syncs active semester (Sem 1–8), section assignment, Regular/Lateral category, and lifecycle status (ACTIVE, DETAINED, GRADUATED, DROPPED) so existing senior, detained, and alumni students stay linked without polluting active class rosters.',
    fileName: '01_Day1_Student_Lifecycle_And_Sections.csv',
    headers: [
      'usn',
      'academic_year',
      'program_code',
      'semester_no',
      'section_name',
      'student_category',
      'enrollment_status',
      'admission_quota',
      'remarks',
    ],
    requiredHeaders: ['usn', 'enrollment_status'],
    sampleRows: [
      ['1AM24CS001', '2026-27', 'CS', '5', 'A', 'REGULAR', 'ACTIVE', 'CET', '5th Sem active student'],
      ['1AM23CS401', '2026-27', 'CS', '7', 'A', 'LATERAL', 'ACTIVE', 'LATERAL_DCET', 'Diploma lateral entry'],
      ['1AM22CS045', '2026-27', 'CS', '5', '', 'REGULAR', 'DETAINED', 'CET', 'Detained — eligible for ODE/Arrear'],
      ['1AM21CS012', '2025-26', 'CS', '8', '', 'REGULAR', 'GRADUATED', 'CET', 'Graduated — transcript & arrear archive'],
    ],
    notes:
      'Allowed enrollment_status: ACTIVE, DETAINED, DISCONTINUED, GRADUATED, COMPLETED, DROPPED, WITHDRAWN, ALUMNI, YEAR_BACK, NFT, BACKLOG_ONLY, PASSED_OUT. Leave section_name blank for non-active students.',
  },
  {
    id: 'HISTORICAL_RESULTS',
    step: 2,
    title: 'Historical Exam Cycles & Past Results (1 Flat Sheet — Syncs SGPA & Backlogs)',
    shortLabel: '2. Historical Results & Backlogs',
    description:
      'Auto-creates archived historical exam cycles (never touching active/locked cycles), auto-stubs legacy scheme courses, imports CIE/SEE/Total/Grade, computes semester SGPA & earned credits, and surfaces active backlogs for Arrear/ODE registration.',
    fileName: '02_Day1_Historical_Results_And_Cycles.csv',
    headers: [
      'usn',
      'cycle_code',
      'academic_year',
      'cycle_type',
      'semester_no',
      'course_code',
      'course_name',
      'credits',
      'cie_marks',
      'see_marks',
      'total_marks',
      'grade_code',
      'grade_point',
      'result_status',
    ],
    requiredHeaders: ['usn', 'cycle_code', 'academic_year', 'semester_no', 'course_code', 'result_status'],
    sampleRows: [
      ['1AM24CS001', 'DEC-2025-REG', '2025-26', 'REGULAR', '3', 'BCS301', 'Mathematics for Computer Science', '4', '42', '38', '80', 'A', '8', 'PASS'],
      ['1AM24CS001', 'DEC-2025-REG', '2025-26', 'REGULAR', '3', 'BCS302', 'Digital Design & Computer Organization', '4', '35', '12', '47', 'F', '0', 'FAIL'],
      ['1AM24CS001', 'MAY-2026-REG', '2025-26', 'REGULAR', '4', 'BCS401', 'Analysis & Design of Algorithms', '3', '45', '41', '86', 'A+', '9', 'PASS'],
      ['1AM24CS001', 'MAY-2026-REG', '2025-26', 'REGULAR', '4', 'NPTEL24CS01', 'VTU/NPTEL Online Course', '2', '', '', '78', 'A', '8', 'PASS'],
    ],
    notes:
      'result_status accepts P/PASS, F/FAIL, A/AB/ABSENT, NE (mapped to FAIL), PP/EX/EXEMPT, W/WITHHELD. Leave cie_marks & see_marks blank for VTU/NPTEL ONLINE courses (total_marks only).',
  },
  {
    id: 'FACULTY_ALLOCATIONS',
    step: 3,
    title: 'Current Term Faculty–Course–Section Allocations',
    shortLabel: '3. Faculty Class Allocations',
    description:
      'Maps teaching faculty to department sections and subjects for the current term so Faculty Portal (1-tap attendance, CIE entry, lesson plans & IA QP drafter) works immediately on Day 1.',
    fileName: '03_Day1_Faculty_Section_Allocations.csv',
    headers: [
      'academic_year',
      'term',
      'program_code',
      'semester_no',
      'section_name',
      'course_code',
      'faculty_employee_code',
    ],
    requiredHeaders: ['academic_year', 'term', 'program_code', 'semester_no', 'section_name', 'course_code', 'faculty_employee_code'],
    sampleRows: [
      ['2026-27', 'ODD', 'CS', '5', 'A', 'BCS501', 'CS001'],
      ['2026-27', 'ODD', 'CS', '5', 'B', 'BCS501', 'CS002'],
    ],
    notes: 'term must be ODD, EVEN, or SUMMER. Missing academic_sections are created automatically.',
  },
  {
    id: 'COURSE_REGISTRATIONS',
    step: 4,
    title: 'Current Term Student Electives & Course Registrations',
    shortLabel: '4. Electives & Course Regs',
    description:
      'Registers active students into their current-semester core courses, professional/open electives, and VTU/NPTEL ONLINE courses before internal assessments and exams begin.',
    fileName: '04_Day1_Current_Course_Registrations.csv',
    headers: [
      'usn',
      'academic_year',
      'term',
      'semester_no',
      'course_code',
      'course_type',
      'credits',
    ],
    requiredHeaders: ['usn', 'academic_year', 'term', 'semester_no', 'course_code'],
    sampleRows: [
      ['1AM24CS001', '2026-27', 'ODD', '5', 'BCS515B', 'ELECTIVE', '3'],
      ['1AM24CS001', '2026-27', 'ODD', '5', 'NPTEL26AI01', 'ONLINE', '2'],
    ],
    notes: 'course_type: CORE, ELECTIVE, OPEN_ELECTIVE, LAB, PROJECT, or ONLINE.',
  },
  {
    id: 'EXAM_ROOMS',
    step: 5,
    title: 'Exam Rooms & Seating Capacities',
    shortLabel: '5. Exam Rooms',
    description:
      'Seeds examination classrooms with block, floor, seating capacity, and grid rows × columns so Seating Allotment, Room Posters, and Form B/A work from Cycle 1.',
    fileName: '05_Day1_Exam_Rooms.csv',
    headers: [
      'room_number',
      'room_name',
      'block_name',
      'floor_label',
      'capacity',
      'rows_count',
      'columns_count',
      'remarks',
    ],
    requiredHeaders: ['room_number', 'capacity'],
    sampleRows: [
      ['101', 'LH-101', 'Main Block', '1st Floor', '30', '6', '5', 'Standard 30-seat exam hall'],
      ['102', 'LH-102', 'Main Block', '1st Floor', '36', '6', '6', 'Corner room with CCTV'],
    ],
    notes: 'capacity must be a positive integer. rows_count × columns_count defaults to 6 × 5 if omitted.',
  },
  {
    id: 'PAYEE_BANK_DIRECTORY',
    step: 6,
    title: 'Payee & NEFT Bank Directory (Faculty, Non-Teaching & External Examiners)',
    shortLabel: '6. Payee Bank Directory',
    description:
      'Pre-loads bank account, IFSC, and PAN details for internal faculty, non-teaching staff/helpers, and external examiners so Exam Remuneration NEFT payout CSVs are ready on Day 1.',
    fileName: '06_Day1_Payee_Bank_Directory.csv',
    headers: [
      'payee_group',
      'employee_code',
      'full_name',
      'designation',
      'department_or_college',
      'phone',
      'email',
      'bank_name',
      'bank_account_no',
      'bank_ifsc',
      'pan_number',
    ],
    requiredHeaders: ['payee_group', 'full_name'],
    sampleRows: [
      ['INTERNAL_FACULTY', 'CS001', 'Dr. Sample Professor', 'Professor', 'CSE', '9845000001', 'prof@college.edu', 'SBI', '12345678901', 'SBIN0001234', 'ABCDE1234F'],
      ['INTERNAL_NON_TEACHING', 'NT004', 'Ramesh K', 'Exam Office Clerk', 'COE Office', '9845000002', '', 'Canara Bank', '98765432101', 'CNRB0001234', ''],
      ['EXTERNAL', '', 'Dr. External Examiner', 'Associate Professor', 'RVCE Bengaluru', '9845000003', 'ext@rvce.edu', 'HDFC', '501000123456', 'HDFC0000123', 'FGHIJ5678K'],
    ],
    notes: 'payee_group: INTERNAL_FACULTY, INTERNAL_NON_TEACHING, INTERNAL_OTHER, or EXTERNAL.',
  },
  {
    id: 'FEE_OPENING_BALANCES',
    step: 7,
    title: 'Student Annual Fee Opening Balances & Concessions',
    shortLabel: '7. Fee Opening Balances',
    description:
      'Imports each student’s annual tuition fee card (gross fee, scholarship/concession, and amount already paid) so Front Office & Finance see exact balance dues on Day 1.',
    fileName: '07_Day1_Student_Fee_Opening_Balances.csv',
    headers: [
      'academic_year',
      'usn',
      'admission_route',
      'study_year',
      'gross_amount',
      'concession_amount',
      'concession_reason',
      'amount_paid',
      'remarks',
    ],
    requiredHeaders: ['academic_year', 'usn', 'gross_amount'],
    sampleRows: [
      ['2026-27', '1AM24CS001', 'KCET', '3', '115000', '10000', 'Merit Scholarship', '60000', 'Opening balance migrated'],
      ['2026-27', '1AM23CS401', 'COMEDK', '4', '265000', '0', '', '265000', 'Fully settled'],
    ],
    notes: 'net_payable and balance_due are computed automatically by PostgreSQL.',
  },
]

export function sanitizeCsvCell(val: unknown): string {
  return String(val ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function normalizeLegacyResultStatus(raw: string): 'PASS' | 'FAIL' | 'ABSENT' | 'MALPRACTICE' | 'EXEMPT' | 'WITHHELD' | null {
  const v = sanitizeCsvCell(raw).toUpperCase()
  if (v === 'P' || v === 'PASS' || v === 'PASSED') return 'PASS'
  if (v === 'F' || v === 'FAIL' || v === 'FAILED' || v === 'NE' || v === 'X' || v === 'DETAINED') return 'FAIL'
  if (v === 'A' || v === 'AB' || v === 'ABSENT') return 'ABSENT'
  if (v === 'MP' || v === 'MALPRACTICE') return 'MALPRACTICE'
  if (v === 'PP' || v === 'EX' || v === 'EXEMPT' || v === 'EXEMPTED') return 'EXEMPT'
  if (v === 'W' || v === 'WH' || v === 'WITHHELD') return 'WITHHELD'
  return null
}

export function inferGradePoint(gradeCode: string | null | undefined, resultStatus: string): number {
  const g = sanitizeCsvCell(gradeCode).toUpperCase()
  const map: Record<string, number> = {
    O: 10,
    S: 10,
    'A+': 9,
    A: 8,
    'B+': 7,
    B: 6,
    C: 5,
    P: 4,
    F: 0,
    AB: 0,
    NE: 0,
    PP: 0,
    NP: 0,
  }
  if (g && g in map) return map[g]
  return resultStatus === 'PASS' ? 6 : 0
}

const VALID_LIFECYCLE_STATUSES = new Set([
  'ACTIVE',
  'DETAINED',
  'DISCONTINUED',
  'GRADUATED',
  'COMPLETED',
  'DROPPED',
  'WITHDRAWN',
  'ALUMNI',
  'TRANSFERRED',
  'SUSPENDED',
  'PROMOTED',
  'YEAR_BACK',
  'INACTIVE',
  'PROVISIONAL',
  'ON_HOLD',
  'NFT',
  'NFTC',
  'BACKLOG_ONLY',
  'PASSED_OUT',
])

const VALID_CYCLE_TYPES = new Set(['REGULAR', 'ARREAR', 'SUPPLEMENTARY', 'SUMMER', 'ODE', 'MAKEUP'])
const VALID_TERMS = new Set(['ODD', 'EVEN', 'SUMMER'])
const VALID_PAYEE_GROUPS = new Set(['INTERNAL_FACULTY', 'INTERNAL_NON_TEACHING', 'INTERNAL_OTHER', 'EXTERNAL'])

export function validateDay1Rows(
  datasetId: Day1DatasetId,
  rawRows: Array<Record<string, unknown>>
): Day1PreviewRow[] {
  return rawRows.map((rowObj, idx) => {
    const clean: Record<string, string> = {}
    for (const [k, v] of Object.entries(rowObj)) {
      const cleanKey = sanitizeCsvCell(k).toLowerCase()
      if (cleanKey) clean[cleanKey] = sanitizeCsvCell(v)
    }

    const rowNumber = idx + 2
    const err = (msg: string): Day1PreviewRow => ({
      rowNumber,
      raw: clean,
      normalized: {},
      status: 'ERROR',
      message: msg,
    })

    if (datasetId === 'STUDENT_LIFECYCLE') {
      const usn = (clean.usn || clean.registration_number || '').toUpperCase()
      const status = (clean.enrollment_status || 'ACTIVE').toUpperCase()
      if (!usn) return err('Missing usn')
      if (!VALID_LIFECYCLE_STATUSES.has(status)) return err(`Invalid enrollment_status "${status}"`)
      const sem = clean.semester_no ? Number(clean.semester_no) : null
      if (sem !== null && (!Number.isInteger(sem) || sem < 1 || sem > 12)) {
        return err(`Invalid semester_no "${clean.semester_no}"`)
      }
      return {
        rowNumber,
        raw: clean,
        normalized: {
          usn,
          academic_year: clean.academic_year || '2026-27',
          program_code: (clean.program_code || '').toUpperCase() || null,
          semester_no: sem,
          section_name: (clean.section_name || '').toUpperCase() || null,
          student_category: (clean.student_category || 'REGULAR').toUpperCase(),
          enrollment_status: status,
          admission_quota: (clean.admission_quota || '').toUpperCase() || null,
          remarks: clean.remarks || null,
        },
        status: 'READY',
        message: `${usn} → ${status}${sem ? ` (Sem ${sem}${clean.section_name ? `-${clean.section_name.toUpperCase()}` : ''})` : ''}`,
      }
    }

    if (datasetId === 'HISTORICAL_RESULTS') {
      const usn = (clean.usn || '').toUpperCase()
      const cycleCode = (clean.cycle_code || '').toUpperCase()
      const ay = clean.academic_year || ''
      const sem = Number(clean.semester_no)
      const courseCode = (clean.course_code || '').toUpperCase().replace(/\s+/g, '')
      const resStatus = normalizeLegacyResultStatus(clean.result_status || '')
      const cycleType = (clean.cycle_type || 'REGULAR').toUpperCase()

      if (!usn) return err('Missing usn')
      if (!cycleCode) return err('Missing cycle_code')
      if (!ay) return err('Missing academic_year')
      if (!Number.isInteger(sem) || sem < 1 || sem > 12) return err(`Invalid semester_no "${clean.semester_no}"`)
      if (!courseCode) return err('Missing course_code')
      if (!resStatus) return err(`Invalid result_status "${clean.result_status}"`)
      if (!VALID_CYCLE_TYPES.has(cycleType)) return err(`Invalid cycle_type "${cycleType}"`)

      const cie = clean.cie_marks !== '' && clean.cie_marks !== undefined ? Number(clean.cie_marks) : null
      const see = clean.see_marks !== '' && clean.see_marks !== undefined ? Number(clean.see_marks) : null
      let tot = clean.total_marks !== '' && clean.total_marks !== undefined ? Number(clean.total_marks) : null
      if (tot === null && (cie !== null || see !== null)) {
        tot = Number(((cie ?? 0) + (see ?? 0)).toFixed(2))
      }
      if ((cie !== null && Number.isNaN(cie)) || (see !== null && Number.isNaN(see)) || (tot !== null && Number.isNaN(tot))) {
        return err('Invalid numeric marks value')
      }

      const credits = clean.credits !== '' && clean.credits !== undefined ? Number(clean.credits) : 3
      if (Number.isNaN(credits) || credits < 0) return err(`Invalid credits "${clean.credits}"`)

      const gradeCode = (clean.grade_code || (resStatus === 'FAIL' ? 'F' : resStatus === 'ABSENT' ? 'AB' : 'P')).toUpperCase()
      const gp =
        clean.grade_point !== '' && clean.grade_point !== undefined && !Number.isNaN(Number(clean.grade_point))
          ? Number(clean.grade_point)
          : inferGradePoint(gradeCode, resStatus)

      return {
        rowNumber,
        raw: clean,
        normalized: {
          usn,
          cycle_code: cycleCode,
          academic_year: ay,
          cycle_type: cycleType,
          semester_no: sem,
          course_code: courseCode,
          course_name: clean.course_name || courseCode,
          credits,
          cie_marks: cie,
          see_marks: see,
          total_marks: tot,
          grade_code: gradeCode,
          grade_point: gp,
          result_status: resStatus,
          is_online_exempt: cie === null && see === null && tot !== null,
        },
        status: 'READY',
        message: `${usn} · ${cycleCode} · ${courseCode} (${resStatus})`,
      }
    }

    if (datasetId === 'FACULTY_ALLOCATIONS') {
      const ay = clean.academic_year || ''
      const term = (clean.term || '').toUpperCase()
      const progCode = (clean.program_code || '').toUpperCase()
      const sem = Number(clean.semester_no)
      const sec = (clean.section_name || '').toUpperCase()
      const courseCode = (clean.course_code || '').toUpperCase().replace(/\s+/g, '')
      const empCode = (clean.faculty_employee_code || '').toUpperCase()

      if (!ay) return err('Missing academic_year')
      if (!VALID_TERMS.has(term)) return err(`Invalid term "${term}" (use ODD, EVEN, or SUMMER)`)
      if (!progCode) return err('Missing program_code')
      if (!Number.isInteger(sem) || sem < 1 || sem > 12) return err(`Invalid semester_no "${clean.semester_no}"`)
      if (!sec) return err('Missing section_name')
      if (!courseCode) return err('Missing course_code')
      if (!empCode) return err('Missing faculty_employee_code')

      return {
        rowNumber,
        raw: clean,
        normalized: {
          academic_year: ay,
          term,
          program_code: progCode,
          semester_no: sem,
          section_name: sec,
          course_code: courseCode,
          faculty_employee_code: empCode,
        },
        status: 'READY',
        message: `${progCode} S${sem}-${sec} · ${courseCode} → ${empCode}`,
      }
    }

    if (datasetId === 'COURSE_REGISTRATIONS') {
      const usn = (clean.usn || '').toUpperCase()
      const ay = clean.academic_year || ''
      const term = (clean.term || '').toUpperCase()
      const sem = Number(clean.semester_no)
      const courseCode = (clean.course_code || '').toUpperCase().replace(/\s+/g, '')
      const cType = (clean.course_type || 'CORE').toUpperCase()
      const credits = clean.credits !== '' && clean.credits !== undefined ? Number(clean.credits) : null

      if (!usn) return err('Missing usn')
      if (!ay) return err('Missing academic_year')
      if (!VALID_TERMS.has(term)) return err(`Invalid term "${term}"`)
      if (!Number.isInteger(sem) || sem < 1 || sem > 12) return err(`Invalid semester_no "${clean.semester_no}"`)
      if (!courseCode) return err('Missing course_code')

      return {
        rowNumber,
        raw: clean,
        normalized: {
          usn,
          academic_year: ay,
          term,
          semester_no: sem,
          course_code: courseCode,
          course_type: cType,
          credits: credits !== null && !Number.isNaN(credits) ? credits : null,
        },
        status: 'READY',
        message: `${usn} · ${courseCode} (${cType})`,
      }
    }

    if (datasetId === 'EXAM_ROOMS') {
      const roomNo = clean.room_number || ''
      const cap = Number(clean.capacity)
      const rows = clean.rows_count ? Number(clean.rows_count) : 6
      const cols = clean.columns_count ? Number(clean.columns_count) : 5
      if (!roomNo) return err('Missing room_number')
      if (!Number.isInteger(cap) || cap <= 0) return err(`Invalid capacity "${clean.capacity}"`)

      return {
        rowNumber,
        raw: clean,
        normalized: {
          room_number: roomNo,
          room_name: clean.room_name || roomNo,
          block_name: clean.block_name || null,
          floor_label: clean.floor_label || null,
          capacity: cap,
          rows_count: Number.isInteger(rows) && rows > 0 ? rows : 6,
          columns_count: Number.isInteger(cols) && cols > 0 ? cols : 5,
          remarks: clean.remarks || null,
        },
        status: 'READY',
        message: `Room ${roomNo} (${cap} seats)`,
      }
    }

    if (datasetId === 'PAYEE_BANK_DIRECTORY') {
      const group = (clean.payee_group || 'EXTERNAL').toUpperCase()
      const name = clean.full_name || ''
      if (!VALID_PAYEE_GROUPS.has(group)) return err(`Invalid payee_group "${group}"`)
      if (!name) return err('Missing full_name')

      return {
        rowNumber,
        raw: clean,
        normalized: {
          payee_group: group,
          employee_code: (clean.employee_code || '').toUpperCase() || null,
          full_name: name,
          designation: clean.designation || null,
          department_or_college: clean.department_or_college || null,
          phone: clean.phone || null,
          email: clean.email || null,
          bank_name: clean.bank_name || null,
          bank_account_no: clean.bank_account_no || null,
          bank_ifsc: (clean.bank_ifsc || '').toUpperCase() || null,
          pan_number: (clean.pan_number || '').toUpperCase() || null,
        },
        status: 'READY',
        message: `${name} (${group})`,
      }
    }

    const ay = clean.academic_year || ''
    const usn = (clean.usn || '').toUpperCase()
    const gross = Number(clean.gross_amount)
    const conc = clean.concession_amount ? Number(clean.concession_amount) : 0
    const paid = clean.amount_paid ? Number(clean.amount_paid) : 0
    const studyYr = clean.study_year ? Number(clean.study_year) : 1
    if (!ay) return err('Missing academic_year')
    if (!usn) return err('Missing usn')
    if (Number.isNaN(gross) || gross < 0) return err(`Invalid gross_amount "${clean.gross_amount}"`)
    if (Number.isNaN(conc) || conc < 0 || Number.isNaN(paid) || paid < 0) {
      return err('Invalid concession_amount or amount_paid')
    }

    return {
      rowNumber,
      raw: clean,
      normalized: {
        academic_year: ay,
        usn,
        admission_route: (clean.admission_route || 'KCET').toUpperCase(),
        study_year: Number.isInteger(studyYr) && studyYr >= 1 ? studyYr : 1,
        gross_amount: gross,
        concession_amount: conc,
        concession_reason: clean.concession_reason || null,
        amount_paid: paid,
        remarks: clean.remarks || null,
      },
      status: 'READY',
      message: `${usn} · Gross ₹${gross} / Paid ₹${paid}`,
    }
  })
}

export function buildCsvString(headers: string[], rows: string[][]): string {
  const esc = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  const lines = [headers.join(','), ...rows.map((r) => r.map((c) => esc(c ?? '')).join(','))]
  return '\uFEFF' + lines.join('\r\n')
}

export function downloadDay1CsvTemplate(spec: Day1DatasetSpec): void {
  const csv = buildCsvString(spec.headers, spec.sampleRows)
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = spec.fileName
  a.click()
  URL.revokeObjectURL(url)
}

export function downloadErrorFixCsv(
  spec: Day1DatasetSpec,
  failedRows: Array<{ rowNumber: number; raw: Record<string, string>; message: string }>
): void {
  const headers = [...spec.headers, 'original_row_number', 'error_reason']
  const rows = failedRows.map((f) => [
    ...spec.headers.map((h) => f.raw[h] ?? ''),
    String(f.rowNumber),
    f.message,
  ])
  const csv = buildCsvString(headers, rows)
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `FIX_ERRORS_${spec.fileName}`
  a.click()
  URL.revokeObjectURL(url)
}

export async function downloadDay1StarterKitZip(institutionCode: string): Promise<void> {
  const zip = new JSZip()
  const readme = [
    `MANGO TREE ERP — DAY-1 INSTITUTION MIGRATION STARTER KIT (${institutionCode})`,
    '========================================================================',
    '',
    'RECOMMENDED UPLOAD ORDER:',
    '  Phase A (CSV Import & Staging tab):',
    '    1. Programs / Branches',
    '    2. Course Catalog',
    '    3. Staff Directory',
    '    4. Students Master (Active + Senior + Detained + Graduated USNs)',
    '',
    '  Phase B (Day-1 Go-Live Pack tab — files included in this ZIP):',
    ...DAY1_DATASETS.map((d) => `    ${d.step}. ${d.fileName} — ${d.shortLabel}\n       ${d.notes}`),
    '',
    'NOTES:',
    '  - All CSVs are UTF-8 with BOM (Excel-ready). Keep header names unchanged.',
    '  - Safe Mode skips already imported records (strictly idempotent).',
    '  - Historical Results create ARCHIVED legacy cycles and never overwrite active/locked exam ledgers.',
  ].join('\r\n')

  zip.file('00_README_DAY1_MIGRATION_ORDER.txt', readme)
  for (const spec of DAY1_DATASETS) {
    zip.file(spec.fileName, buildCsvString(spec.headers, spec.sampleRows))
  }

  const blob = await zip.generateAsync({ type: 'blob' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `MangoTree_Day1_Migration_Kit_${institutionCode || 'Institution'}.zip`
  a.click()
  URL.revokeObjectURL(url)
}
