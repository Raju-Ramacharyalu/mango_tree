import type { GroupInstitutionOption, GroupProgramOption } from './types'

const NON_ADMITTING_CODES = new Set([
  'COMMON',
  'COMM',
  'BS',
  'BSH',
  'BS&H',
  'HM',
  'HSS',
  'HUM',
  'MAT',
  'MATH',
  'MATHS',
  'PHY',
  'PHYS',
  'CHE',
  'CHEM',
  'GEN',
  'GENERAL',
  'FY',
  'FE',
  'FIRSTYEAR',
  'FIRST_YEAR',
  'OE',
  'OPEN_ELECTIVE',
  'NPTEL',
  'ONLINE',
  'ALL',
  'MISC',
  'OTH',
  'OTHER',
])

const NON_ADMITTING_NAME_PATTERNS = [
  /\bbasic\s+sciences?\b/i,
  /\bhumanities\b/i,
  /\bcommon\s*(cycle|course|first\s*year|program|subject)?\b/i,
  /\bfirst\s*year\s*(common|cycle|general)\b/i,
  /\bmathematics\s*department\b/i,
  /\bphysics\s*cycle\b/i,
  /\bchemistry\s*cycle\b/i,
  /\bopen\s*elective\b/i,
]

const CANONICAL_PROGRAM_NAMES: Record<string, { fullName: string; shortTag: string; levelHint?: 'UG' | 'PG' }> = {
  CS: { fullName: 'Computer Science & Engineering', shortTag: 'CSE', levelHint: 'UG' },
  CSE: { fullName: 'Computer Science & Engineering', shortTag: 'CSE', levelHint: 'UG' },
  AI: { fullName: 'Artificial Intelligence & Machine Learning', shortTag: 'AIML', levelHint: 'UG' },
  AIML: { fullName: 'Artificial Intelligence & Machine Learning', shortTag: 'AIML', levelHint: 'UG' },
  'CS-AI': { fullName: 'CSE (Artificial Intelligence & Machine Learning)', shortTag: 'CSE-AIML', levelHint: 'UG' },
  CD: { fullName: 'Computer Science & Engineering (Data Science)', shortTag: 'CSE-DS', levelHint: 'UG' },
  DS: { fullName: 'Computer Science & Engineering (Data Science)', shortTag: 'CSE-DS', levelHint: 'UG' },
  CSDS: { fullName: 'Computer Science & Engineering (Data Science)', shortTag: 'CSE-DS', levelHint: 'UG' },
  'CS-DS': { fullName: 'Computer Science & Engineering (Data Science)', shortTag: 'CSE-DS', levelHint: 'UG' },
  CY: { fullName: 'CSE (Cyber Security)', shortTag: 'CSE-CY', levelHint: 'UG' },
  IS: { fullName: 'Information Science & Engineering', shortTag: 'ISE', levelHint: 'UG' },
  ISE: { fullName: 'Information Science & Engineering', shortTag: 'ISE', levelHint: 'UG' },
  EC: { fullName: 'Electronics & Communication Engineering', shortTag: 'ECE', levelHint: 'UG' },
  ECE: { fullName: 'Electronics & Communication Engineering', shortTag: 'ECE', levelHint: 'UG' },
  EE: { fullName: 'Electrical & Electronics Engineering', shortTag: 'EEE', levelHint: 'UG' },
  EEE: { fullName: 'Electrical & Electronics Engineering', shortTag: 'EEE', levelHint: 'UG' },
  ME: { fullName: 'Mechanical Engineering', shortTag: 'ME', levelHint: 'UG' },
  CV: { fullName: 'Civil Engineering', shortTag: 'Civil', levelHint: 'UG' },
  CE: { fullName: 'Civil Engineering', shortTag: 'Civil', levelHint: 'UG' },
  AE: { fullName: 'Aeronautical Engineering', shortTag: 'Aero', levelHint: 'UG' },
  AS: { fullName: 'Aerospace Engineering', shortTag: 'Aero', levelHint: 'UG' },
  BT: { fullName: 'Biotechnology', shortTag: 'Biotech', levelHint: 'UG' },
  MBA: { fullName: 'Master of Business Administration (MBA)', shortTag: 'MBA', levelHint: 'PG' },
  MCA: { fullName: 'Master of Computer Applications (MCA)', shortTag: 'MCA', levelHint: 'PG' },
  MTECH: { fullName: 'Master of Technology (M.Tech)', shortTag: 'M.Tech', levelHint: 'PG' },
  MCS: { fullName: 'M.Tech — Computer Science & Engineering', shortTag: 'M.Tech CSE', levelHint: 'PG' },
  MDE: { fullName: 'M.Tech — Machine Design', shortTag: 'M.Tech MD', levelHint: 'PG' },
  MVL: { fullName: 'M.Tech — VLSI Design & Embedded Systems', shortTag: 'M.Tech VLSI', levelHint: 'PG' },
  BBA: { fullName: 'Bachelor of Business Administration (BBA)', shortTag: 'BBA', levelHint: 'UG' },
  BCA: { fullName: 'Bachelor of Computer Applications (BCA)', shortTag: 'BCA', levelHint: 'UG' },
  BCOM: { fullName: 'Bachelor of Commerce (B.Com)', shortTag: 'B.Com', levelHint: 'UG' },
  BSC: { fullName: 'Bachelor of Science (B.Sc)', shortTag: 'B.Sc', levelHint: 'UG' },
  BA: { fullName: 'Bachelor of Arts (B.A.)', shortTag: 'B.A.', levelHint: 'UG' },
  MCOM: { fullName: 'Master of Commerce (M.Com)', shortTag: 'M.Com', levelHint: 'PG' },
  MSC: { fullName: 'Master of Science (M.Sc)', shortTag: 'M.Sc', levelHint: 'PG' },
}

export interface NormalizedProgramOption {
  id: string
  institution_id: string
  code: string
  shortTag: string
  displayName: string
  level: 'UG' | 'PG'
}

export interface SelectOptionItem {
  value: string
  label: string
  hint?: string
}

export function isAdmittingProgram(program: Pick<GroupProgramOption, 'code' | 'name'>): boolean {
  const codeNorm = String(program.code ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_')
  if (!codeNorm || NON_ADMITTING_CODES.has(codeNorm)) return false

  const nameNorm = String(program.name ?? '').trim()
  if (NON_ADMITTING_CODES.has(nameNorm.toUpperCase().replace(/\s+/g, '_'))) return false
  for (const pat of NON_ADMITTING_NAME_PATTERNS) {
    if (pat.test(nameNorm)) return false
  }
  return true
}

function normalizeLevel(rawLevel: string | null | undefined, code: string, name: string): 'UG' | 'PG' {
  const lv = String(rawLevel ?? '').trim().toUpperCase()
  if (lv === 'PG' || lv === 'POSTGRADUATE' || lv === 'POST_GRADUATE' || lv === 'MASTER') return 'PG'
  if (lv === 'UG' || lv === 'UNDERGRADUATE' || lv === 'UNDER_GRADUATE' || lv === 'BACHELOR') return 'UG'
  const hay = `${code} ${name}`.toUpperCase()
  if (/\b(MBA|MCA|M\.?TECH|M\.?COM|M\.?SC|PG)\b/.test(hay)) return 'PG'
  return 'UG'
}

export function normalizeAdmittingPrograms(programs: GroupProgramOption[]): NormalizedProgramOption[] {
  const seen = new Set<string>()
  const result: NormalizedProgramOption[] = []

  for (const p of programs) {
    if (!isAdmittingProgram(p)) continue
    const codeKey = String(p.code ?? '').trim().toUpperCase()
    const dedupKey = `${p.institution_id}::${codeKey}`
    if (seen.has(dedupKey)) continue
    seen.add(dedupKey)

    const canonical = CANONICAL_PROGRAM_NAMES[codeKey]
    const rawName = String(p.name ?? '').trim()
    const isDescriptiveName =
      rawName.length > Math.max(5, codeKey.length + 2) && rawName.toUpperCase() !== codeKey

    const displayName = isDescriptiveName
      ? rawName
      : canonical?.fullName ?? (rawName || codeKey)

    const shortTag = canonical?.shortTag ?? codeKey
    const level = canonical?.levelHint ?? normalizeLevel(p.program_level, codeKey, displayName)

    result.push({
      id: p.id,
      institution_id: p.institution_id,
      code: p.code,
      shortTag,
      displayName,
      level,
    })
  }

  return result.sort((a, b) => {
    if (a.level !== b.level) return a.level === 'UG' ? -1 : 1
    return a.displayName.localeCompare(b.displayName)
  })
}

export const ENTRY_QUALIFICATION_OPTIONS: ReadonlyArray<{
  id: 'UG_PUC' | 'UG_DIPLOMA' | 'PG_DEGREE'
  label: string
  qualifyingExam: string
  targetLevel: 'UG' | 'PG'
  entryType: 'REGULAR' | 'LATERAL' | 'PG'
}> = [
  {
    id: 'UG_PUC',
    label: '12th / II PUC — Undergraduate (1st Year)',
    qualifyingExam: '12th / II PUC',
    targetLevel: 'UG',
    entryType: 'REGULAR',
  },
  {
    id: 'UG_DIPLOMA',
    label: 'Diploma — Lateral Entry (2nd Year B.E.)',
    qualifyingExam: '3-Year Diploma',
    targetLevel: 'UG',
    entryType: 'LATERAL',
  },
  {
    id: 'PG_DEGREE',
    label: 'Degree / B.E. — Postgraduate (MBA / MCA / M.Tech)',
    qualifyingExam: 'Undergraduate Degree',
    targetLevel: 'PG',
    entryType: 'PG',
  },
]

const QUOTA_LABELS: Record<string, string> = {
  CET: 'KCET (KEA Government Quota)',
  KCET_SNQ: 'KCET — SNQ (Supernumerary Quota)',
  COMEDK: 'COMEDK UGET',
  LATERAL_DCET: 'DCET (Diploma Lateral Entry)',
  PGCET: 'Karnataka PGCET (M.Tech / MBA / MCA)',
  KMAT: 'KMAT / MAT / CMAT',
  MANAGEMENT: 'Management / Direct Admission',
  NRI: 'NRI / Foreign National Quota',
  MERIT_BU: 'Bangalore University Merit Quota',
  SPORTS_CULTURAL: 'Sports / Cultural / Special Category',
  MERIT: 'General Merit Quota',
  OTHER: 'Other / Transfer',
}

export function getQuotaLabel(code: string): string {
  return QUOTA_LABELS[code.toUpperCase()] ?? code.replace(/_/g, ' ')
}

export function getNormalizedQuotaOptions(
  inst: Pick<GroupInstitutionOption, 'university_affiliation' | 'institution_type' | 'name'> | null | undefined,
  entryLevel: 'UG_PUC' | 'UG_DIPLOMA' | 'PG_DEGREE' = 'UG_PUC'
): SelectOptionItem[] {
  const hay = `${inst?.university_affiliation ?? ''} ${inst?.institution_type ?? ''} ${inst?.name ?? ''}`.toUpperCase()
  const isVtuEngg = hay.includes('VTU') || hay.includes('ENGINEERING')
  const isBuDegree = hay.includes('BANGALORE UNIVERSITY') || hay.includes('BCU') || hay.includes('DEGREE')

  let codes: string[]
  if (entryLevel === 'PG_DEGREE') {
    codes = isBuDegree
      ? ['MERIT_BU', 'PGCET', 'MANAGEMENT', 'NRI']
      : ['PGCET', 'KMAT', 'MANAGEMENT', 'NRI']
  } else if (entryLevel === 'UG_DIPLOMA') {
    codes = ['LATERAL_DCET', 'MANAGEMENT', 'NRI']
  } else if (isVtuEngg) {
    codes = ['CET', 'COMEDK', 'KCET_SNQ', 'MANAGEMENT', 'NRI']
  } else if (isBuDegree) {
    codes = ['MERIT_BU', 'MANAGEMENT', 'SPORTS_CULTURAL', 'NRI']
  } else {
    codes = ['CET', 'COMEDK', 'MERIT', 'MANAGEMENT', 'NRI']
  }

  return codes.map((value) => ({ value, label: getQuotaLabel(value) }))
}
