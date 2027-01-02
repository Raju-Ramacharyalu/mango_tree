export type CareerTrackCode =
  | 'SOFTWARE'
  | 'CORE_ENGINEERING'
  | 'DATA_AI'
  | 'EMBEDDED_IOT'
  | 'HIGHER_STUDIES'
  | 'MANAGEMENT'
  | 'ENTREPRENEURSHIP'
  | 'UNDECIDED'

export type AchievementCategoryCode =
  | 'PROJECT'
  | 'INTERNSHIP'
  | 'CERTIFICATION'
  | 'HACKATHON'
  | 'PUBLICATION'
  | 'LEADERSHIP'
  | 'COMPETITION'

export type AchievementVerificationStatus = 'SELF_DECLARED' | 'VERIFIED' | 'NEEDS_INFO'

export interface StudentPoCompetency {
  outcome_code: string
  academic_pct: number
  courses_count: number
  verified_evidence_count: number
  total_evidence_count: number
  score_pct: number
}

export interface StudentCareerProfileRecord {
  student_id: string
  institution_id: string
  headline: string | null
  career_track: CareerTrackCode
  skills: string[]
  github_url: string | null
  linkedin_url: string | null
  portfolio_url: string | null
  coding_profile_url: string | null
  open_to_internships: boolean
  open_to_placements: boolean
}

export interface StudentCareerAchievement {
  id: string
  category: AchievementCategoryCode
  semester_number: number
  title: string
  organization_or_platform: string | null
  role_or_outcome: string | null
  start_date: string | null
  end_date: string | null
  skills_used: string[]
  mapped_outcomes: string[]
  proof_url: string | null
  summary: string | null
  verification_status: AchievementVerificationStatus
  verified_at: string | null
  verifier_note: string | null
  created_at: string
}

export interface StudentOpenDriveItem {
  id: string
  drive_code: string
  company_name: string
  role_title: string
  drive_type: 'FULL_TIME' | 'INTERNSHIP' | 'INTERNSHIP_PLUS_PPO'
  ctc_lpa: number | null
  stipend_monthly: number | null
  location: string | null
  min_cgpa: number
  max_active_backlogs: number
  target_outcomes: string[]
  required_skills: string[]
  min_verified_projects: number
  drive_date: string | null
  registration_deadline: string | null
  description: string | null
  eligible_by_cgpa: boolean
  eligible_by_backlogs: boolean
  application_id: string | null
  application_stage: string | null
}

export interface StudentCareerCopoResponse {
  found: boolean
  can_preview?: boolean
  reason?: string
  student?: {
    id: string
    registration_number: string
    admission_number: string | null
    full_name: string
    email: string | null
    phone: string | null
    photo_url: string | null
    program_code: string
    program_name: string
    current_sem: number
    section_name: string | null
  }
  academic_summary?: {
    cgpa: number
    passed_courses: number
    active_backlogs: number
    courses_mapped_to_po: number
  }
  career_profile?: StudentCareerProfileRecord | null
  po_competencies?: StudentPoCompetency[]
  semester_trajectory?: Array<{
    cycle_code: string
    academic_year: string
    semester_number: number
    sgpa: number
    credits_earned: number
    overall_status: string
  }>
  achievements?: StudentCareerAchievement[]
  applications?: Array<{
    id: string
    drive_id: string
    drive_code: string
    company_name: string
    role_title: string
    drive_type: string
    ctc_lpa: number | null
    stipend_monthly: number | null
    stage: string
    fit_score_snapshot: number | null
    applied_at: string
  }>
  open_drives?: StudentOpenDriveItem[]
}

export const PO_OUTCOME_CATALOG: ReadonlyArray<{ code: string; short: string; label: string }> = [
  { code: 'PO1', short: 'Engg Knowledge', label: 'Engineering Knowledge & Fundamentals' },
  { code: 'PO2', short: 'Problem Analysis', label: 'Problem Analysis & First-Principles Thinking' },
  { code: 'PO3', short: 'Design & Dev', label: 'Design & Development of Solutions' },
  { code: 'PO4', short: 'Investigations', label: 'Investigation, Testing & Data Interpretation' },
  { code: 'PO5', short: 'Modern Tools', label: 'Modern Engineering & Software Tools' },
  { code: 'PO6', short: 'Society & Impact', label: 'Engineer, Safety & Society' },
  { code: 'PO7', short: 'Sustainability', label: 'Environment & Sustainability' },
  { code: 'PO8', short: 'Ethics', label: 'Professional Ethics & Integrity' },
  { code: 'PO9', short: 'Teamwork', label: 'Individual & Team Leadership' },
  { code: 'PO10', short: 'Communication', label: 'Technical Communication & Presentation' },
  { code: 'PO11', short: 'Project Mgmt', label: 'Project Management & Finance' },
  { code: 'PO12', short: 'Lifelong Learn', label: 'Continuous Self-Directed Learning' },
  { code: 'PSO1', short: 'PSO-1 Domain', label: 'Program Specific Outcome 1' },
  { code: 'PSO2', short: 'PSO-2 Systems', label: 'Program Specific Outcome 2' },
  { code: 'PSO3', short: 'PSO-3 Applied', label: 'Program Specific Outcome 3' },
]

export const PO_SHORT_MAP = new Map(PO_OUTCOME_CATALOG.map((o) => [o.code, o.short]))

export const CAREER_TRACK_OPTIONS: ReadonlyArray<{ value: CareerTrackCode; label: string }> = [
  { value: 'SOFTWARE', label: 'Software & Full-Stack Engineering' },
  { value: 'DATA_AI', label: 'Data Science, AI & Machine Learning' },
  { value: 'CORE_ENGINEERING', label: 'Core Engineering (Mech / Civil / EEE / Aero)' },
  { value: 'EMBEDDED_IOT', label: 'VLSI, Embedded Systems & IoT' },
  { value: 'HIGHER_STUDIES', label: 'Higher Studies / Research (GATE / MS)' },
  { value: 'MANAGEMENT', label: 'Product / Consulting / Management' },
  { value: 'ENTREPRENEURSHIP', label: 'Startup / Entrepreneurship' },
  { value: 'UNDECIDED', label: 'Exploring Career Paths' },
]

export const ACHIEVEMENT_CATEGORY_META: Record<
  AchievementCategoryCode,
  { label: string; badgeCls: string; defaultOutcomes: string[] }
> = {
  PROJECT: { label: 'Project', badgeCls: 'bg-indigo-100 text-indigo-800', defaultOutcomes: ['PO2', 'PO3', 'PO5'] },
  INTERNSHIP: { label: 'Internship', badgeCls: 'bg-emerald-100 text-emerald-800', defaultOutcomes: ['PO5', 'PO9', 'PO11'] },
  CERTIFICATION: { label: 'Certification', badgeCls: 'bg-sky-100 text-sky-800', defaultOutcomes: ['PO5', 'PO12'] },
  HACKATHON: { label: 'Hackathon', badgeCls: 'bg-amber-100 text-amber-900', defaultOutcomes: ['PO2', 'PO3', 'PO9'] },
  PUBLICATION: { label: 'Research / Paper', badgeCls: 'bg-purple-100 text-purple-800', defaultOutcomes: ['PO4', 'PO10', 'PO12'] },
  LEADERSHIP: { label: 'Leadership / Club', badgeCls: 'bg-teal-100 text-teal-800', defaultOutcomes: ['PO9', 'PO10', 'PO11'] },
  COMPETITION: { label: 'Technical Contest', badgeCls: 'bg-orange-100 text-orange-800', defaultOutcomes: ['PO2', 'PO5'] },
}

export function parseCommaTags(raw: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of raw.split(/[,;\n]+/)) {
    const clean = part.trim()
    if (!clean) continue
    const key = clean.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      out.push(clean)
    }
  }
  return out
}

export function computeRecruiterFitScore(params: {
  poScores: Record<string, number>
  targetOutcomes: string[]
  studentSkills: string[]
  requiredSkills: string[]
  cgpa: number
  minCgpa: number
  activeBacklogs: number
  maxBacklogs: number
  verifiedProjects: number
  minVerifiedProjects: number
  verifiedAchievements: number
}): {
  fitScore: number
  poMatchPct: number
  skillMatchPct: number
  evidenceScorePct: number
  isEligible: boolean
  eligibilityGaps: string[]
} {
  const gaps: string[] = []
  if (params.cgpa < params.minCgpa) {
    gaps.push(`CGPA ${params.cgpa.toFixed(2)} < ${params.minCgpa.toFixed(2)}`)
  }
  if (params.activeBacklogs > params.maxBacklogs) {
    gaps.push(`${params.activeBacklogs} active backlog(s) > max ${params.maxBacklogs}`)
  }
  if (params.verifiedProjects < params.minVerifiedProjects) {
    gaps.push(`${params.verifiedProjects}/${params.minVerifiedProjects} verified project(s)`)
  }

  // 1. CO-PO Match (50% weight) — uses target POs, falling back to average of available POs
  const targets = params.targetOutcomes.map((o) => o.trim().toUpperCase()).filter(Boolean)
  let poSum = 0
  let poHits = 0
  if (targets.length > 0) {
    for (const oc of targets) {
      const v = params.poScores[oc]
      if (typeof v === 'number' && !Number.isNaN(v)) {
        poSum += v
        poHits += 1
      }
    }
  }
  const allVals = Object.values(params.poScores).filter((v) => typeof v === 'number' && !Number.isNaN(v))
  const poMatchPct =
    poHits > 0
      ? Number((poSum / poHits).toFixed(1))
      : allVals.length > 0
        ? Number((allVals.reduce((a, b) => a + b, 0) / allVals.length).toFixed(1))
        : Number(Math.min(100, params.cgpa * 10).toFixed(1))

  // 2. Skill Match (25% weight)
  const reqSkills = params.requiredSkills.map((s) => s.trim().toLowerCase()).filter(Boolean)
  const stuSkills = new Set(params.studentSkills.map((s) => s.trim().toLowerCase()).filter(Boolean))
  let skillMatchPct = 100
  if (reqSkills.length > 0) {
    const matched = reqSkills.filter(
      (req) => stuSkills.has(req) || Array.from(stuSkills).some((ss) => ss.includes(req) || req.includes(ss))
    ).length
    skillMatchPct = Number(((matched / reqSkills.length) * 100).toFixed(1))
  }

  // 3. Verified Journey Evidence (15% weight) + Academic Standing (10% weight)
  const evidenceScorePct = Math.min(100, params.verifiedProjects * 25 + params.verifiedAchievements * 15)
  const academicStandingPct = Math.min(100, Math.max(0, params.cgpa * 10 - params.activeBacklogs * 15))

  const fitScore = Number(
    (
      poMatchPct * 0.5 +
      skillMatchPct * 0.25 +
      evidenceScorePct * 0.15 +
      academicStandingPct * 0.1
    ).toFixed(1)
  )

  return {
    fitScore,
    poMatchPct,
    skillMatchPct,
    evidenceScorePct,
    isEligible: gaps.length === 0,
    eligibilityGaps: gaps,
  }
}

export function computePortfolioReadiness(params: {
  hasHeadline: boolean
  skillsCount: number
  hasExternalLink: boolean
  achievementsCount: number
  verifiedCount: number
  poCount: number
}): { pct: number; nextTips: string[] } {
  let pts = 0
  const tips: string[] = []

  if (params.hasHeadline) pts += 15
  else tips.push('Add a clear career headline (e.g., "Embedded Systems & Python Builder")')

  if (params.skillsCount >= 3) pts += 15
  else tips.push('Add at least 3 verified technical skills')

  if (params.hasExternalLink) pts += 15
  else tips.push('Link your GitHub, LinkedIn, or Project Portfolio')

  if (params.achievementsCount >= 1) pts += 20
  else tips.push('Log your first Project, Internship, or Certification')

  if (params.verifiedCount >= 1) pts += 20
  else tips.push('Request mentor/faculty verification on a logged project or certificate')

  if (params.poCount >= 1) pts += 15
  else tips.push('CO-PO bars auto-populate as CIE/SEE marks publish')

  return { pct: Math.min(100, pts), nextTips: tips }
}
