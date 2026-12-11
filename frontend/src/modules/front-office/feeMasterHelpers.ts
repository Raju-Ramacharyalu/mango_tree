export type FeeHeadFrequency =
  | 'ANNUAL'
  | 'PER_SEMESTER'
  | 'PER_TERM'
  | 'ONE_TIME'
  | 'REFUNDABLE'
  | 'OPTIONAL'

export interface AdmissionRouteOption {
  code: string
  label: string
}

export interface FeeHeadCatalogItem {
  head_name: string
  ledger_code: string
  default_amount: number
  frequency: FeeHeadFrequency
}

export interface ProgramLevelOption {
  code: string
  label: string
  max_years: number
}

export interface SubsidySchemeOption {
  name: string
  default_mode: 'COLLEGE_OFFSET' | 'STUDENT_DBT'
}

export interface TenurePresetOption {
  id: string
  label: string
  splits_pct: number[]
  day_offsets: number[]
}

export interface InstitutionFeeMasters {
  institution_id?: string
  currency_code: string
  preset_applied: string
  admission_routes_json: AdmissionRouteOption[]
  fee_heads_catalog_json: FeeHeadCatalogItem[]
  program_levels_json: ProgramLevelOption[]
  subsidy_schemes_json: SubsidySchemeOption[]
  tenure_presets_json: TenurePresetOption[]
}

export const FEE_FREQUENCY_OPTIONS: ReadonlyArray<{ value: FeeHeadFrequency; label: string }> = [
  { value: 'ANNUAL', label: 'Annual' },
  { value: 'PER_SEMESTER', label: 'Per Semester' },
  { value: 'PER_TERM', label: 'Per Term' },
  { value: 'ONE_TIME', label: 'One-Time' },
  { value: 'REFUNDABLE', label: 'Refundable Deposit' },
  { value: 'OPTIONAL', label: 'Optional (Hostel / Bus)' },
]

export const DEFAULT_TENURE_PRESETS: TenurePresetOption[] = [
  { id: 'ANNUAL_1', label: '1 Term (Full Annual — 100%)', splits_pct: [100], day_offsets: [0] },
  { id: 'TWO_TERM', label: '2 Terms (Semester-Wise — 60% / 40%)', splits_pct: [60, 40], day_offsets: [0, 150] },
  { id: 'THREE_TERM', label: '3 Terms (40% / 30% / 30%)', splits_pct: [40, 30, 30], day_offsets: [0, 90, 180] },
]

export type FeeMasterPresetKey = 'GENERIC_HIGHER_ED' | 'KA_VTU_ENGG' | 'DEGREE_PG' | 'PU_SCHOOL'

export const FEE_MASTER_PRESETS: Record<
  FeeMasterPresetKey,
  { name: string; description: string; config: InstitutionFeeMasters }
> = {
  GENERIC_HIGHER_ED: {
    name: 'Generic Higher Education (Multi-State)',
    description: 'Neutral routes (Merit, Govt Quota, Management, Lateral, NRI, Transfer) and standard university fee heads.',
    config: {
      currency_code: 'INR',
      preset_applied: 'GENERIC_HIGHER_ED',
      admission_routes_json: [
        { code: 'MERIT', label: 'Merit / General Quota' },
        { code: 'GOVT_QUOTA', label: 'Government Entrance Quota' },
        { code: 'MANAGEMENT', label: 'Management / Institutional Quota' },
        { code: 'LATERAL', label: 'Lateral Entry' },
        { code: 'NRI', label: 'NRI / Foreign National' },
        { code: 'SCHOLARSHIP', label: 'Fee Waiver / Scholarship Quota' },
        { code: 'TRANSFER', label: 'Transfer / Migration' },
        { code: 'REPEATER', label: 'Repeater / Readmission' },
      ],
      program_levels_json: [
        { code: 'UG', label: 'Undergraduate (UG)', max_years: 4 },
        { code: 'PG', label: 'Postgraduate (PG)', max_years: 2 },
        { code: 'DIPLOMA', label: 'Diploma', max_years: 3 },
        { code: 'INTEGRATED', label: 'Integrated (5-Yr)', max_years: 5 },
        { code: 'DOCTORAL', label: 'Doctoral / Ph.D', max_years: 5 },
        { code: 'CERTIFICATE', label: 'Certificate', max_years: 1 },
      ],
      fee_heads_catalog_json: [
        { head_name: 'Tuition Fee', ledger_code: 'FEE-TUITION', default_amount: 60000, frequency: 'ANNUAL' },
        { head_name: 'University / Registration Fee', ledger_code: 'FEE-UNIVERSITY', default_amount: 8000, frequency: 'ANNUAL' },
        { head_name: 'Examination & Assessment Fee', ledger_code: 'FEE-EXAM', default_amount: 6000, frequency: 'ANNUAL' },
        { head_name: 'Library & Laboratory Fee', ledger_code: 'FEE-LAB-LIB', default_amount: 5000, frequency: 'ANNUAL' },
        { head_name: 'Caution Deposit (Refundable)', ledger_code: 'FEE-CAUTION', default_amount: 5000, frequency: 'REFUNDABLE' },
      ],
      subsidy_schemes_json: [
        { name: 'State Post-Matric Scholarship (SC/ST)', default_mode: 'COLLEGE_OFFSET' },
        { name: 'State Post-Matric Scholarship (OBC / EWS)', default_mode: 'STUDENT_DBT' },
        { name: 'NSP Central Sector / Minority Scholarship', default_mode: 'STUDENT_DBT' },
        { name: 'Institutional Merit / Sports Waiver', default_mode: 'COLLEGE_OFFSET' },
      ],
      tenure_presets_json: DEFAULT_TENURE_PRESETS,
    },
  },
  KA_VTU_ENGG: {
    name: 'Karnataka Engineering / VTU Autonomous',
    description: 'KCET, COMEDK, SNQ, PGCET, Lateral (DCET), Management, NRI, Repeater & SSP/Vidyasiri schemes.',
    config: {
      currency_code: 'INR',
      preset_applied: 'KA_VTU_ENGG',
      admission_routes_json: [
        { code: 'KCET', label: 'KCET (KEA Govt Quota)' },
        { code: 'COMEDK', label: 'COMEDK UGET' },
        { code: 'MANAGEMENT', label: 'Management Quota' },
        { code: 'SNQ', label: 'SNQ (Supernumerary Quota)' },
        { code: 'PGCET', label: 'Karnataka PGCET (M.Tech/MBA/MCA)' },
        { code: 'LATERAL', label: 'Lateral Entry (DCET)' },
        { code: 'NRI', label: 'NRI / PIO / OCI' },
        { code: 'REPEATER', label: 'Repeater / Backlog Only' },
        { code: 'DETAINED_READMISSION', label: 'Detained / Year-Back Readmission' },
      ],
      program_levels_json: [
        { code: 'UG', label: 'UG (B.E. / B.Tech / B.Arch)', max_years: 5 },
        { code: 'PG', label: 'PG (M.Tech / MBA / MCA)', max_years: 2 },
        { code: 'DIPLOMA', label: 'Diploma', max_years: 3 },
        { code: 'INTEGRATED', label: 'Integrated', max_years: 5 },
        { code: 'DOCTORAL', label: 'Ph.D / Research', max_years: 5 },
      ],
      fee_heads_catalog_json: [
        { head_name: 'Tuition Fee', ledger_code: 'FEE-TUITION', default_amount: 75000, frequency: 'ANNUAL' },
        { head_name: 'VTU / University Registration Fee', ledger_code: 'FEE-UNIVERSITY', default_amount: 10610, frequency: 'ANNUAL' },
        { head_name: 'Autonomous Exam & Skill Fee', ledger_code: 'FEE-EXAM-ANNUAL', default_amount: 8500, frequency: 'ANNUAL' },
        { head_name: 'Library & Lab Development Fee', ledger_code: 'FEE-LAB-LIB', default_amount: 6000, frequency: 'ANNUAL' },
      ],
      subsidy_schemes_json: [
        { name: 'SSP Post-Matric Scholarship (SC/ST)', default_mode: 'COLLEGE_OFFSET' },
        { name: 'SSP Post-Matric Scholarship (OBC / 2A / 3B)', default_mode: 'STUDENT_DBT' },
        { name: 'Vidyasiri Food & Accommodation / Fee Assist', default_mode: 'STUDENT_DBT' },
        { name: 'SNQ (Supernumerary Quota Tuition Waiver)', default_mode: 'COLLEGE_OFFSET' },
        { name: 'NSP Central Sector / Minority Scholarship', default_mode: 'STUDENT_DBT' },
        { name: 'Institutional Merit / Sports Waiver', default_mode: 'COLLEGE_OFFSET' },
      ],
      tenure_presets_json: DEFAULT_TENURE_PRESETS,
    },
  },
  DEGREE_PG: {
    name: 'Degree / Arts & Science / MBA-MCA',
    description: '3-Year UG / 2-Year PG routes (Merit, CUET, Management, NRI) and semester/annual fee heads.',
    config: {
      currency_code: 'INR',
      preset_applied: 'DEGREE_PG',
      admission_routes_json: [
        { code: 'MERIT', label: 'University Merit' },
        { code: 'CUET', label: 'CUET / National Entrance' },
        { code: 'PGCET', label: 'State PG Entrance' },
        { code: 'MANAGEMENT', label: 'Management Quota' },
        { code: 'NRI', label: 'NRI / International' },
        { code: 'SPORTS_CULTURAL', label: 'Sports / Cultural Quota' },
      ],
      program_levels_json: [
        { code: 'UG', label: 'UG Degree (B.Sc / B.Com / BBA / BCA)', max_years: 4 },
        { code: 'PG', label: 'PG Degree (M.Sc / M.Com / MBA / MCA)', max_years: 2 },
        { code: 'CERTIFICATE', label: 'Add-on / Certificate', max_years: 1 },
      ],
      fee_heads_catalog_json: [
        { head_name: 'Tuition Fee', ledger_code: 'FEE-TUITION', default_amount: 45000, frequency: 'ANNUAL' },
        { head_name: 'University Affiliation & Reg Fee', ledger_code: 'FEE-UNIVERSITY', default_amount: 5500, frequency: 'ANNUAL' },
        { head_name: 'Lab / Computer & Library Fee', ledger_code: 'FEE-LAB-LIB', default_amount: 4500, frequency: 'ANNUAL' },
        { head_name: 'Student Welfare & Sports Fee', ledger_code: 'FEE-WELFARE', default_amount: 2000, frequency: 'ANNUAL' },
      ],
      subsidy_schemes_json: [
        { name: 'State Post-Matric Scholarship', default_mode: 'COLLEGE_OFFSET' },
        { name: 'NSP Central / Minority Scholarship', default_mode: 'STUDENT_DBT' },
        { name: 'Institutional Merit / Alumni Grant', default_mode: 'COLLEGE_OFFSET' },
      ],
      tenure_presets_json: [
        { id: 'ANNUAL_1', label: '1 Term (Full Annual — 100%)', splits_pct: [100], day_offsets: [0] },
        { id: 'TWO_TERM', label: '2 Terms (Semester-Wise — 50% / 50%)', splits_pct: [50, 50], day_offsets: [0, 150] },
        { id: 'THREE_TERM', label: '3 Terms (40% / 30% / 30%)', splits_pct: [40, 30, 30], day_offsets: [0, 90, 180] },
      ],
    },
  },
  PU_SCHOOL: {
    name: 'PU College / K-12 / Junior College',
    description: 'General, RTE/Govt, Management & Sibling quotas with 1/2/3-term schedules and optional transport.',
    config: {
      currency_code: 'INR',
      preset_applied: 'PU_SCHOOL',
      admission_routes_json: [
        { code: 'GENERAL', label: 'General Merit' },
        { code: 'RTE_GOVT', label: 'RTE / Government Sponsored' },
        { code: 'MANAGEMENT', label: 'Management Quota' },
        { code: 'SIBLING', label: 'Sibling Concession Quota' },
        { code: 'STAFF_WARD', label: 'Staff Ward' },
      ],
      program_levels_json: [
        { code: 'PUC', label: 'Pre-University (I & II PUC)', max_years: 2 },
        { code: 'HIGH_SCHOOL', label: 'High School (Grades 8–10)', max_years: 3 },
        { code: 'PRIMARY', label: 'Primary / Middle', max_years: 7 },
      ],
      fee_heads_catalog_json: [
        { head_name: 'Tuition Fee', ledger_code: 'FEE-TUITION', default_amount: 35000, frequency: 'ANNUAL' },
        { head_name: 'Lab & Smart-Class Fee', ledger_code: 'FEE-LAB', default_amount: 6000, frequency: 'ANNUAL' },
        { head_name: 'Books & Uniform Kit', ledger_code: 'FEE-KIT', default_amount: 4500, frequency: 'ONE_TIME' },
        { head_name: 'Transport / Bus Fee (Optional)', ledger_code: 'FEE-BUS', default_amount: 18000, frequency: 'OPTIONAL' },
      ],
      subsidy_schemes_json: [
        { name: 'RTE Government Reimbursement', default_mode: 'COLLEGE_OFFSET' },
        { name: 'State Pre-Matric / Post-Matric Scholarship', default_mode: 'STUDENT_DBT' },
        { name: 'Sibling / Merit Waiver', default_mode: 'COLLEGE_OFFSET' },
      ],
      tenure_presets_json: [
        { id: 'ANNUAL_1', label: '1 Term (Full Annual — 100%)', splits_pct: [100], day_offsets: [0] },
        { id: 'TWO_TERM', label: '2 Terms (50% / 50%)', splits_pct: [50, 50], day_offsets: [0, 150] },
        { id: 'THREE_TERM', label: '3 Terms (40% / 30% / 30%)', splits_pct: [40, 30, 30], day_offsets: [0, 90, 180] },
      ],
    },
  },
}

export function normalizeRouteCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

export function normalizeLedgerCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function resolveInstitutionFeeMasters(
  raw: Partial<InstitutionFeeMasters> | null | undefined
): InstitutionFeeMasters {
  const fallback = FEE_MASTER_PRESETS.GENERIC_HIGHER_ED.config
  if (!raw) return fallback
  return {
    institution_id: raw.institution_id,
    currency_code: raw.currency_code?.trim() || 'INR',
    preset_applied: raw.preset_applied?.trim() || 'CUSTOM',
    admission_routes_json:
      Array.isArray(raw.admission_routes_json) && raw.admission_routes_json.length > 0
        ? raw.admission_routes_json
        : fallback.admission_routes_json,
    fee_heads_catalog_json:
      Array.isArray(raw.fee_heads_catalog_json) && raw.fee_heads_catalog_json.length > 0
        ? raw.fee_heads_catalog_json
        : fallback.fee_heads_catalog_json,
    program_levels_json:
      Array.isArray(raw.program_levels_json) && raw.program_levels_json.length > 0
        ? raw.program_levels_json
        : fallback.program_levels_json,
    subsidy_schemes_json:
      Array.isArray(raw.subsidy_schemes_json) && raw.subsidy_schemes_json.length > 0
        ? raw.subsidy_schemes_json
        : fallback.subsidy_schemes_json,
    tenure_presets_json:
      Array.isArray(raw.tenure_presets_json) && raw.tenure_presets_json.length > 0
        ? raw.tenure_presets_json
        : DEFAULT_TENURE_PRESETS,
  }
}

export function getStudyYearOptionsForLevel(
  masters: InstitutionFeeMasters,
  levelCode: string
): number[] {
  if (levelCode === 'ALL') {
    const maxAny = Math.max(4, ...masters.program_levels_json.map((l) => Number(l.max_years) || 1))
    return Array.from({ length: Math.min(10, maxAny) }, (_, i) => i + 1)
  }
  const matched = masters.program_levels_json.find((l) => l.code === levelCode)
  const maxY = Math.max(1, Math.min(10, Number(matched?.max_years) || 4))
  return Array.from({ length: maxY }, (_, i) => i + 1)
}

export function buildScheduleFromTenantPreset(params: {
  targetAmount: number
  preset: TenurePresetOption
  firstDueDateIso: string
}): Array<{ installment_no: number; label: string; due_date: string; due_amount: number }> {
  const total = Math.max(0, Number(params.targetAmount) || 0)
  const splits = params.preset.splits_pct.length > 0 ? params.preset.splits_pct : [100]
  const offsets = params.preset.day_offsets ?? []
  const sumPct = splits.reduce((s, p) => s + Math.max(0, Number(p) || 0), 0) || 100
  const baseDate = new Date(`${params.firstDueDateIso || new Date().toISOString().slice(0, 10)}T00:00:00Z`)

  let allocated = 0
  return splits.map((pct, idx) => {
    const isLast = idx === splits.length - 1
    const amt = isLast
      ? Number(Math.max(0, total - allocated).toFixed(2))
      : Math.round((total * Math.max(0, Number(pct) || 0)) / sumPct)
    allocated += amt
    const dt = new Date(baseDate.getTime())
    const offsetDays = Number(offsets[idx] ?? idx * 90)
    if (!Number.isNaN(dt.getTime())) dt.setUTCDate(dt.getUTCDate() + offsetDays)
    const dueIso = Number.isNaN(dt.getTime()) ? params.firstDueDateIso : dt.toISOString().slice(0, 10)
    return {
      installment_no: idx + 1,
      label:
        splits.length === 1
          ? 'Annual Fee (Full Term)'
          : `Term ${idx + 1} (${Math.round((pct / sumPct) * 100)}%)`,
      due_date: dueIso,
      due_amount: amt,
    }
  })
}
