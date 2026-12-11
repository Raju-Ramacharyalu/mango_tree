import type {
  AdmissionApplicationRow,
  AdmissionDocumentsChecklist,
  AdmissionFeeStatus,
  AdmissionStage,
  GroupInstitutionOption,
} from './types'

export const ADMISSION_STAGES: ReadonlyArray<{ id: AdmissionStage; label: string; cls: string }> = [
  { id: 'ENQUIRY', label: 'Enquiry', cls: 'bg-slate-100 text-slate-700' },
  { id: 'PROSPECTUS_ISSUED', label: 'Prospectus', cls: 'bg-sky-50 text-sky-800 border border-sky-200' },
  { id: 'APPLICATION_SUBMITTED', label: 'Application', cls: 'bg-blue-50 text-blue-800 border border-blue-200' },
  { id: 'DOCUMENTS_VERIFIED', label: 'Docs Verified', cls: 'bg-indigo-50 text-indigo-800 border border-indigo-200' },
  { id: 'SEAT_APPROVED', label: 'Seat Approved', cls: 'bg-amber-50 text-amber-900 border border-amber-200' },
  { id: 'ADMITTED', label: 'Admitted', cls: 'bg-emerald-50 text-emerald-800 border border-emerald-200' },
  { id: 'WAITLISTED', label: 'Waitlisted', cls: 'bg-purple-50 text-purple-800' },
  { id: 'REJECTED', label: 'Rejected', cls: 'bg-red-50 text-red-700' },
  { id: 'DROPPED', label: 'Dropped', cls: 'bg-slate-200 text-slate-500' },
]

export const SOURCE_CHANNELS = [
  'WALK_IN',
  'WEBSITE',
  'REFERRAL',
  'COUNSELOR',
  'CET_KEA',
  'COMEDK',
  'AGENT',
  'CAMPUS_EVENT',
] as const

export const DOCUMENT_ITEMS: ReadonlyArray<{ key: keyof AdmissionDocumentsChecklist; label: string; required?: boolean }> = [
  { key: 'sslc', label: '10th / SSLC Marks Card', required: true },
  { key: 'puc_or_diploma', label: '12th / PUC / Diploma Marks', required: true },
  { key: 'tc', label: 'Transfer Certificate (TC)' },
  { key: 'migration', label: 'Migration / Study Cert.' },
  { key: 'allotment_order', label: 'Counselling / Entrance Allotment Order' },
  { key: 'caste_income', label: 'Caste / Income Cert.' },
  { key: 'photos', label: 'Passport Photos', required: true },
  { key: 'id_proof', label: 'Photo ID Proof', required: true },
]

export function getQuotasForInstitution(
  inst: Pick<GroupInstitutionOption, 'university_affiliation' | 'institution_type' | 'name'> | null | undefined
): string[] {
  const hay = `${inst?.university_affiliation ?? ''} ${inst?.institution_type ?? ''} ${inst?.name ?? ''}`.toUpperCase()
  if (hay.includes('VTU') || hay.includes('ENGINEERING')) {
    return ['CET', 'COMEDK', 'KCET_SNQ', 'MANAGEMENT', 'PGCET', 'KMAT', 'NRI', 'LATERAL_DCET']
  }
  if (hay.includes('BANGALORE UNIVERSITY') || hay.includes('BCU') || hay.includes('DEGREE')) {
    return ['MERIT_BU', 'MANAGEMENT', 'SPORTS_CULTURAL', 'NRI', 'OTHER']
  }
  return ['MERIT', 'CET', 'COMEDK', 'MANAGEMENT', 'PGCET', 'NRI', 'OTHER']
}

export function getStageStyle(stage: AdmissionStage): { label: string; cls: string } {
  return ADMISSION_STAGES.find((s) => s.id === stage) ?? { label: stage, cls: 'bg-slate-100 text-slate-700' }
}

export function computeFeeStatus(expectedTotal: number, paidTotal: number): AdmissionFeeStatus {
  const exp = Math.max(0, Number(expectedTotal) || 0)
  const paid = Math.max(0, Number(paidTotal) || 0)
  if (exp === 0 && paid === 0) return 'PENDING'
  if (paid >= exp && exp > 0) return 'PAID'
  if (paid > 0) return 'PARTIAL'
  return 'PENDING'
}

export function countVerifiedDocs(checklist: AdmissionDocumentsChecklist | null | undefined): {
  verified: number
  total: number
  requiredComplete: boolean
} {
  const c = checklist ?? {}
  const verified = DOCUMENT_ITEMS.filter((item) => Boolean(c[item.key])).length
  const requiredComplete = DOCUMENT_ITEMS.filter((item) => item.required).every((item) => Boolean(c[item.key]))
  return { verified, total: DOCUMENT_ITEMS.length, requiredComplete }
}

export function summarizeAdmissionsPipeline(apps: AdmissionApplicationRow[]): {
  total: number
  enquiries: number
  inProgress: number
  pendingApproval: number
  admitted: number
  totalCollected: number
} {
  let enquiries = 0
  let inProgress = 0
  let pendingApproval = 0
  let admitted = 0
  let totalCollected = 0

  for (const a of apps) {
    totalCollected += Number(a.fee_paid_amount || 0)
    if (a.stage === 'ENQUIRY') enquiries += 1
    else if (a.stage === 'ADMITTED') admitted += 1
    else if (['PROSPECTUS_ISSUED', 'APPLICATION_SUBMITTED', 'DOCUMENTS_VERIFIED', 'SEAT_APPROVED'].includes(a.stage)) {
      inProgress += 1
    }
    if (a.approval_status === 'PENDING' && ['APPLICATION_SUBMITTED', 'DOCUMENTS_VERIFIED'].includes(a.stage)) {
      pendingApproval += 1
    }
  }

  return {
    total: apps.length,
    enquiries,
    inProgress,
    pendingApproval,
    admitted,
    totalCollected,
  }
}
