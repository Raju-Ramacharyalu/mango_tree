import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Award,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Layers,
  Link2,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { resolveUserAccess } from '@/app/rbac'
import { cn } from '@/utils/cn'
import {
  ACHIEVEMENT_CATEGORY_META,
  PO_OUTCOME_CATALOG,
  PO_SHORT_MAP,
  parseCommaTags,
  type StudentCareerCopoResponse,
} from './careerCopoHelpers'
import { printStudentVerifiedTalentSheetPdf } from './studentTalentSheetPrint'
import {
  APPLICATION_STAGE_OPTIONS,
  buildNaacCriterion5Csv,
  buildNextDriveCode,
  buildRecruiterShortlistUrl,
  rankCohortForDrive,
  summarizePlacementOutcomes,
  type ApplicationStageCode,
  type CohortStudentCopoRow,
  type DriveTypeCode,
  type PendingAchievementRow,
  type PlacementApplicationRecord,
  type PlacementDriveRecord,
} from './placementDeskHelpers'

type PlacementTab = 'DRIVES' | 'PIPELINE' | 'VERIFY' | 'TALENT'

export function PlacementsPage() {
  const queryClient = useQueryClient()
  const {
    context,
    activeInstitutionId,
    activeAcademicYear,
    platformRoles,
    memberships,
    previewTier,
    session,
  } = useAppStore()

  const activeMembership = memberships.find((m) => m.institution_id === activeInstitutionId)
  const instName = activeMembership?.institution.name ?? 'Institution'
  const access = resolveUserAccess({ platformRoles, activeMembership, context, previewTier })
  const instRoles = (activeMembership?.roles ?? []).map((r) => r.toUpperCase())
  const canManagePlacements =
    access.isFullAdmin ||
    access.isPrincipalOrExecutive ||
    instRoles.some((r) =>
      ['DEAN_ACADEMICS', 'HOD', 'DEPT_ADMIN', 'DEPT_COORDINATOR', 'ACADEMIC_ADMIN', 'HR_COORDINATOR'].includes(r)
    )

  const [tab, setTab] = useState<PlacementTab>('DRIVES')
  const [selectedDriveId, setSelectedDriveId] = useState<string>('')
  const [showEligibleOnly, setShowEligibleOnly] = useState(true)
  const [matcherSearch, setMatcherSearch] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [printingStudentId, setPrintingStudentId] = useState<string | null>(null)
  const [copiedShareId, setCopiedShareId] = useState<string | null>(null)

  // New Drive composer state
  const [driveModalOpen, setDriveModalOpen] = useState(false)
  const [companyName, setCompanyName] = useState('')
  const [roleTitle, setRoleTitle] = useState('')
  const [driveType, setDriveType] = useState<DriveTypeCode>('FULL_TIME')
  const [ctcLpa, setCtcLpa] = useState('')
  const [stipend, setStipend] = useState('')
  const [location, setLocation] = useState('Bengaluru')
  const [selectedBranches, setSelectedBranches] = useState<string[]>([])
  const [selectedSems, setSelectedSems] = useState<number[]>([7, 8])
  const [minCgpa, setMinCgpa] = useState('6.5')
  const [maxBacklogs, setMaxBacklogs] = useState('0')
  const [minProjects, setMinProjects] = useState('0')
  const [targetOutcomes, setTargetOutcomes] = useState<string[]>(['PO1', 'PO2', 'PO3', 'PO5'])
  const [requiredSkillsText, setRequiredSkillsText] = useState('')
  const [driveDate, setDriveDate] = useState('')
  const [regDeadline, setRegDeadline] = useState('')
  const [driveDesc, setDriveDesc] = useState('')

  // Pipeline filter
  const [pipelineDriveFilter, setPipelineDriveFilter] = useState('ALL')
  const [pipelineStageFilter, setPipelineStageFilter] = useState<'ALL' | ApplicationStageCode>('ALL')

  // Talent Explorer filters
  const [talentBranch, setTalentBranch] = useState('ALL')
  const [talentSem, setTalentSem] = useState('ALL')
  const [talentTargetPo, setTalentTargetPo] = useState('PO3')
  const [talentMinPo, setTalentMinPo] = useState('0')
  const [talentSearch, setTalentSearch] = useState('')

  // Verification Queue filter
  const [verifySearch, setVerifySearch] = useState('')

  const { data: programs = [] } = useQuery<Array<{ id: string; code: string; name: string }>>({
    queryKey: ['placements_programs', activeInstitutionId],
    enabled: Boolean(activeInstitutionId && context === 'INSTITUTION'),
    staleTime: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('programs')
        .select('id, code, name')
        .eq('institution_id', activeInstitutionId!)
        .is('deleted_at', null)
        .order('code')
      if (error) throw error
      return (data ?? []) as Array<{ id: string; code: string; name: string }>
    },
  })

  const { data: drives = [], isLoading: loadingDrives } = useQuery<PlacementDriveRecord[]>({
    queryKey: ['placement_drives', activeInstitutionId],
    enabled: Boolean(activeInstitutionId && context === 'INSTITUTION'),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('placement_drives')
        .select('*')
        .eq('institution_id', activeInstitutionId!)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as PlacementDriveRecord[]
    },
  })

  const { data: applications = [] } = useQuery<PlacementApplicationRecord[]>({
    queryKey: ['placement_applications', activeInstitutionId],
    enabled: Boolean(activeInstitutionId && context === 'INSTITUTION'),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('placement_applications')
        .select('*')
        .eq('institution_id', activeInstitutionId!)
        .order('applied_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as PlacementApplicationRecord[]
    },
  })

  const { data: cohort = [], isLoading: loadingCohort } = useQuery<CohortStudentCopoRow[]>({
    queryKey: ['placement_cohort_copo_matrix', activeInstitutionId],
    enabled: Boolean(activeInstitutionId && context === 'INSTITUTION'),
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_placement_cohort_copo_matrix', {
        p_institution_id: activeInstitutionId!,
        p_branch_codes: null,
        p_semesters: null,
      })
      if (error) throw error
      return (data ?? []) as CohortStudentCopoRow[]
    },
  })

  const { data: pendingAchievements = [] } = useQuery<PendingAchievementRow[]>({
    queryKey: ['placement_pending_achievements', activeInstitutionId],
    enabled: Boolean(activeInstitutionId && context === 'INSTITUTION'),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('student_career_achievements')
        .select(
          'id, student_id, category, semester_number, title, organization_or_platform, role_or_outcome, skills_used, mapped_outcomes, proof_url, summary, verification_status, verifier_note, created_at'
        )
        .eq('institution_id', activeInstitutionId!)
        .in('verification_status', ['SELF_DECLARED', 'NEEDS_INFO'])
        .order('created_at', { ascending: false })
        .limit(200)
      if (error) throw error
      return (data ?? []) as PendingAchievementRow[]
    },
  })

  const drivesById = useMemo(() => new Map(drives.map((d) => [d.id, d])), [drives])
  const studentsById = useMemo(() => new Map(cohort.map((s) => [s.student_id, s])), [cohort])

  const activeDrive = useMemo(
    () => drives.find((d) => d.id === selectedDriveId) ?? drives[0] ?? null,
    [drives, selectedDriveId]
  )

  const driveAppByStudent = useMemo(() => {
    const map = new Map<string, PlacementApplicationRecord>()
    if (!activeDrive) return map
    for (const a of applications) {
      if (a.drive_id === activeDrive.id) map.set(a.student_id, a)
    }
    return map
  }, [applications, activeDrive])

  const rankedForDrive = useMemo(() => {
    if (!activeDrive) return []
    const all = rankCohortForDrive(cohort, activeDrive)
    const q = matcherSearch.trim().toLowerCase()
    return all.filter((item) => {
      if (showEligibleOnly && !item.isEligible) return false
      if (!q) return true
      const s = item.student
      const hay = `${s.registration_number} ${s.full_name} ${s.program_code} ${s.headline ?? ''} ${s.skills.join(' ')}`.toLowerCase()
      return hay.includes(q)
    })
  }, [cohort, activeDrive, showEligibleOnly, matcherSearch])

  const placementKpis = useMemo(
    () => summarizePlacementOutcomes(applications, drivesById),
    [applications, drivesById]
  )

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['placement_drives', activeInstitutionId] })
    queryClient.invalidateQueries({ queryKey: ['placement_applications', activeInstitutionId] })
    queryClient.invalidateQueries({ queryKey: ['placement_cohort_copo_matrix', activeInstitutionId] })
    queryClient.invalidateQueries({ queryKey: ['placement_pending_achievements', activeInstitutionId] })
  }

  const createDriveMutation = useMutation({
    mutationFn: async () => {
      if (!companyName.trim() || !roleTitle.trim()) {
        throw new Error('Company Name and Role Title are required.')
      }
      const yr = new Date().getFullYear().toString().slice(-2)
      const driveCode = buildNextDriveCode(
        drives.map((d) => d.drive_code),
        yr
      )
      const { data, error } = await supabase
        .from('placement_drives')
        .insert({
          institution_id: activeInstitutionId!,
          drive_code: driveCode,
          academic_year: activeAcademicYear || '2026-27',
          company_name: companyName.trim(),
          role_title: roleTitle.trim(),
          drive_type: driveType,
          ctc_lpa: ctcLpa.trim() ? Number(ctcLpa) : null,
          stipend_monthly: stipend.trim() ? Number(stipend) : null,
          location: location.trim() || null,
          eligible_branches: selectedBranches,
          eligible_semesters: selectedSems.length > 0 ? selectedSems : [7, 8],
          min_cgpa: Number(minCgpa) || 0,
          max_active_backlogs: Number(maxBacklogs) || 0,
          target_outcomes: targetOutcomes.length > 0 ? targetOutcomes : ['PO1', 'PO2', 'PO3', 'PO5'],
          required_skills: parseCommaTags(requiredSkillsText),
          min_verified_projects: Number(minProjects) || 0,
          drive_date: driveDate || null,
          registration_deadline: regDeadline || null,
          status: 'OPEN',
          description: driveDesc.trim() || null,
          created_by: session?.user.id ?? null,
          updated_by: session?.user.id ?? null,
        })
        .select('id, drive_code')
        .single()
      if (error) throw error
      return data as { id: string; drive_code: string }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Created ${res.drive_code} — ${companyName.trim()}. CO-PO Matcher is live!`)
      setSelectedDriveId(res.id)
      setDriveModalOpen(false)
      setCompanyName('')
      setRoleTitle('')
      setCtcLpa('')
      setStipend('')
      setRequiredSkillsText('')
      setDriveDesc('')
      invalidateAll()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Failed to create drive'),
  })

  const toggleShareMutation = useMutation({
    mutationFn: async (drive: PlacementDriveRecord) => {
      const next = !drive.share_enabled
      const { error } = await supabase
        .from('placement_drives')
        .update({ share_enabled: next, updated_by: session?.user.id ?? null })
        .eq('id', drive.id)
        .eq('institution_id', activeInstitutionId!)
      if (error) throw error
      return { drive, next }
    },
    onSuccess: ({ drive, next }) => {
      setNotice(
        next
          ? `Enabled zero-login Recruiter Shortlist Link for ${drive.company_name}.`
          : `Disabled public Recruiter Share Link for ${drive.company_name}.`
      )
      invalidateAll()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Failed to toggle share link'),
  })

  const shortlistCandidateMutation = useMutation({
    mutationFn: async ({
      driveId,
      studentId,
      fitScore,
    }: {
      driveId: string
      studentId: string
      fitScore: number
    }) => {
      const { error } = await supabase.from('placement_applications').upsert(
        {
          institution_id: activeInstitutionId!,
          drive_id: driveId,
          student_id: studentId,
          stage: 'SHORTLISTED',
          fit_score_snapshot: fitScore,
          updated_by: session?.user.id ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'drive_id,student_id' }
      )
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Student shortlisted with live CO-PO Fit Score.')
      invalidateAll()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Failed to shortlist student'),
  })

  const updateApplicationMutation = useMutation({
    mutationFn: async ({
      id,
      stage,
      offeredCtc,
      offerRef,
    }: {
      id: string
      stage: ApplicationStageCode
      offeredCtc?: number | null
      offerRef?: string | null
    }) => {
      const patch: Record<string, unknown> = {
        stage,
        updated_by: session?.user.id ?? null,
        updated_at: new Date().toISOString(),
      }
      if (offeredCtc !== undefined) patch.offered_ctc_lpa = offeredCtc
      if (offerRef !== undefined) patch.offer_letter_ref = offerRef
      const { error } = await supabase
        .from('placement_applications')
        .update(patch)
        .eq('id', id)
        .eq('institution_id', activeInstitutionId!)
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Application stage updated.')
      invalidateAll()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Failed to update stage'),
  })

  const verifyAchievementMutation = useMutation({
    mutationFn: async ({
      id,
      status,
      note,
    }: {
      id: string
      status: 'VERIFIED' | 'NEEDS_INFO'
      note?: string
    }) => {
      const { error } = await supabase
        .from('student_career_achievements')
        .update({
          verification_status: status,
          verified_by: session?.user.id ?? null,
          verified_at: new Date().toISOString(),
          verifier_note: note ?? null,
        })
        .eq('id', id)
        .eq('institution_id', activeInstitutionId!)
      if (error) throw error
    },
    onSuccess: (_, vars) => {
      setErrorMsg(null)
      setNotice(
        vars.status === 'VERIFIED'
          ? 'Student milestone stamped Institution Verified — CO-PO score updated.'
          : 'Sent back to student with request for more info.'
      )
      invalidateAll()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Verification failed'),
  })

  const handlePrintTalentSheet = async (studentId: string) => {
    if (!activeInstitutionId) return
    setPrintingStudentId(studentId)
    try {
      const { data, error } = await supabase.rpc('get_student_career_copo_profile', {
        p_institution_id: activeInstitutionId,
        p_student_id: studentId,
        p_preview_usn: null,
      })
      if (error) throw error
      await printStudentVerifiedTalentSheetPdf({
        institutionId: activeInstitutionId,
        institutionName: instName,
        data: data as StudentCareerCopoResponse,
      })
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Could not open Talent Sheet PDF')
    } finally {
      setPrintingStudentId(null)
    }
  }

  const handleCopyRecruiterLink = (drive: PlacementDriveRecord) => {
    const url = buildRecruiterShortlistUrl(window.location.origin, drive.recruiter_share_token)
    navigator.clipboard?.writeText(url)
    setCopiedShareId(drive.id)
    window.setTimeout(() => setCopiedShareId((cur) => (cur === drive.id ? null : cur)), 2000)
  }

  const filteredPipeline = useMemo(() => {
    return applications.filter((a) => {
      if (pipelineDriveFilter !== 'ALL' && a.drive_id !== pipelineDriveFilter) return false
      if (pipelineStageFilter !== 'ALL' && a.stage !== pipelineStageFilter) return false
      return true
    })
  }, [applications, pipelineDriveFilter, pipelineStageFilter])

  const filteredVerifyQueue = useMemo(() => {
    const q = verifySearch.trim().toLowerCase()
    if (!q) return pendingAchievements
    return pendingAchievements.filter((a) => {
      const stu = studentsById.get(a.student_id)
      const hay = `${stu?.registration_number ?? ''} ${stu?.full_name ?? ''} ${stu?.program_code ?? ''} ${a.title} ${a.organization_or_platform ?? ''}`.toLowerCase()
      return hay.includes(q)
    })
  }, [pendingAchievements, studentsById, verifySearch])

  const filteredTalent = useMemo(() => {
    const minPoNum = Number(talentMinPo) || 0
    const q = talentSearch.trim().toLowerCase()
    return cohort
      .filter((s) => {
        if (talentBranch !== 'ALL' && s.program_code !== talentBranch) return false
        if (talentSem !== 'ALL' && String(s.current_sem) !== talentSem) return false
        if (minPoNum > 0 && Number(s.po_scores?.[talentTargetPo] ?? 0) < minPoNum) return false
        if (q) {
          const hay = `${s.registration_number} ${s.full_name} ${s.program_code} ${s.headline ?? ''} ${s.skills.join(' ')}`.toLowerCase()
          if (!hay.includes(q)) return false
        }
        return true
      })
      .sort(
        (a, b) =>
          Number(b.po_scores?.[talentTargetPo] ?? 0) - Number(a.po_scores?.[talentTargetPo] ?? 0) ||
          b.cgpa - a.cgpa
      )
  }, [cohort, talentBranch, talentSem, talentTargetPo, talentMinPo, talentSearch])

  const exportNaac5Csv = () => {
    if (filteredPipeline.length === 0) return
    const csv = buildNaacCriterion5Csv(filteredPipeline, drivesById, studentsById)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `NAAC_Criterion5_Placements_${activeAcademicYear || '2026-27'}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!activeInstitutionId || context === 'PLATFORM') {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center space-y-2">
        <Building2 className="h-8 w-8 text-indigo-500 mx-auto" />
        <h1 className="text-lg font-semibold text-slate-900">Select an Institution Workspace</h1>
        <p className="text-sm text-slate-500">
          Switch to <strong>Institution</strong> mode to open the Placement &amp; CO–PO Talent Desk.
        </p>
      </div>
    )
  }

  const toggleItem = <T,>(arr: T[], val: T, setter: (v: T[]) => void) => {
    setter(arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val])
  }

  return (
    <div className="space-y-5">
      {/* Executive Header Banner */}
      <div className="rounded-2xl mt-indigo-hero text-white p-5 shadow-md flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
            Competency-First Hiring · {instName}
          </p>
          <h1 className="text-xl font-extrabold text-white mt-0.5">
            Placements, Internships &amp; CO–PO Talent Matcher
          </h1>
          <p className="text-xs text-indigo-100/85 mt-0.5">
            Match recruiters directly to verified CO–PO engineering scores and Sem 1→8 project proof — not last-minute CV forms.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2.5 text-center text-xs">
          <div className="rounded-xl bg-white/10 border border-white/15 px-3 py-2">
            <p className="text-[10px] uppercase text-amber-200 font-bold">Drives</p>
            <p className="text-lg font-extrabold">{drives.length}</p>
          </div>
          <div className="rounded-xl bg-white/10 border border-white/15 px-3 py-2">
            <p className="text-[10px] uppercase text-amber-200 font-bold">Placed</p>
            <p className="text-lg font-extrabold">{placementKpis.uniquePlacedStudents}</p>
          </div>
          <div className="rounded-xl bg-white/10 border border-white/15 px-3 py-2">
            <p className="text-[10px] uppercase text-amber-200 font-bold">Top CTC</p>
            <p className="text-lg font-extrabold">
              {placementKpis.highestCtcLpa > 0 ? `₹${placementKpis.highestCtcLpa}L` : '—'}
            </p>
          </div>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-800">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" /> {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {errorMsg}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="border-b border-slate-200 flex gap-6 text-sm overflow-x-auto">
        {(
          [
            { id: 'DRIVES', label: 'Drives & CO–PO Matcher', badge: drives.length, icon: Sparkles },
            { id: 'PIPELINE', label: 'Offer Pipeline (NAAC 5.2)', badge: applications.length, icon: Briefcase },
            { id: 'VERIFY', label: 'Verify Student Proofs', badge: pendingAchievements.length, icon: ShieldCheck },
            { id: 'TALENT', label: 'CO–PO Talent Explorer', badge: cohort.length, icon: Layers },
          ] as const
        ).map(({ id, label, badge, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={cn(
              'pb-2.5 font-medium border-b-2 transition whitespace-nowrap inline-flex items-center gap-1.5',
              tab === id
                ? 'border-indigo-600 text-indigo-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
            {badge > 0 && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.2 text-[10px] font-bold',
                  id === 'VERIFY' ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700'
                )}
              >
                {badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* TAB 1: DRIVES & CO-PO MATCHER */}
      {tab === 'DRIVES' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start text-xs">
          {/* Left: Drives List */}
          <div className="lg:col-span-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-slate-900">Campus Drives ({drives.length})</h2>
              {canManagePlacements && (
                <button
                  type="button"
                  onClick={() => setDriveModalOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#1A1C4B] px-3 py-1.5 font-bold text-white hover:bg-indigo-900"
                >
                  <Plus className="h-3.5 w-3.5 text-amber-300" /> New Drive
                </button>
              )}
            </div>

            {loadingDrives ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-slate-500">
                Loading drives...
              </div>
            ) : drives.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-slate-500 space-y-2">
                <Briefcase className="h-7 w-7 text-indigo-400 mx-auto" />
                <p className="font-semibold text-slate-700">No Placement Drives Yet</p>
                <p>Create your first drive with target POs (e.g., PO2, PO3, PO5) to rank your students automatically.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {drives.map((d) => {
                  const selected = activeDrive?.id === d.id
                  const appCount = applications.filter((a) => a.drive_id === d.id).length
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setSelectedDriveId(d.id)}
                      className={cn(
                        'w-full text-left rounded-xl border p-3.5 transition space-y-1.5',
                        selected
                          ? 'border-indigo-500 bg-indigo-50/70 shadow-xs'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-indigo-900">{d.drive_code}</span>
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-bold',
                            d.status === 'OPEN'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-700'
                          )}
                        >
                          {d.status}
                        </span>
                      </div>
                      <p className="text-sm font-extrabold text-slate-900">{d.company_name}</p>
                      <p className="text-slate-600">{d.role_title}</p>
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-500 pt-1">
                        <span>
                          {d.ctc_lpa ? `₹${d.ctc_lpa} LPA` : d.stipend_monthly ? `₹${d.stipend_monthly}/mo` : d.drive_type} ·{' '}
                          {d.eligible_branches.length > 0 ? d.eligible_branches.join(', ') : 'All Branches'}
                        </span>
                        <span className="font-bold text-indigo-800">{appCount} in pipeline</span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Right: Live CO-PO Competency Fit Matcher for Active Drive */}
          <div className="lg:col-span-8 space-y-4">
            {!activeDrive ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-500">
                Select or create a drive on the left to launch the CO–PO Recruiter Matcher.
              </div>
            ) : (
              <>
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-indigo-900">{activeDrive.drive_code}</span>
                        <span className="rounded-full bg-indigo-100 text-indigo-900 px-2 py-0.5 text-[10px] font-bold">
                          {activeDrive.drive_type.replace(/_/g, ' ')}
                        </span>
                        {activeDrive.ctc_lpa && (
                          <span className="rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[10px] font-bold">
                            ₹{activeDrive.ctc_lpa} LPA
                          </span>
                        )}
                      </div>
                      <h2 className="text-base font-extrabold text-slate-900 mt-1">
                        {activeDrive.company_name} — {activeDrive.role_title}
                      </h2>
                      <p className="text-slate-600 mt-0.5">
                        Min CGPA <strong>{activeDrive.min_cgpa}</strong> · Max Backlogs{' '}
                        <strong>{activeDrive.max_active_backlogs}</strong> · Target POs:{' '}
                        <strong className="text-indigo-900">{activeDrive.target_outcomes.join(', ')}</strong>
                        {activeDrive.required_skills.length > 0
                          ? ` · Skills: ${activeDrive.required_skills.join(', ')}`
                          : ''}
                      </p>
                    </div>

                    {/* Zero-Login Recruiter Share Link Controls */}
                    {canManagePlacements && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleShareMutation.mutate(activeDrive)}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-bold transition',
                            activeDrive.share_enabled
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          )}
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          {activeDrive.share_enabled ? 'Recruiter Link Active' : 'Enable Recruiter Link'}
                        </button>
                        {activeDrive.share_enabled && (
                          <button
                            type="button"
                            onClick={() => handleCopyRecruiterLink(activeDrive)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#1A1C4B] px-3 py-1.5 font-bold text-white hover:bg-indigo-900"
                          >
                            <Copy className="h-3.5 w-3.5 text-amber-300" />
                            {copiedShareId === activeDrive.id ? 'Link Copied!' : 'Copy HR Shortlist URL'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Matcher Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <div className="relative flex-1 min-w-[200px] max-w-sm">
                      <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
                      <input
                        value={matcherSearch}
                        onChange={(e) => setMatcherSearch(e.target.value)}
                        placeholder="Filter matched students by USN, name, skill..."
                        className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5"
                      />
                    </div>
                    <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showEligibleOnly}
                        onChange={(e) => setShowEligibleOnly(e.target.checked)}
                        className="rounded border-slate-300 text-indigo-600"
                      />
                      Eligible Only ({rankedForDrive.length} shown)
                    </label>
                  </div>
                </div>

                {/* Ranked Candidate Table */}
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="px-3.5 py-2.5">Student &amp; Skills</th>
                          <th className="px-3.5 py-2.5 text-center">CGPA / Backlogs</th>
                          <th className="px-3.5 py-2.5">Target CO–PO Fit</th>
                          <th className="px-3.5 py-2.5 text-center">Verified Proofs</th>
                          <th className="px-3.5 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {loadingCohort ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                              Scoring student CO–PO profiles...
                            </td>
                          </tr>
                        ) : rankedForDrive.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                              No students match the current drive eligibility criteria. Uncheck &quot;Eligible Only&quot; to inspect near-matches.
                            </td>
                          </tr>
                        ) : (
                          rankedForDrive.slice(0, 100).map((row) => {
                            const s = row.student
                            const app = driveAppByStudent.get(s.student_id)
                            return (
                              <tr key={s.student_id} className="hover:bg-slate-50">
                                <td className="px-3.5 py-2.5">
                                  <p className="font-bold text-slate-900">
                                    {s.full_name}{' '}
                                    <span className="font-mono text-indigo-800">({s.registration_number})</span>
                                  </p>
                                  <p className="text-[10px] text-slate-500">
                                    {s.program_code} · Sem {s.current_sem}
                                    {s.headline ? ` · ${s.headline}` : ''}
                                  </p>
                                  {s.skills.length > 0 && (
                                    <div className="flex flex-wrap gap-1 mt-1">
                                      {s.skills.slice(0, 5).map((sk) => (
                                        <span
                                          key={sk}
                                          className="rounded bg-indigo-50 text-indigo-800 px-1.5 py-0.2 text-[9px] font-bold"
                                        >
                                          {sk}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3.5 py-2.5 text-center whitespace-nowrap">
                                  <p className="font-mono font-extrabold text-slate-900">
                                    {s.cgpa > 0 ? s.cgpa.toFixed(2) : '—'}
                                  </p>
                                  <p
                                    className={cn(
                                      'text-[10px] font-semibold',
                                      s.active_backlogs > 0 ? 'text-rose-700' : 'text-emerald-700'
                                    )}
                                  >
                                    {s.active_backlogs} backlogs
                                  </p>
                                </td>
                                <td className="px-3.5 py-2.5">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={cn(
                                        'rounded-full px-2 py-0.5 font-mono text-[11px] font-extrabold',
                                        row.fitScore >= 75
                                          ? 'bg-emerald-100 text-emerald-900'
                                          : row.fitScore >= 55
                                            ? 'bg-amber-100 text-amber-900'
                                            : 'bg-slate-100 text-slate-700'
                                      )}
                                    >
                                      {row.fitScore}% Fit
                                    </span>
                                    <span className="text-[10px] text-slate-500">
                                      PO {row.poMatchPct}% · Skill {row.skillMatchPct}%
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {activeDrive.target_outcomes.slice(0, 4).map((oc) => (
                                      <span
                                        key={oc}
                                        className="rounded bg-slate-100 px-1.5 py-0.2 font-mono text-[9px] text-slate-700"
                                      >
                                        {oc}:{s.po_scores?.[oc] != null ? `${s.po_scores[oc]}%` : '—'}
                                      </span>
                                    ))}
                                  </div>
                                  {!row.isEligible && (
                                    <p className="text-[9px] text-rose-700 mt-0.5">{row.eligibilityGaps.join(' · ')}</p>
                                  )}
                                </td>
                                <td className="px-3.5 py-2.5 text-center whitespace-nowrap">
                                  <p className="font-bold text-slate-900">{s.verified_achievements} Verified</p>
                                  <p className="text-[10px] text-slate-500">
                                    {s.verified_projects} Proj · {s.verified_internships} Int
                                  </p>
                                </td>
                                <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-1.5">
                                  <button
                                    type="button"
                                    disabled={printingStudentId === s.student_id}
                                    onClick={() => void handlePrintTalentSheet(s.student_id)}
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-50"
                                    title="Print 1-Page Institution-Verified CO-PO Talent Sheet PDF"
                                  >
                                    <Printer className="h-3 w-3" />
                                    {printingStudentId === s.student_id ? '...' : 'Talent PDF'}
                                  </button>
                                  {app ? (
                                    <span className="inline-block rounded-full bg-indigo-100 text-indigo-900 px-2.5 py-1 text-[10px] font-bold">
                                      {app.stage}
                                    </span>
                                  ) : (
                                    canManagePlacements && (
                                      <button
                                        type="button"
                                        disabled={shortlistCandidateMutation.isPending}
                                        onClick={() =>
                                          shortlistCandidateMutation.mutate({
                                            driveId: activeDrive.id,
                                            studentId: s.student_id,
                                            fitScore: row.fitScore,
                                          })
                                        }
                                        className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-emerald-700"
                                      >
                                        <UserCheck className="h-3 w-3" /> Shortlist
                                      </button>
                                    )
                                  )}
                                </td>
                              </tr>
                            )
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: OFFER PIPELINE & NAAC CRITERION 5 */}
      {tab === 'PIPELINE' && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <p className="text-[10px] font-bold uppercase text-slate-500">Total Applications</p>
              <p className="text-xl font-extrabold text-slate-900 mt-0.5">{placementKpis.totalApplications}</p>
            </div>
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3">
              <p className="text-[10px] font-bold uppercase text-indigo-700">Shortlisted+</p>
              <p className="text-xl font-extrabold text-indigo-950 mt-0.5">{placementKpis.shortlistedCount}</p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
              <p className="text-[10px] font-bold uppercase text-emerald-700">Total Offers</p>
              <p className="text-xl font-extrabold text-emerald-950 mt-0.5">{placementKpis.offersCount}</p>
            </div>
            <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3">
              <p className="text-[10px] font-bold uppercase text-teal-800">Unique Placed</p>
              <p className="text-xl font-extrabold text-teal-950 mt-0.5">{placementKpis.uniquePlacedStudents}</p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
              <p className="text-[10px] font-bold uppercase text-amber-800">Avg / Max CTC</p>
              <p className="text-xl font-extrabold text-amber-950 mt-0.5">
                {placementKpis.avgCtcLpa > 0
                  ? `₹${placementKpis.avgCtcLpa}L / ₹${placementKpis.highestCtcLpa}L`
                  : '—'}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={pipelineDriveFilter}
                onChange={(e) => setPipelineDriveFilter(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="ALL">All Campus Drives ({drives.length})</option>
                {drives.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.drive_code} — {d.company_name}
                  </option>
                ))}
              </select>
              <select
                value={pipelineStageFilter}
                onChange={(e) => setPipelineStageFilter(e.target.value as 'ALL' | ApplicationStageCode)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="ALL">All Stages</option>
                {APPLICATION_STAGE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={filteredPipeline.length === 0}
              onClick={exportNaac5Csv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" /> Export NAAC Criterion 5 CSV
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3.5 py-2.5">Student</th>
                    <th className="px-3.5 py-2.5">Company &amp; Role</th>
                    <th className="px-3.5 py-2.5 text-center">Fit %</th>
                    <th className="px-3.5 py-2.5 text-center">Stage</th>
                    <th className="px-3.5 py-2.5">Offered CTC / Ref</th>
                    <th className="px-3.5 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPipeline.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No applications in this filter yet. Shortlist students from the <strong>Drives &amp; CO–PO Matcher</strong> tab.
                      </td>
                    </tr>
                  ) : (
                    filteredPipeline.map((a) => {
                      const d = drivesById.get(a.drive_id)
                      const s = studentsById.get(a.student_id)
                      return (
                        <tr key={a.id} className="hover:bg-slate-50">
                          <td className="px-3.5 py-2.5">
                            <p className="font-bold text-slate-900">{s?.full_name ?? 'Student'}</p>
                            <p className="text-[10px] font-mono text-slate-500">
                              {s?.registration_number ?? ''} · {s?.program_code ?? ''} · CGPA {s?.cgpa?.toFixed(2) ?? '—'}
                            </p>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <p className="font-bold text-indigo-900">{d?.company_name ?? 'Drive'}</p>
                            <p className="text-[10px] text-slate-500">
                              {d?.drive_code} · {d?.role_title}
                            </p>
                          </td>
                          <td className="px-3.5 py-2.5 text-center font-mono font-bold text-slate-800">
                            {a.fit_score_snapshot != null ? `${a.fit_score_snapshot}%` : '—'}
                          </td>
                          <td className="px-3.5 py-2.5 text-center">
                            {canManagePlacements ? (
                              <select
                                value={a.stage}
                                onChange={(e) =>
                                  updateApplicationMutation.mutate({
                                    id: a.id,
                                    stage: e.target.value as ApplicationStageCode,
                                  })
                                }
                                className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold"
                              >
                                {APPLICATION_STAGE_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="rounded-full bg-indigo-50 text-indigo-800 px-2 py-0.5 text-[10px] font-bold">
                                {a.stage}
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <p className="font-mono font-bold text-emerald-800">
                              {a.offered_ctc_lpa ?? d?.ctc_lpa ? `₹${a.offered_ctc_lpa ?? d?.ctc_lpa} LPA` : '—'}
                            </p>
                            {a.offer_letter_ref && (
                              <p className="text-[10px] text-slate-500">Ref: {a.offer_letter_ref}</p>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-1">
                            {canManagePlacements && (
                              <button
                                type="button"
                                onClick={() => {
                                  const ctcStr = window.prompt(
                                    `Enter Offered CTC (in LPA) for ${s?.full_name ?? 'student'}:`,
                                    String(a.offered_ctc_lpa ?? d?.ctc_lpa ?? '')
                                  )
                                  if (ctcStr === null) return
                                  const refStr = window.prompt(
                                    'Offer Letter Reference No. (optional):',
                                    a.offer_letter_ref ?? ''
                                  )
                                  updateApplicationMutation.mutate({
                                    id: a.id,
                                    stage: a.stage === 'OFFERED' || a.stage === 'ACCEPTED' || a.stage === 'JOINED' ? a.stage : 'OFFERED',
                                    offeredCtc: ctcStr.trim() ? Number(ctcStr) : null,
                                    offerRef: refStr?.trim() || null,
                                  })
                                }}
                                className="rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-900 hover:bg-emerald-100"
                              >
                                Log Offer
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handlePrintTalentSheet(a.student_id)}
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              PDF
                            </button>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: STUDENT ACHIEVEMENT VERIFICATION QUEUE */}
      {tab === 'VERIFY' && (
        <div className="space-y-4 text-xs">
          <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                Pending Student Portfolio Proofs ({filteredVerifyQueue.length})
              </h2>
              <p className="text-[11px] text-slate-500">
                Verify student Projects, Internships &amp; Certifications so recruiters see tamper-proof institutional endorsements.
              </p>
            </div>
            <div className="relative min-w-[220px]">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                value={verifySearch}
                onChange={(e) => setVerifySearch(e.target.value)}
                placeholder="Search USN, student, project..."
                className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden divide-y divide-slate-100">
            {filteredVerifyQueue.length === 0 ? (
              <div className="p-8 text-center text-slate-500">
                No unverified student portfolio submissions waiting for review.
              </div>
            ) : (
              filteredVerifyQueue.map((a) => {
                const stu = studentsById.get(a.student_id)
                const meta = ACHIEVEMENT_CATEGORY_META[a.category] ?? {
                  label: a.category,
                  badgeCls: 'bg-slate-100 text-slate-700',
                }
                return (
                  <div key={a.id} className="p-4 flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-bold text-indigo-900">
                          {stu?.registration_number ?? 'USN'}
                        </span>
                        <span className="font-bold text-slate-900">{stu?.full_name ?? 'Student'}</span>
                        <span className="text-slate-500">
                          ({stu?.program_code ?? ''} · Sem {a.semester_number})
                        </span>
                        <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', meta.badgeCls)}>
                          {meta.label}
                        </span>
                        {a.mapped_outcomes.map((oc) => (
                          <span
                            key={oc}
                            className="rounded bg-indigo-50 text-indigo-800 px-1.5 py-0.2 font-mono text-[10px] font-bold"
                          >
                            {oc}
                          </span>
                        ))}
                      </div>
                      <p className="text-sm font-bold text-slate-900">
                        {a.title}
                        {a.organization_or_platform ? ` — ${a.organization_or_platform}` : ''}
                      </p>
                      {a.summary && <p className="text-slate-600">{a.summary}</p>}
                      {a.proof_url && (
                        <a
                          href={a.proof_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-bold text-indigo-700 hover:underline"
                        >
                          Inspect Proof / Repo <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                    {canManagePlacements && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => verifyAchievementMutation.mutate({ id: a.id, status: 'VERIFIED' })}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
                        >
                          <Check className="h-3.5 w-3.5" /> Verify Proof
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const note = window.prompt('Note to student (e.g., attach GitHub link or certificate):', '')
                            if (note !== null) {
                              verifyAchievementMutation.mutate({
                                id: a.id,
                                status: 'NEEDS_INFO',
                                note,
                              })
                            }
                          }}
                          className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 font-semibold text-amber-900 hover:bg-amber-100"
                        >
                          Needs Info
                        </button>
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 4: CO-PO TALENT EXPLORER */}
      {tab === 'TALENT' && (
        <div className="space-y-4 text-xs">
          <div className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                value={talentSearch}
                onChange={(e) => setTalentSearch(e.target.value)}
                placeholder="Search USN, name, skill..."
                className="w-full rounded-md border border-slate-300 pl-8 pr-2.5 py-1.5"
              />
            </div>
            <select
              value={talentBranch}
              onChange={(e) => setTalentBranch(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="ALL">All Branches</option>
              {programs.map((p) => (
                <option key={p.id} value={p.code}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
            <select
              value={talentSem}
              onChange={(e) => setTalentSem(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="ALL">All Semesters</option>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={String(n)}>
                  Semester {n}
                </option>
              ))}
            </select>
            <select
              value={talentTargetPo}
              onChange={(e) => setTalentTargetPo(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
            >
              {PO_OUTCOME_CATALOG.map((po) => (
                <option key={po.code} value={po.code}>
                  Rank by {po.code} ({po.short})
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              max={100}
              value={talentMinPo}
              onChange={(e) => setTalentMinPo(e.target.value)}
              placeholder={`Min ${talentTargetPo} %`}
              className="rounded-md border border-slate-300 px-2.5 py-1.5"
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3.5 py-2.5">Student &amp; Track</th>
                    <th className="px-3.5 py-2.5 text-center">CGPA</th>
                    <th className="px-3.5 py-2.5 text-center">
                      {talentTargetPo} ({PO_SHORT_MAP.get(talentTargetPo) ?? ''})
                    </th>
                    <th className="px-3.5 py-2.5">Top Skills &amp; Proofs</th>
                    <th className="px-3.5 py-2.5 text-right">Talent Sheet</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTalent.slice(0, 120).map((s) => (
                    <tr key={s.student_id} className="hover:bg-slate-50">
                      <td className="px-3.5 py-2.5">
                        <p className="font-bold text-slate-900">
                          {s.full_name}{' '}
                          <span className="font-mono text-indigo-800">({s.registration_number})</span>
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {s.program_code} · Sem {s.current_sem} · {s.headline || s.career_track.replace(/_/g, ' ')}
                        </p>
                      </td>
                      <td className="px-3.5 py-2.5 text-center font-mono font-bold text-slate-900">
                        {s.cgpa > 0 ? s.cgpa.toFixed(2) : '—'}
                      </td>
                      <td className="px-3.5 py-2.5 text-center font-mono font-extrabold text-indigo-900">
                        {s.po_scores?.[talentTargetPo] != null ? `${s.po_scores[talentTargetPo]}%` : '—'}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {s.skills.slice(0, 5).map((sk) => (
                            <span key={sk} className="rounded bg-indigo-50 text-indigo-800 px-1.5 py-0.2 text-[10px] font-semibold">
                              {sk}
                            </span>
                          ))}
                          {s.verified_achievements > 0 && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 text-emerald-800 px-1.5 py-0.2 text-[10px] font-bold">
                              <Award className="h-2.5 w-2.5" /> {s.verified_achievements} Verified
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => void handlePrintTalentSheet(s.student_id)}
                          className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[10px] font-bold text-indigo-900 hover:bg-indigo-100"
                        >
                          <Printer className="h-3 w-3" /> 1-Page PDF
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Create Drive Modal */}
      {driveModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-2xl my-4">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Create Placement / Internship Drive</h2>
              <button type="button" onClick={() => setDriveModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Company Name *</label>
                  <input
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="e.g., Bosch / Infosys / L&T"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Role Title *</label>
                  <input
                    value={roleTitle}
                    onChange={(e) => setRoleTitle(e.target.value)}
                    placeholder="e.g., Embedded Systems Engineer"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Drive Type</label>
                  <select
                    value={driveType}
                    onChange={(e) => setDriveType(e.target.value as DriveTypeCode)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    <option value="FULL_TIME">Full-Time Placement</option>
                    <option value="INTERNSHIP">Internship</option>
                    <option value="INTERNSHIP_PLUS_PPO">Internship + PPO</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">CTC (LPA)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={ctcLpa}
                    onChange={(e) => setCtcLpa(e.target.value)}
                    placeholder="e.g., 7.5"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Stipend (₹/month)</label>
                  <input
                    type="number"
                    min="0"
                    value={stipend}
                    onChange={(e) => setStipend(e.target.value)}
                    placeholder="e.g., 25000"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Location</label>
                  <input
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Min CGPA</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="10"
                    value={minCgpa}
                    onChange={(e) => setMinCgpa(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Max Active Backlogs</label>
                  <input
                    type="number"
                    min="0"
                    value={maxBacklogs}
                    onChange={(e) => setMaxBacklogs(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Min Verified Projects</label>
                  <input
                    type="number"
                    min="0"
                    value={minProjects}
                    onChange={(e) => setMinProjects(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Drive Date</label>
                  <input
                    type="date"
                    value={driveDate}
                    onChange={(e) => setDriveDate(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Registration Deadline</label>
                  <input
                    type="date"
                    value={regDeadline}
                    onChange={(e) => setRegDeadline(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Required Skills</label>
                  <input
                    value={requiredSkillsText}
                    onChange={(e) => setRequiredSkillsText(e.target.value)}
                    placeholder="Python, C++, SQL"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Eligible Branches (leave empty for All Branches)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {programs.map((p) => {
                    const active = selectedBranches.includes(p.code)
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => toggleItem(selectedBranches, p.code, setSelectedBranches)}
                        className={cn(
                          'rounded-full border px-2.5 py-0.5 text-[10px] font-bold',
                          active
                            ? 'bg-[#1A1C4B] text-white border-[#1A1C4B]'
                            : 'bg-white text-slate-700 border-slate-300'
                        )}
                      >
                        {p.code}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Eligible Semesters</label>
                <div className="flex flex-wrap gap-1.5">
                  {[3, 4, 5, 6, 7, 8].map((n) => {
                    const active = selectedSems.includes(n)
                    return (
                      <button
                        key={n}
                        type="button"
                        onClick={() => toggleItem(selectedSems, n, setSelectedSems)}
                        className={cn(
                          'rounded-full border px-2.5 py-0.5 text-[10px] font-bold',
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-slate-700 border-slate-300'
                        )}
                      >
                        Sem {n}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Recruiter Target CO–PO / PSO Competencies (50% of Fit Score)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {PO_OUTCOME_CATALOG.map((po) => {
                    const active = targetOutcomes.includes(po.code)
                    return (
                      <button
                        key={po.code}
                        type="button"
                        onClick={() => toggleItem(targetOutcomes, po.code, setTargetOutcomes)}
                        className={cn(
                          'rounded-full border px-2 py-0.5 text-[10px] font-bold',
                          active
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white text-slate-700 border-slate-300'
                        )}
                      >
                        {po.code} · {po.short}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Role Notes / Selection Rounds</label>
                <textarea
                  rows={2}
                  value={driveDesc}
                  onChange={(e) => setDriveDesc(e.target.value)}
                  placeholder="Coding test + technical panel focused on design & debugging..."
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDriveModalOpen(false)}
                  className="rounded-md border border-slate-300 px-4 py-2 text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={createDriveMutation.isPending || !companyName.trim() || !roleTitle.trim()}
                  onClick={() => createDriveMutation.mutate()}
                  className="rounded-md bg-[#1A1C4B] px-4 py-2 font-bold text-white hover:bg-indigo-900 disabled:opacity-40"
                >
                  {createDriveMutation.isPending ? 'Creating...' : 'Launch Drive & Matcher'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
