import {
  computeRecruiterFitScore,
  type AchievementCategoryCode,
  type AchievementVerificationStatus,
  type CareerTrackCode,
} from './careerCopoHelpers'

export type DriveTypeCode = 'FULL_TIME' | 'INTERNSHIP' | 'INTERNSHIP_PLUS_PPO'
export type DriveStatusCode = 'DRAFT' | 'OPEN' | 'SHORTLISTING' | 'COMPLETED' | 'CLOSED'
export type ApplicationStageCode =
  | 'APPLIED'
  | 'SHORTLISTED'
  | 'ASSESSMENT'
  | 'INTERVIEW'
  | 'OFFERED'
  | 'ACCEPTED'
  | 'JOINED'
  | 'REJECTED'
  | 'WITHDRAWN'

export interface PlacementDriveRecord {
  id: string
  institution_id: string
  drive_code: string
  academic_year: string
  company_name: string
  role_title: string
  drive_type: DriveTypeCode
  ctc_lpa: number | null
  stipend_monthly: number | null
  location: string | null
  eligible_branches: string[]
  eligible_semesters: number[]
  min_cgpa: number
  max_active_backlogs: number
  target_outcomes: string[]
  required_skills: string[]
  min_verified_projects: number
  drive_date: string | null
  registration_deadline: string | null
  status: DriveStatusCode
  recruiter_share_token: string
  share_enabled: boolean
  description: string | null
  created_at: string
}

export interface PlacementApplicationRecord {
  id: string
  institution_id: string
  drive_id: string
  student_id: string
  stage: ApplicationStageCode
  fit_score_snapshot: number | null
  offered_ctc_lpa: number | null
  offer_letter_ref: string | null
  remarks: string | null
  applied_at: string
}

export interface CohortStudentCopoRow {
  student_id: string
  registration_number: string
  full_name: string
  email: string | null
  phone: string | null
  photo_url: string | null
  program_code: string
  program_name: string
  current_sem: number
  section_name: string | null
  cgpa: number
  passed_courses: number
  active_backlogs: number
  po_scores: Record<string, number>
  headline: string | null
  career_track: CareerTrackCode
  skills: string[]
  github_url: string | null
  linkedin_url: string | null
  portfolio_url: string | null
  open_to_internships: boolean
  open_to_placements: boolean
  total_achievements: number
  verified_achievements: number
  verified_projects: number
  verified_internships: number
  verified_certs: number
}

export interface RankedCohortCandidate {
  student: CohortStudentCopoRow
  fitScore: number
  poMatchPct: number
  skillMatchPct: number
  evidenceScorePct: number
  isEligible: boolean
  eligibilityGaps: string[]
}

export interface PendingAchievementRow {
  id: string
  student_id: string
  category: AchievementCategoryCode
  semester_number: number
  title: string
  organization_or_platform: string | null
  role_or_outcome: string | null
  skills_used: string[]
  mapped_outcomes: string[]
  proof_url: string | null
  summary: string | null
  verification_status: AchievementVerificationStatus
  verifier_note: string | null
  created_at: string
}

export const APPLICATION_STAGE_OPTIONS: ReadonlyArray<{
  value: ApplicationStageCode
  label: string
  badgeCls: string
}> = [
  { value: 'APPLIED', label: 'Applied', badgeCls: 'bg-slate-100 text-slate-700' },
  { value: 'SHORTLISTED', label: 'Shortlisted', badgeCls: 'bg-indigo-100 text-indigo-800' },
  { value: 'ASSESSMENT', label: 'Assessment', badgeCls: 'bg-sky-100 text-sky-800' },
  { value: 'INTERVIEW', label: 'Interview', badgeCls: 'bg-amber-100 text-amber-900' },
  { value: 'OFFERED', label: 'Offered', badgeCls: 'bg-emerald-100 text-emerald-800' },
  { value: 'ACCEPTED', label: 'Accepted', badgeCls: 'bg-emerald-200 text-emerald-950' },
  { value: 'JOINED', label: 'Joined', badgeCls: 'bg-teal-100 text-teal-900' },
  { value: 'REJECTED', label: 'Rejected', badgeCls: 'bg-rose-100 text-rose-800' },
  { value: 'WITHDRAWN', label: 'Withdrawn', badgeCls: 'bg-slate-100 text-slate-500' },
]

export function buildNextDriveCode(existingCodes: string[], yearTwoDigits: string): string {
  const yr = yearTwoDigits.replace(/\D/g, '').slice(-2) || '27'
  const pat = new RegExp(`^DRV-${yr}-(\\d+)$`, 'i')
  let maxSeq = 0
  for (const code of existingCodes) {
    const m = pat.exec(code.trim())
    if (m) {
      const n = Number(m[1])
      if (n > maxSeq) maxSeq = n
    }
  }
  return `DRV-${yr}-${String(maxSeq + 1).padStart(3, '0')}`
}

export function rankCohortForDrive(
  cohort: CohortStudentCopoRow[],
  drive: Pick<
    PlacementDriveRecord,
    | 'eligible_branches'
    | 'eligible_semesters'
    | 'min_cgpa'
    | 'max_active_backlogs'
    | 'target_outcomes'
    | 'required_skills'
    | 'min_verified_projects'
  >
): RankedCohortCandidate[] {
  const branches = new Set((drive.eligible_branches ?? []).map((b) => b.trim().toUpperCase()).filter(Boolean))
  const sems = new Set((drive.eligible_semesters ?? []).map(Number).filter((n) => !Number.isNaN(n)))

  const ranked: RankedCohortCandidate[] = []
  for (const stu of cohort) {
    if (branches.size > 0 && !branches.has(stu.program_code.toUpperCase())) continue
    if (sems.size > 0 && !sems.has(stu.current_sem)) continue

    const fit = computeRecruiterFitScore({
      poScores: stu.po_scores ?? {},
      targetOutcomes: drive.target_outcomes ?? [],
      studentSkills: stu.skills ?? [],
      requiredSkills: drive.required_skills ?? [],
      cgpa: Number(stu.cgpa || 0),
      minCgpa: Number(drive.min_cgpa || 0),
      activeBacklogs: Number(stu.active_backlogs || 0),
      maxBacklogs: Number(drive.max_active_backlogs || 0),
      verifiedProjects: Number(stu.verified_projects || 0),
      minVerifiedProjects: Number(drive.min_verified_projects || 0),
      verifiedAchievements: Number(stu.verified_achievements || 0),
    })

    ranked.push({
      student: stu,
      ...fit,
    })
  }

  return ranked.sort((a, b) => {
    if (a.isEligible !== b.isEligible) return a.isEligible ? -1 : 1
    if (b.fitScore !== a.fitScore) return b.fitScore - a.fitScore
    if (b.student.cgpa !== a.student.cgpa) return b.student.cgpa - a.student.cgpa
    return a.student.registration_number.localeCompare(b.student.registration_number)
  })
}

export function summarizePlacementOutcomes(
  applications: PlacementApplicationRecord[],
  drivesById: Map<string, PlacementDriveRecord>
): {
  totalApplications: number
  shortlistedCount: number
  offersCount: number
  uniquePlacedStudents: number
  highestCtcLpa: number
  avgCtcLpa: number
} {
  const placedStages = new Set<ApplicationStageCode>(['OFFERED', 'ACCEPTED', 'JOINED'])
  const shortlistStages = new Set<ApplicationStageCode>([
    'SHORTLISTED',
    'ASSESSMENT',
    'INTERVIEW',
    'OFFERED',
    'ACCEPTED',
    'JOINED',
  ])

  const placedStudents = new Set<string>()
  const ctcs: number[] = []
  let shortlistedCount = 0
  let offersCount = 0

  for (const app of applications) {
    if (shortlistStages.has(app.stage)) shortlistedCount += 1
    if (placedStages.has(app.stage)) {
      offersCount += 1
      placedStudents.add(app.student_id)
      const ctc = Number(app.offered_ctc_lpa ?? drivesById.get(app.drive_id)?.ctc_lpa ?? 0)
      if (ctc > 0) ctcs.push(ctc)
    }
  }

  const highestCtcLpa = ctcs.length > 0 ? Math.max(...ctcs) : 0
  const avgCtcLpa =
    ctcs.length > 0 ? Number((ctcs.reduce((a, b) => a + b, 0) / ctcs.length).toFixed(2)) : 0

  return {
    totalApplications: applications.length,
    shortlistedCount,
    offersCount,
    uniquePlacedStudents: placedStudents.size,
    highestCtcLpa,
    avgCtcLpa,
  }
}

export function buildRecruiterShortlistUrl(origin: string, shareToken: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '')
  return `${cleanOrigin}/recruiter-shortlist?token=${encodeURIComponent(shareToken)}`
}

function csvCell(v: string | number | null | undefined): string {
  return `"${String(v ?? '').replace(/"/g, '""')}"`
}

export function buildNaacCriterion5Csv(
  applications: PlacementApplicationRecord[],
  drivesById: Map<string, PlacementDriveRecord>,
  studentsById: Map<string, CohortStudentCopoRow>
): string {
  const header = [
    'Academic_Year',
    'Drive_Code',
    'Company_Name',
    'Role_Title',
    'Drive_Type',
    'USN',
    'Student_Name',
    'Branch',
    'Semester',
    'CGPA',
    'CO_PO_Fit_Score',
    'Stage',
    'Offered_CTC_LPA',
    'Offer_Letter_Ref',
    'Applied_Date',
  ].join(',')

  const lines = applications.map((a) => {
    const d = drivesById.get(a.drive_id)
    const s = studentsById.get(a.student_id)
    return [
      csvCell(d?.academic_year ?? ''),
      csvCell(d?.drive_code ?? ''),
      csvCell(d?.company_name ?? ''),
      csvCell(d?.role_title ?? ''),
      csvCell(d?.drive_type ?? ''),
      csvCell(s?.registration_number ?? ''),
      csvCell(s?.full_name ?? ''),
      csvCell(s?.program_code ?? ''),
      csvCell(s?.current_sem ?? ''),
      csvCell(s?.cgpa ?? ''),
      csvCell(a.fit_score_snapshot ?? ''),
      csvCell(a.stage),
      csvCell(a.offered_ctc_lpa ?? d?.ctc_lpa ?? ''),
      csvCell(a.offer_letter_ref ?? ''),
      csvCell(a.applied_at.slice(0, 10)),
    ].join(',')
  })

  return '\uFEFF' + [header, ...lines].join('\r\n')
}
