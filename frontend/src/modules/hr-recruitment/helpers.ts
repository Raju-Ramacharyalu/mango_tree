import type { CandidateStage, HrCandidateRow } from './types'

export const CANDIDATE_STAGES: ReadonlyArray<{ id: CandidateStage; label: string; cls: string }> = [
  { id: 'APPLIED', label: 'Applied / Walk-in', cls: 'bg-slate-100 text-slate-700' },
  { id: 'SHORTLISTED', label: 'Shortlisted', cls: 'bg-sky-50 text-sky-800 border border-sky-200' },
  { id: 'INTERVIEW_ATTENDED', label: 'Interview Attended', cls: 'bg-blue-50 text-blue-800 border border-blue-200' },
  { id: 'DEMO_LECTURE', label: 'Demo Lecture', cls: 'bg-indigo-50 text-indigo-800 border border-indigo-200' },
  { id: 'PRINCIPAL_ROUND', label: 'Principal / Mgmt Round', cls: 'bg-amber-50 text-amber-900 border border-amber-200' },
  { id: 'OFFER_ISSUED', label: 'Offer Issued', cls: 'bg-purple-50 text-purple-800 border border-purple-200' },
  { id: 'JOINED', label: 'Joined & Onboarded', cls: 'bg-emerald-50 text-emerald-800 border border-emerald-200' },
  { id: 'ON_HOLD', label: 'On Hold', cls: 'bg-orange-50 text-orange-800' },
  { id: 'REJECTED', label: 'Rejected', cls: 'bg-red-50 text-red-700' },
]

export const DESIGNATION_OPTIONS = [
  'Professor',
  'Associate Professor',
  'Assistant Professor',
  'Lecturer',
  'Lab Instructor / Technical Staff',
  'Front Office Executive',
  'Admissions Counselor',
  'Accounts / Office Clerk',
  'Exam Section Staff',
  'Stores / Operations Assistant',
] as const

export const HR_SOURCE_CHANNELS = [
  'WALK_IN',
  'EMAIL_APPLICATION',
  'FACULTY_REFERRAL',
  'LINKEDIN_PORTAL',
  'NEWSPAPER_AD',
  'CAMPUS_DRIVE',
] as const

export function getCandidateStageStyle(stage: CandidateStage): { label: string; cls: string } {
  return CANDIDATE_STAGES.find((s) => s.id === stage) ?? { label: stage, cls: 'bg-slate-100 text-slate-700' }
}

export function clampEvaluationScore(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined || String(raw).trim() === '') return null
  const n = Number(raw)
  if (Number.isNaN(n)) return null
  return Math.min(10, Math.max(0, Number(n.toFixed(1))))
}

export function suggestEmployeeCodePrefix(unitCode: string | null | undefined, academicYear: string): string {
  const cleanUnit =
    String(unitCode ?? 'STF')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 4) || 'STF'
  const yr =
    String(academicYear ?? '26')
      .replace(/[^0-9]/g, '')
      .slice(2, 4) || '26'
  return `${cleanUnit}${yr}`
}

export function summarizeHrPipeline(candidates: HrCandidateRow[]): {
  total: number
  inEvaluation: number
  awaitingPrincipal: number
  offersIssued: number
  joined: number
} {
  let inEvaluation = 0
  let awaitingPrincipal = 0
  let offersIssued = 0
  let joined = 0

  for (const c of candidates) {
    if (['SHORTLISTED', 'INTERVIEW_ATTENDED', 'DEMO_LECTURE'].includes(c.stage)) inEvaluation += 1
    else if (c.stage === 'PRINCIPAL_ROUND') awaitingPrincipal += 1
    else if (c.stage === 'OFFER_ISSUED') offersIssued += 1
    else if (c.stage === 'JOINED') joined += 1
  }

  return {
    total: candidates.length,
    inEvaluation,
    awaitingPrincipal,
    offersIssued,
    joined,
  }
}
