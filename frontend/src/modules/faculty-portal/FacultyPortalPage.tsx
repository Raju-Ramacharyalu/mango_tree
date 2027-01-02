import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  BookOpen,
  FileText,
  Home,
  Inbox,
  LayoutGrid,
  MapPin,
  ShieldAlert,
  Lock,
  ClipboardCheck,
  User,
  Monitor,
  Smartphone,
  Search,
  ChevronLeft,
  Bell,
  CheckCircle2,
  XCircle,
  ExternalLink,
  CalendarCheck2,
  Handshake,
  Layers,
  LogOut,
  Award,
  Camera,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { buildDynamicAcademicYears } from '@/services/institutionPolicy'
import { resolveStandaloneMobileApp } from '@/app/rbac'
import type { ExamCycle } from '@/types/exams'
import type { FacultyPortalSnapshot, FacultySectionAllocationItem, FacultySeeDutyItem } from '@/types/facultyPortal'
const FacultyCieMarksPanel = lazy(() =>
  import('./FacultyCieMarksPanel').then((m) => ({ default: m.FacultyCieMarksPanel }))
)
const FacultyCourseBookPanel = lazy(() =>
  import('./FacultyCourseBookPanel').then((m) => ({ default: m.FacultyCourseBookPanel }))
)
const FacultyIaDrafterPanel = lazy(() =>
  import('./FacultyIaDrafterPanel').then((m) => ({ default: m.FacultyIaDrafterPanel }))
)
const FacultyGrowthAgreementsPanel = lazy(() =>
  import('./FacultyGrowthAgreementsPanel').then((m) => ({ default: m.FacultyGrowthAgreementsPanel }))
)
const FacultyQuestionBankPanel = lazy(() =>
  import('./FacultyQuestionBankPanel').then((m) => ({ default: m.FacultyQuestionBankPanel }))
)
const FacultySelfServicePanel = lazy(() =>
  import('./FacultySelfServicePanel').then((m) => ({ default: m.FacultySelfServicePanel }))
)

function FacultyPanelFallback() {
  return (
    <div className="rounded-xl border border-slate-200 bg-white py-12 text-center text-xs text-slate-500">
      Loading faculty workspace module...
    </div>
  )
}
import { cn } from '@/utils/cn'
import { AcademicCalendarBanner, type CalendarBannerAction } from '@/modules/academics/AcademicCalendarBanner'
import { PortalCircularsFeed } from '@/modules/principal-desk/PortalCircularsFeed'
import { signPrivateAssets } from '@/modules/exams/printBranding'
import { FacultyPhotoUploadModal } from './FacultyPhotoUploadModal'
import { resolveCohortScope } from '@/modules/academics/calendarHelpers'

type FacultyView = 'home' | 'course_book' | 'ia_marks' | 'ia_drafter' | 'see_duties' | 'invigilation' | 'evaluation' | 'syllabus' | 'updates' | 'agreements' | 'qbank' | 'self_service'

interface FeedItem {
  id: string
  month: string
  date: string
  title: string
  code: string
  time: string
  location: string
  status: string
  onClick?: () => void
}

export function FacultyPortalPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { context, activeInstitutionId, activeAcademicYear, activeTerm, activeExamCycleId, memberships, platformRoles, setActiveAcademicTerm, signOut } = useAppStore()
  const handleFacultySignOut = async () => {
    await signOut()
    navigate('/faculty', { replace: true })
  }
  const activeMembership = memberships.find((m) => m.institution_id === activeInstitutionId)

  const [view, setView] = useState<FacultyView>('home')
  const [selectedIaId, setSelectedIaId] = useState('')
  const [selectedBookClass, setSelectedBookClass] = useState<FacultySectionAllocationItem | null>(null)
  const [previewInput, setPreviewInput] = useState('')
  const [activePreviewCode, setActivePreviewCode] = useState('')
  const [isDesktopViewport, setIsDesktopViewport] = useState(() => window.innerWidth >= 768)
  const [forceMobilePreview, setForceMobilePreview] = useState(false)
  const [photoModalOpen, setPhotoModalOpen] = useState(false)
  const [photoToast, setPhotoToast] = useState<string | null>(null)

  useEffect(() => {
    const onResize = () => setIsDesktopViewport(window.innerWidth >= 768)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const { data: facultyCycles = [] } = useQuery<ExamCycle[]>({
    queryKey: ['faculty_portal_cycles', activeInstitutionId],
    enabled: context === 'INSTITUTION' && Boolean(activeInstitutionId),
    queryFn: async () => {
      const { data, error: cErr } = await supabase
        .from('exam_cycles')
        .select('*')
        .eq('institution_id', activeInstitutionId!)
        .is('deleted_at', null)
        .order('is_default_active', { ascending: false })
        .order('created_at', { ascending: false })
      if (cErr) throw cErr
      return (data ?? []) as ExamCycle[]
    },
  })

  const effectiveFacultyCycleId = useMemo(() => {
    if (facultyCycles.length === 0) return activeExamCycleId || null
    const ayMatches = facultyCycles.filter(
      (c) => (c.academic_year ?? '').trim() === activeAcademicYear.trim()
    )
    const termRe = new RegExp(`\\b${activeTerm}\\b`, 'i')
    const exactMatch = ayMatches.find((c) =>
      termRe.test(`${c.cycle_type ?? ''} ${c.code ?? ''} ${c.name ?? ''}`)
    )
    if (exactMatch) return exactMatch.id
    if (ayMatches.length > 0) return ayMatches[0].id
    return activeExamCycleId || facultyCycles[0].id
  }, [facultyCycles, activeAcademicYear, activeTerm, activeExamCycleId])

  const { data: snapshot, isLoading, error } = useQuery<FacultyPortalSnapshot>({
    queryKey: ['faculty_portal_snapshot', activeInstitutionId, effectiveFacultyCycleId, activePreviewCode],
    enabled: context === 'INSTITUTION' && Boolean(activeInstitutionId),
    queryFn: async () => {
      const { data, error: rpcErr } = await supabase.rpc('get_faculty_portal_snapshot', {
        p_institution_id: activeInstitutionId!,
        p_exam_cycle_id: effectiveFacultyCycleId,
        p_preview_faculty_code: activePreviewCode.trim() || null,
      })
      if (rpcErr) throw rpcErr
      return data as FacultyPortalSnapshot
    },
  })

  const { data: signedFacultyPhotoUrl = null, refetch: refetchFacultyPhoto } = useQuery<string | null>({
    queryKey: ['faculty_self_photo', activeInstitutionId, snapshot?.faculty?.id],
    enabled: context === 'INSTITUTION' && Boolean(activeInstitutionId && snapshot?.faculty?.id),
    staleTime: 120_000,
    queryFn: async () => {
      const { data: row } = await supabase
        .from('staff_profiles')
        .select('photo_url')
        .eq('id', snapshot!.faculty!.id)
        .maybeSingle()
      const path = (row?.photo_url as string | null)?.trim()
      if (!path) return null
      const map = await signPrivateAssets([path], 600)
      return map.get(path) ?? null
    },
  })

  const { data: seeNominations = [] } = useQuery<FacultySeeDutyItem[]>({
    queryKey: ['faculty_see_nominations', activeInstitutionId, effectiveFacultyCycleId, activePreviewCode],
    enabled: context === 'INSTITUTION' && Boolean(activeInstitutionId),
    queryFn: async () => {
      const { data, error: sErr } = await supabase.rpc('get_faculty_see_nominations', {
        p_institution_id: activeInstitutionId!,
        p_exam_cycle_id: effectiveFacultyCycleId,
        p_preview_faculty_code: activePreviewCode.trim() || null,
      })
      if (sErr) throw sErr
      return (data ?? []) as FacultySeeDutyItem[]
    },
  })

  const respondSeeMutation = useMutation({
    mutationFn: async ({
      nominationId,
      response,
      reason,
    }: {
      nominationId: string
      response: 'ACCEPTED' | 'DECLINED'
      reason?: string | null
    }) => {
      const { error: rErr } = await supabase.rpc('respond_to_boe_nomination', {
        p_institution_id: activeInstitutionId!,
        p_nomination_id: nominationId,
        p_response: response,
        p_reason: reason ?? null,
        p_preview_faculty_code: activePreviewCode.trim() || null,
      })
      if (rErr) throw rErr
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['faculty_see_nominations', activeInstitutionId] })
      queryClient.invalidateQueries({ queryKey: ['faculty_portal_snapshot', activeInstitutionId] })
      queryClient.invalidateQueries({ queryKey: ['boe_nominations', activeInstitutionId] })
    },
  })

  const academicYearOptions = useMemo(() => {
    const extraYears = [
      ...facultyCycles.map((c) => (c.academic_year ?? '').trim()),
      ...(snapshot?.allocations ?? []).map((a) => (a.academic_year ?? '').trim()),
    ].filter(Boolean)
    return buildDynamicAcademicYears(activeAcademicYear, extraYears)
  }, [activeAcademicYear, facultyCycles, snapshot?.allocations])

  if (!activeInstitutionId || context === 'PLATFORM') {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center space-y-2">
        <User className="h-8 w-8 text-indigo-500 mx-auto" />
        <h1 className="text-lg font-semibold text-slate-900">Select an Institution Workspace</h1>
        <p className="text-sm text-slate-500">
          Switch to <strong>Institution</strong> mode to open the Faculty Portal.
        </p>
      </div>
    )
  }

  const instName = activeMembership?.institution.name ?? 'Institution'
  const fac = snapshot?.faculty
  const allAllocations = snapshot?.allocations ?? []
  const allocations = allAllocations.filter(
    (a) =>
      (!a.academic_year || a.academic_year.trim() === activeAcademicYear.trim()) &&
      (!a.term || a.term.trim().toUpperCase() === activeTerm)
  )
  const otherTermSample =
    allocations.length === 0
      ? allAllocations.find((a) => a.academic_year && (a.term === 'ODD' || a.term === 'EVEN')) ?? null
      : null
  const seeDuties: FacultySeeDutyItem[] = seeNominations.length > 0 ? seeNominations : (snapshot?.see_duties ?? [])
  const pendingSeeCount = seeDuties.filter((d) => !d.paper_submitted && (d.faculty_response_status ?? 'PENDING') !== 'DECLINED').length
  const iaAllocations = snapshot?.ia_allocations ?? []
  const invigDuties = snapshot?.invigilation_duties ?? []
  const evalDuties = snapshot?.evaluation_duties ?? []
  const syllabi = snapshot?.syllabi ?? []

  const openSeeSetter = (token: string | null) => {
    if (token) {
      navigate(`/setter-drafter?token=${token}`)
    } else {
      window.alert('Your SEE appointment is approved, awaiting COE link generation (Mail Merge export).')
    }
  }

  const openIaSetter = (targetId?: string) => {
    if (iaAllocations.length > 0) {
      const chosen = targetId || (iaAllocations.find((i) => i.status !== 'SUBMITTED') ?? iaAllocations[0]).id
      setSelectedIaId(chosen)
    } else {
      setSelectedIaId('')
    }
    setView('ia_drafter')
  }

  const feedItems: FeedItem[] = []
  for (const d of seeDuties) {
    const resp = d.faculty_response_status ?? 'PENDING'
    const isDone = Boolean(d.paper_submitted || d.is_received)
    feedItems.push({
      id: `see-${d.id}`,
      month: 'SEE',
      date: isDone ? '🔒' : resp === 'DECLINED' ? '✕' : resp === 'ACCEPTED' ? '✓' : '!!',
      title: 'SEE QP Setting',
      code: `${d.course_code} — ${d.course_title}`,
      time: isDone
        ? 'Sealed in COE Vault'
        : resp === 'DECLINED'
          ? 'Declined'
          : resp === 'ACCEPTED'
            ? (d.access_token ? 'Accepted · Secure Link Ready' : 'Accepted · Awaiting COE Link')
            : 'Accept or Decline Nomination',
      location: d.department_name || 'Zero-Trust Vault',
      status: isDone ? 'Submitted' : resp === 'PENDING' ? 'Accept / Decline' : resp,
      onClick: () => setView('see_duties'),
    })
  }
  for (const ia of iaAllocations) {
    const isDone = ia.status === 'SUBMITTED'
    const isOmr = ia.qp_pattern.startsWith('OMR')
    feedItems.push({
      id: `ia-${ia.id}`,
      month: ia.ia_number === 3 ? 'IMP' : `IA-${ia.ia_number}`,
      date: isDone ? '🔒' : '!!',
      title: `${ia.ia_number === 3 ? 'Improvement IA' : `IA ${ia.ia_number}`} ${isOmr ? '(OMR)' : 'Setter'} (${ia.num_sets}S)`,
      code: `${ia.course_code} — ${ia.course_title}`,
      time: isDone ? 'Encrypted & Submitted (Tap to View)' : 'PIN-Encrypted Vault Draft',
      location: isOmr ? 'OMR + Answer Key Vault' : 'PAC & COE Vault',
      status: isDone ? 'Submitted' : 'Action Required',
      onClick: () => openIaSetter(ia.id),
    })
  }
  for (const inv of invigDuties) {
    const dt = new Date(`${inv.exam_date}T00:00:00`)
    feedItems.push({
      id: `inv-${inv.id}`,
      month: dt.toLocaleString('en-US', { month: 'short' }).toUpperCase(),
      date: String(dt.getDate()).padStart(2, '0'),
      title: `Invigilation (${inv.duty_role})`,
      code: `Session: ${inv.session_code}`,
      time: inv.exam_date,
      location: inv.room_number ? `Room ${inv.room_number}` : 'Report to COE',
      status: 'Scheduled',
      onClick: () => setView('invigilation'),
    })
  }
  for (const ev of evalDuties) {
    feedItems.push({
      id: `ev-${ev.id}`,
      month: 'VAL',
      date: `#${ev.fifo_rank}`,
      title: 'Script Evaluation',
      code: `${ev.course_code} — ${ev.course_title}`,
      time: `${ev.assigned_bundles_count} bundles (${ev.assigned_scripts_count} scripts)`,
      location: 'Valuation Center',
      status: ev.status,
      onClick: () => setView('evaluation'),
    })
  }

  const facultyCohortScopes = Array.from(
    new Set(
      allocations.map((a) =>
        resolveCohortScope({ programCode: a.program_code, semesterNumber: a.semester_number })
      )
    )
  )
  const handleFacultyCalAction = (action: CalendarBannerAction) => {
    if (action === 'CHARTER') setView('agreements')
    else if (action === 'IA_MARKS') setView('ia_marks')
    else if (action === 'COURSE_BOOK') setView('course_book')
  }

  const pendingIaCount = iaAllocations.filter((i) => i.status !== 'SUBMITTED').length
  const totalBadgeCount = pendingSeeCount + pendingIaCount + invigDuties.length + evalDuties.length
  const isStandaloneFaculty = resolveStandaloneMobileApp(platformRoles, activeMembership) === 'FACULTY'
  const useMobileLayout = isStandaloneFaculty || !isDesktopViewport || forceMobilePreview
  const firstInitial =
    fac?.full_name?.trim().replace(/^(dr|prof|mr|mrs|ms|shri|smt)\.?\s+/i, '').charAt(0).toUpperCase() || 'F'

  const renderPreviewBar = () =>
    (snapshot?.can_preview || !snapshot?.found) && (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          setActivePreviewCode(previewInput.trim().toUpperCase())
          setView('home')
        }}
        className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 flex flex-wrap items-center gap-2"
      >
        <div className="relative flex-1 min-w-[210px]">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
          <input
            type="text"
            placeholder="Admin/COE Preview: enter Faculty ID (e.g. EC2601) or email..."
            value={previewInput}
            onChange={(e) => setPreviewInput(e.target.value)}
            className="w-full rounded-md border border-indigo-300 bg-white pl-8 pr-3 py-1.5 text-xs"
          />
        </div>
        <button
          type="submit"
          className="rounded-md bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
        >
          Load Faculty View
        </button>
        {activePreviewCode && (
          <button
            type="button"
            onClick={() => {
              setPreviewInput('')
              setActivePreviewCode('')
              setView('home')
            }}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          >
            Reset
          </button>
        )}
      </form>
    )

  // Sub-views shared across Desktop & Mobile layouts
  const renderSubView = () => {
    if (!fac) return null
    if (view === 'course_book') {
      return (
        <FacultyCourseBookPanel
          institutionId={activeInstitutionId}
          institutionName={instName}
          activeCycleId={snapshot?.cycle?.id ?? null}
          faculty={fac}
          allocations={allocations}
          syllabi={syllabi}
          initialAllocation={selectedBookClass}
          onBack={() => {
            setSelectedBookClass(null)
            setView('home')
          }}
        />
      )
    }
    if (view === 'ia_marks') {
      return (
        <FacultyCieMarksPanel
          institutionId={activeInstitutionId}
          institutionName={instName}
          activeCycleId={snapshot?.cycle?.id ?? null}
          faculty={fac}
          allocations={allocations}
          onBack={() => setView('home')}
        />
      )
    }
  if (view === 'agreements' && snapshot?.found) {
    return (
      <div className="space-y-4">
        <Suspense fallback={<FacultyPanelFallback />}>
          <FacultyGrowthAgreementsPanel
            institutionId={activeInstitutionId}
            allocations={allocations}
            previewFacultyCode={activePreviewCode}
            onBack={() => setView('home')}
          />
        </Suspense>
      </div>
    )
  }
    if (view === 'qbank') {
      return (
        <FacultyQuestionBankPanel
          institutionId={activeInstitutionId}
          academicYear={activeAcademicYear}
          term={activeTerm === 'EVEN' ? 'EVEN' : 'ODD'}
          faculty={fac}
          allocations={allocations}
          syllabi={syllabi}
          isPreviewMode={Boolean(activePreviewCode)}
          onBack={() => setView('home')}
        />
      )
    }
    if (view === 'self_service') {
      return (
        <FacultySelfServicePanel
          institutionId={activeInstitutionId}
          institutionName={instName}
          academicYear={activeAcademicYear}
          faculty={fac}
          isPreviewMode={Boolean(activePreviewCode)}
          onBack={() => setView('home')}
        />
      )
    }
    if (view === 'ia_drafter') {
      if (iaAllocations.length === 0) {
        return (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setView('home')}
              className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:underline"
            >
              <ChevronLeft className="h-4 w-4" /> Back to Portal
            </button>
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-center space-y-2">
              <BookOpen className="h-8 w-8 text-indigo-400 mx-auto" />
              <h3 className="text-sm font-bold text-slate-900">
                No IA Question Papers Assigned in {snapshot?.cycle?.code ?? 'Current Cycle'}
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Switch the Academic Year / Term selector above if your IA paper was assigned under another term, or ask your HOD
                to assign your course in <strong>Department Desk (HOD) → IA QP Allocations</strong>.
              </p>
            </div>
          </div>
        )
      }
      return (
        <FacultyIaDrafterPanel
          institutionId={activeInstitutionId}
          institutionName={instName}
          publicKeyPem={snapshot?.public_key_pem ?? null}
          faculty={fac}
          allocations={iaAllocations}
          initialAllocationId={selectedIaId}
          onBack={() => {
            setView('home')
            queryClient.invalidateQueries({ queryKey: ['faculty_portal_snapshot', activeInstitutionId] })
          }}
          onRefresh={() =>
            queryClient.invalidateQueries({ queryKey: ['faculty_portal_snapshot', activeInstitutionId] })
          }
        />
      )
    }
    if (view === 'see_duties') {
      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => setView('home')}
            className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:underline"
          >
            <ChevronLeft className="h-4 w-4" /> Back to Portal
          </button>
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  SEE Question Paper Setter Nominations ({seeDuties.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Accept or decline your BOE nomination, then open the zero-trust encrypted SEE drafter once COE releases your secure link.
                </p>
              </div>
            </div>
            {seeDuties.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No SEE question paper nominations assigned for {snapshot?.cycle?.code ?? 'this cycle'}.
              </p>
            ) : (
              <div className="space-y-3 text-xs">
                {seeDuties.map((d) => {
                  const resp = d.faculty_response_status ?? 'PENDING'
                  const isDone = Boolean(d.paper_submitted || d.is_received)
                  return (
                    <div
                      key={d.id}
                      className={cn(
                        'rounded-xl border p-4 space-y-2.5',
                        isDone
                          ? 'border-emerald-200 bg-emerald-50/40'
                          : resp === 'DECLINED'
                            ? 'border-red-200 bg-red-50/40'
                            : 'border-slate-200 bg-slate-50/50'
                      )}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-mono text-sm font-bold text-indigo-950">
                            {d.course_code} — {d.course_title}
                          </p>
                          <p className="text-slate-500 mt-0.5">
                            Dept: {d.department_name} · {d.is_selected === false ? 'Nominated by HOD (Awaiting COE Selection)' : 'COE Approved Appointment'}
                          </p>
                        </div>
                        <span
                          className={cn(
                            'rounded-full px-2.5 py-0.5 text-[10px] font-bold',
                            isDone
                              ? 'bg-emerald-100 text-emerald-800'
                              : resp === 'DECLINED'
                                ? 'bg-red-100 text-red-800'
                                : resp === 'ACCEPTED'
                                  ? 'bg-sky-100 text-sky-800'
                                  : 'bg-amber-100 text-amber-900'
                          )}
                        >
                          {isDone ? 'Sealed & Submitted' : resp}
                        </span>
                      </div>

                      {resp === 'DECLINED' && d.faculty_decline_reason && (
                        <p className="text-[11px] text-red-700">Decline Reason: {d.faculty_decline_reason}</p>
                      )}

                      {!isDone && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {resp !== 'ACCEPTED' && (
                            <button
                              type="button"
                              disabled={respondSeeMutation.isPending}
                              onClick={() =>
                                respondSeeMutation.mutate({ nominationId: d.id, response: 'ACCEPTED' })
                              }
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Accept Nomination
                            </button>
                          )}
                          {resp !== 'DECLINED' && (
                            <button
                              type="button"
                              disabled={respondSeeMutation.isPending}
                              onClick={() => {
                                const reason = window.prompt(
                                  `Optional reason for declining ${d.course_code} SEE QP setting:`,
                                  'Scheduling conflict / not handling this subject'
                                )
                                if (reason !== null) {
                                  respondSeeMutation.mutate({
                                    nominationId: d.id,
                                    response: 'DECLINED',
                                    reason,
                                  })
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-red-300 bg-white px-3 py-1.5 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Decline
                            </button>
                          )}
                          {resp === 'ACCEPTED' && (
                            d.access_token ? (
                              <button
                                type="button"
                                onClick={() => openSeeSetter(d.access_token)}
                                className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                Open Encrypted SEE Drafter
                              </button>
                            ) : (
                              <span className="text-[11px] font-medium text-slate-600">
                                ✓ Accepted — waiting for COE Office to issue secure drafter link.
                              </span>
                            )
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )
    }
    if (view === 'invigilation') {
      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => setView('home')}
            className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:underline"
          >
            <ChevronLeft className="h-4 w-4" /> Back to Portal
          </button>
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900">Invigilation Duties ({invigDuties.length})</h2>
            {invigDuties.length === 0 ? (
              <p className="text-xs text-slate-500">No active invigilation duties scheduled for this cycle.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {invigDuties.map((d) => (
                  <div key={d.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-slate-900">
                        {d.exam_date} · Session {d.session_code}
                      </p>
                      <p className="text-slate-600">
                        Role: <strong>{d.duty_role}</strong> · {d.room_number ? `Room ${d.room_number}` : 'Floor / Squad Duty'}
                      </p>
                    </div>
                    <span className="rounded-full bg-amber-100 text-amber-800 px-2.5 py-0.5 font-semibold">
                      {d.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )
    }
    if (view === 'evaluation') {
      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => setView('home')}
            className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:underline"
          >
            <ChevronLeft className="h-4 w-4" /> Back to Portal
          </button>
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900">Script Evaluation Duties ({evalDuties.length})</h2>
            {evalDuties.length === 0 ? (
              <p className="text-xs text-slate-500">No FIFO script evaluation duties assigned for this cycle.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {evalDuties.map((d) => (
                  <div key={d.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-mono font-bold text-indigo-900">
                        {d.course_code} — {d.course_title}
                      </p>
                      <p className="text-slate-600">
                        FIFO Rank #{d.fifo_rank} · {d.assigned_bundles_count} bundle(s) / {d.assigned_scripts_count} scripts
                      </p>
                    </div>
                    <span className="rounded-full bg-indigo-100 text-indigo-800 px-2.5 py-0.5 font-semibold">
                      {d.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )
    }
    if (view === 'syllabus') {
      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => setView('home')}
            className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:underline"
          >
            <ChevronLeft className="h-4 w-4" /> Back to Portal
          </button>
          {syllabi.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
              No BOS syllabi published yet for your allocated courses.
            </div>
          ) : (
            syllabi.map((syl) => (
              <div key={`${syl.course_id}-${syl.academic_year}-${syl.term}`} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <div>
                    <p className="font-mono text-sm font-bold text-indigo-900">
                      {syl.course_code} — {syl.course_title}
                    </p>
                    <p className="text-slate-500">
                      {syl.academic_year} ({syl.term}) · {syl.syllabus_type}
                    </p>
                  </div>
                  <span className="rounded-full bg-emerald-50 text-emerald-700 px-2.5 py-0.5 font-semibold">
                    {syl.approval_status}
                  </span>
                </div>
                {Array.isArray(syl.modules_json) && syl.modules_json.some((m) => m.title || m.content) && (
                  <div className="space-y-1.5">
                    {syl.modules_json.map((m) => (
                      <div key={m.module_number} className="rounded bg-slate-50 p-2.5">
                        <p className="font-bold text-slate-900">
                          Module {m.module_number}: {m.title}
                        </p>
                        <p className="text-slate-600 mt-0.5 whitespace-pre-line">{m.content}</p>
                      </div>
                    ))}
                  </div>
                )}
                {syl.outcomes.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 space-y-1">
                    <p className="font-bold text-slate-800">Course Outcomes:</p>
                    {syl.outcomes.map((o) => (
                      <p key={o.co_code} className="text-slate-600">
                        <strong>{o.co_code}:</strong> {o.description}{' '}
                        {o.target_bloom_level && <span className="text-indigo-700">({o.target_bloom_level})</span>}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )
    }
    return null
  }

  return (
    <div
      className={
        isStandaloneFaculty
          ? 'min-h-dvh w-full mt-mesh-bg flex flex-col'
          : 'space-y-4'
      }
    >
      {!isStandaloneFaculty && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Faculty Portal</h1>
            <p className="text-xs text-slate-500">
              Unified workspace for CIE marks, PIN-encrypted IA QPs, SEE appointments, invigilation, evaluation, and BOS syllabi.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white p-1">
              <select
                aria-label="Academic Year"
                value={activeAcademicYear}
                onChange={(e) => setActiveAcademicTerm(e.target.value, activeTerm)}
                className="rounded bg-transparent px-1.5 py-0.5 text-xs font-semibold text-slate-700 focus:outline-none"
              >
                {academicYearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    AY {yr}
                  </option>
                ))}
              </select>
              <div className="inline-flex rounded bg-slate-100 p-0.5 text-[10px] font-bold">
                {(['ODD', 'EVEN'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setActiveAcademicTerm(activeAcademicYear, t)}
                    className={cn(
                      'px-2 py-0.5 rounded transition',
                      activeTerm === t ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            {isDesktopViewport && fac && (
              <button
                type="button"
                onClick={() => setForceMobilePreview((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {forceMobilePreview ? (
                  <>
                    <Monitor className="h-3.5 w-3.5" /> Switch to Desktop View
                  </>
                ) : (
                  <>
                    <Smartphone className="h-3.5 w-3.5" /> Switch to Mobile View
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {!isStandaloneFaculty && renderPreviewBar()}

      {error && (
        <div className={cn('rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700', isStandaloneFaculty && 'm-4')}>
          {error instanceof Error ? error.message : 'Unable to load faculty portal'}
        </div>
      )}

      {isLoading ? (
        <div className="mx-auto w-full max-w-4xl p-5 space-y-4">
          <div className="h-28 rounded-3xl mt-shimmer" />
          <div className="grid grid-cols-3 gap-3">
            <div className="h-24 rounded-2xl mt-shimmer" />
            <div className="h-24 rounded-2xl mt-shimmer" />
            <div className="h-24 rounded-2xl mt-shimmer" />
          </div>
          <div className="h-40 rounded-3xl mt-shimmer" />
        </div>
      ) : !snapshot?.found || !fac ? (
        <div className={cn('rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-3', isStandaloneFaculty && 'm-4 my-auto')}>
          <User className="h-8 w-8 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-800">No Faculty Profile Linked</p>
          <p className="text-xs text-slate-500">{snapshot?.reason}</p>
          {isStandaloneFaculty && (
            <button
              type="button"
              onClick={handleFacultySignOut}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </button>
          )}
        </div>
      ) : view !== 'home' && view !== 'updates' ? (
        isStandaloneFaculty ? (
          <div className="flex-1 flex flex-col">
            <div className="sticky top-0 z-20 mt-indigo-hero text-white px-4 pb-2.5 pt-[max(0.65rem,env(safe-area-inset-top))] flex items-center justify-between gap-2 shadow-md">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-8 w-8 rounded-lg bg-[#FFFBF2] p-1 shrink-0 ring-1 ring-amber-300/60 flex items-center justify-center">
                  <img src="/mangotree-logo.png" alt="Mango Tree" className="h-full w-full object-contain" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300 truncate">{instName}</p>
                  <p className="text-xs font-bold truncate">{fac.full_name}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-1.5 py-0.5">
                  <select
                    aria-label="Academic Year"
                    value={activeAcademicYear}
                    onChange={(e) => setActiveAcademicTerm(e.target.value, activeTerm)}
                    className="bg-transparent text-[11px] font-semibold text-white focus:outline-none"
                  >
                    {academicYearOptions.map((yr) => (
                      <option key={yr} value={yr} className="text-slate-900">
                        {yr}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setActiveAcademicTerm(activeAcademicYear, activeTerm === 'ODD' ? 'EVEN' : 'ODD')}
                    className="rounded bg-amber-500/20 border border-amber-400/40 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-200"
                    title="Tap to toggle ODD / EVEN Term"
                  >
                    {activeTerm}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleFacultySignOut}
                  className="h-8 w-8 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 hover:text-white"
                  title="Sign Out"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div key={view} className="flex-1 w-full max-w-5xl mx-auto p-3 sm:p-5 pb-10 mt-page-enter">
              <Suspense fallback={<FacultyPanelFallback />}>{renderSubView()}</Suspense>
            </div>
          </div>
        ) : (
          <div key={view} className="mt-page-enter">
            <Suspense fallback={<FacultyPanelFallback />}>{renderSubView()}</Suspense>
          </div>
        )
      ) : useMobileLayout ? (
        /* MOBILE APP VIEW (standalone faculty login, < 768px, or toggled preview) */
        <div
          className={cn(
            'mx-auto w-full mt-mesh-bg relative flex flex-col',
            isStandaloneFaculty
              ? 'min-h-dvh max-w-lg pb-24'
              : 'max-w-[420px] rounded-[36px] border-[6px] border-[#1A1C4B] pb-20 shadow-2xl overflow-hidden'
          )}
        >
          <div
            className={cn(
              'mt-indigo-hero text-white px-4 pb-6 rounded-b-[32px] shadow-md space-y-3',
              isStandaloneFaculty ? 'pt-[max(1rem,env(safe-area-inset-top))]' : 'pt-5'
            )}
          >
            <div className="flex items-start justify-between gap-2 px-0.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-10 w-10 rounded-xl bg-[#FFFBF2] p-1 shrink-0 ring-1 ring-amber-300/60 shadow-sm flex items-center justify-center">
                  <img src="/mangotree-logo.png" alt="Mango Tree" className="h-full w-full object-contain" />
                </div>
                <div className="min-w-0">
                  {isStandaloneFaculty && (
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300 truncate">{instName}</p>
                  )}
                  <p className="text-[11px] text-indigo-100/80">
                    {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
                  </p>
                  <p className="font-display text-base font-extrabold leading-tight truncate">
                    Welcome, {fac.full_name}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setView('updates')}
                  className="relative h-9 w-9 rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 flex items-center justify-center transition active:scale-95"
                  title="Pending Updates"
                >
                  <Bell className="h-4 w-4 text-amber-200" />
                  {totalBadgeCount > 0 && (
                    <span className="absolute top-1.5 right-2 h-2 w-2 rounded-full bg-amber-400 ring-2 ring-[#1A1C4B]" />
                  )}
                </button>
                {isStandaloneFaculty && (
                  <button
                    type="button"
                    onClick={handleFacultySignOut}
                    className="h-9 w-9 rounded-xl bg-white/12 hover:bg-red-500/30 border border-white/20 flex items-center justify-center text-indigo-100 hover:text-white transition active:scale-95"
                    title="Sign Out"
                  >
                    <LogOut className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 rounded-2xl border border-white/15 bg-white/10 backdrop-blur-sm p-1.5">
              <select
                aria-label="Academic Year"
                value={activeAcademicYear}
                onChange={(e) => setActiveAcademicTerm(e.target.value, activeTerm)}
                className="flex-1 rounded-xl bg-[#11133A]/70 border border-white/15 px-2.5 py-1.5 text-xs font-bold text-white focus:outline-none"
              >
                {academicYearOptions.map((yr) => (
                  <option key={yr} value={yr} className="text-slate-900">
                    AY {yr}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#11133A]/80 p-0.5 text-[11px] font-extrabold">
                {(['ODD', 'EVEN'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setActiveAcademicTerm(activeAcademicYear, t)}
                    className={cn(
                      'px-3 py-1 rounded-lg transition',
                      activeTerm === t
                        ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-white shadow-xs'
                        : 'text-indigo-200 hover:text-white'
                    )}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div key={view} className="px-4 -mt-3 space-y-4 mt-page-enter">
            {view === 'updates' ? (
              <div className="rounded-3xl bg-white border border-amber-200/80 shadow-md shadow-[#1A1C4B]/5 p-4 space-y-3">
                <h3 className="text-sm font-extrabold text-[#1A1C4B]">All Pending Updates ({feedItems.length})</h3>
                {feedItems.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-4">No pending updates.</p>
                ) : (
                  feedItems.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={it.onClick}
                      className="w-full text-left rounded-2xl bg-[#FFFBF2] border border-amber-200/70 p-3 flex items-center gap-3 mt-card-lift"
                    >
                      <div className="rounded-xl bg-gradient-to-br from-amber-100 to-orange-100 px-2.5 py-1.5 text-center min-w-[48px]">
                        <p className="text-[10px] font-bold text-orange-700">{it.month}</p>
                        <p className="text-base font-extrabold text-[#1A1C4B]">{it.date}</p>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-[#1A1C4B] truncate">{it.title}</p>
                        <p className="text-[11px] text-slate-600 truncate">{it.code}</p>
                        <p className="text-[10px] text-slate-400">{it.location}</p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            ) : (
              <>
                <div className="rounded-3xl bg-white border border-amber-200/80 shadow-md shadow-[#1A1C4B]/5 p-4 space-y-3">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setPhotoModalOpen(true)}
                      title="Upload or change your profile photo"
                      className="relative h-14 w-12 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center font-extrabold text-xl shrink-0 shadow-sm overflow-hidden group ring-2 ring-amber-200"
                    >
                      {signedFacultyPhotoUrl ? (
                        <img
                          src={signedFacultyPhotoUrl}
                          alt={fac.full_name}
                          className="h-full w-full object-cover object-top"
                        />
                      ) : (
                        firstInitial
                      )}
                      <span className="absolute bottom-0 inset-x-0 bg-[#1A1C4B]/80 text-[9px] font-bold text-amber-200 py-0.5 flex items-center justify-center gap-0.5">
                        <Camera className="h-2.5 w-2.5" />
                      </span>
                    </button>
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-[#1A1C4B] truncate">{fac.full_name}</p>
                      <p className="text-xs text-slate-600 truncate">
                        {fac.designation} · {fac.branch_label || fac.unit_code || fac.department_label || 'Staff'}
                      </p>
                      <span className="inline-block mt-0.5 rounded-md bg-amber-50 border border-amber-200/80 px-1.5 py-0.5 text-[10px] font-mono font-bold text-amber-900">
                        ID: {fac.employee_code}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 rounded-2xl bg-gradient-to-r from-[#FFF7ED] via-[#FFFBF2] to-[#ECFDF5]/60 border border-amber-200/70 p-3 text-xs">
                    <div className="border-r border-amber-200/80 pr-2">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-orange-700">Active Term</p>
                      <p className="font-extrabold text-[#1A1C4B] truncate">
                        AY {activeAcademicYear} · {activeTerm}
                      </p>
                    </div>
                    <div className="pl-3">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">Teaching Load</p>
                      <p className="font-extrabold text-emerald-800">
                        {String(allocations.length).padStart(2, '0')} subjects
                      </p>
                    </div>
                  </div>
                  {otherTermSample && (
                    <button
                      type="button"
                      onClick={() =>
                        setActiveAcademicTerm(
                          otherTermSample.academic_year,
                          otherTermSample.term === 'EVEN' ? 'EVEN' : 'ODD'
                        )
                      }
                      className="w-full rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 text-[11px] font-bold text-amber-950 flex items-center justify-between hover:bg-amber-100 transition"
                    >
                      <span>Classes found in AY {otherTermSample.academic_year} · {otherTermSample.term}</span>
                      <span className="underline">Switch →</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  {[
                    { label: 'IA Evaluation', icon: FileText, bg: 'bg-amber-100/90', fg: 'text-orange-700', badge: false, onClick: () => setView('ia_marks') },
                    { label: 'IA QP Setter', icon: BookOpen, bg: 'bg-indigo-100/85', fg: 'text-[#1A1C4B]', badge: pendingIaCount > 0, onClick: () => openIaSetter() },
                    { label: 'SEE Setting', icon: Lock, bg: 'bg-violet-100/85', fg: 'text-violet-800', badge: pendingSeeCount > 0, onClick: () => setView('see_duties') },
                    { label: 'Invigilation', icon: ShieldAlert, bg: 'bg-orange-100/90', fg: 'text-orange-700', badge: invigDuties.length > 0, onClick: () => setView('invigilation') },
                    { label: 'Evaluation', icon: ClipboardCheck, bg: 'bg-sky-100/85', fg: 'text-sky-800', badge: evalDuties.length > 0, onClick: () => setView('evaluation') },
                    { label: 'Course Book', icon: CalendarCheck2, bg: 'bg-emerald-100/90', fg: 'text-emerald-800', badge: allocations.length > 0, onClick: () => { setSelectedBookClass(null); setView('course_book') } },
                  ].map(({ label, icon: Icon, bg, fg, badge, onClick }) => (
                    <button
                      key={label}
                      type="button"
                      onClick={onClick}
                      className="relative rounded-2xl bg-white border border-amber-200/70 shadow-xs p-3 flex flex-col items-center gap-1.5 hover:border-amber-400 mt-card-lift"
                    >
                      {badge && <span className="absolute top-2 right-2 h-2.5 w-2.5 rounded-full bg-orange-500 ring-2 ring-white" />}
                      <div className={cn('h-11 w-11 rounded-xl flex items-center justify-center', bg, fg)}>
                        <Icon className="h-5 w-5" />
                      </div>
                      <span className="text-[11px] font-bold text-[#1A1C4B] text-center leading-tight">{label}</span>
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setView('qbank')}
                  className="w-full rounded-2xl mt-indigo-hero text-white px-3.5 py-3 text-left flex items-center justify-between gap-2 shadow-sm mt-card-lift"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center shrink-0">
                      <Layers className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-white truncate">Question Bank Contributions</p>
                      <p className="text-[10px] text-amber-200/90 truncate">Submit Scheme-Year LaTeX &amp; OMR items to BOE</p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-amber-300 shrink-0">Open →</span>
                </button>

                <button
                  type="button"
                  onClick={() => setView('self_service')}
                  className="w-full rounded-2xl bg-white border border-amber-200/80 px-3.5 py-3 text-left flex items-center justify-between gap-2 shadow-xs hover:border-amber-400 mt-card-lift"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-purple-100 text-purple-800 flex items-center justify-center shrink-0">
                      <Award className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-[#1A1C4B] truncate">Payouts, 360° Appraisal, R&amp;D &amp; Leaves</p>
                      <p className="text-[10px] text-slate-600 truncate">Track remuneration UTRs, print appraisal PDF, log R&amp;D &amp; leaves</p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-indigo-700 shrink-0">Open →</span>
                </button>

                {allocations.length > 0 && (
                  <div className="rounded-3xl bg-white border border-amber-200/75 shadow-xs p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-extrabold text-[#1A1C4B]">My Course Books</p>
                      <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        {allocations.length} Classes
                      </span>
                    </div>
                    {allocations.slice(0, 4).map((cls) => (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => {
                          setSelectedBookClass(cls)
                          setView('course_book')
                        }}
                        className="w-full text-left rounded-2xl bg-[#FFFBF2] border border-amber-200/70 p-2.5 flex items-center justify-between gap-2 mt-card-lift"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-mono font-extrabold text-[#1A1C4B]">
                            {cls.course_code} · {cls.program_code} S{cls.semester_number} {cls.section_name}
                          </p>
                          <p className="text-[10px] text-slate-600 truncate">{cls.course_title}</p>
                        </div>
                        <span className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white shrink-0">
                          Attendance →
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                <PortalCircularsFeed
                  institutionId={activeInstitutionId}
                  institutionName={instName}
                  audiences={['ALL', 'FACULTY', 'NON_TEACHING', 'HODS']}
                  compact
                />

                <AcademicCalendarBanner
                  institutionId={activeInstitutionId}
                  variant="faculty"
                  cohortScopes={facultyCohortScopes}
                  programCodes={Array.from(new Set(allocations.map((a) => a.program_code)))}
                  compact
                  onNavigateAction={handleFacultyCalAction}
                />

                <div className="rounded-3xl bg-white border border-amber-200/75 shadow-xs p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-extrabold text-[#1A1C4B]">Actions Required</p>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-orange-800">
                      {feedItems.length} Tasks
                    </span>
                  </div>
                  {feedItems.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-3">No pending actions required.</p>
                  ) : (
                    feedItems.slice(0, 5).map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        onClick={it.onClick}
                        className="w-full text-left rounded-2xl bg-[#FFFBF2] border border-amber-200/65 p-2.5 flex items-center gap-3 mt-card-lift"
                      >
                        <div className="rounded-xl bg-gradient-to-br from-amber-100 to-orange-100 px-2 py-1 text-center min-w-[44px]">
                          <p className="text-[9px] font-bold text-orange-700">{it.month}</p>
                          <p className="text-sm font-extrabold text-[#1A1C4B]">{it.date}</p>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-[#1A1C4B] truncate">{it.title}</p>
                          <p className="text-[11px] text-slate-600 truncate">{it.code}</p>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </>
            )}
          </div>

          <div
            className={cn(
              'rounded-full bg-[#1A1C4B]/95 backdrop-blur-md border border-amber-300/25 px-2.5 py-2 flex justify-around text-xs shadow-xl',
              isStandaloneFaculty
                ? 'fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-[480px] z-30'
                : 'absolute bottom-3 left-4 right-4'
            )}
          >
            <button
              type="button"
              onClick={() => setView('home')}
              className={cn(
                'flex flex-col items-center gap-0.5 px-3.5 py-1 rounded-full transition-all duration-200 active:scale-95',
                view === 'home'
                  ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-white font-bold shadow-sm'
                  : 'text-indigo-200 hover:text-white'
              )}
            >
              <Home className="h-4 w-4" />
              <span className="text-[10px]">Home</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedBookClass(null)
                setView('course_book')
              }}
              className="flex flex-col items-center gap-0.5 px-3.5 py-1 rounded-full text-indigo-200 hover:text-white transition active:scale-95"
            >
              <CalendarCheck2 className="h-4 w-4" />
              <span className="text-[10px]">Classes</span>
            </button>
            <button
              type="button"
              onClick={() => setView('updates')}
              className={cn(
                'flex flex-col items-center gap-0.5 px-3.5 py-1 rounded-full transition-all duration-200 active:scale-95',
                view === 'updates'
                  ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-white font-bold shadow-sm'
                  : 'text-indigo-200 hover:text-white'
              )}
            >
              <Inbox className="h-4 w-4" />
              <span className="text-[10px]">Updates</span>
            </button>
            <button
              type="button"
              onClick={() => setView('syllabus')}
              className="flex flex-col items-center gap-0.5 px-3.5 py-1 rounded-full text-indigo-200 hover:text-white transition active:scale-95"
            >
              <LayoutGrid className="h-4 w-4" />
              <span className="text-[10px]">Syllabus</span>
            </button>
          </div>
        </div>
      ) : (
        /* DESKTOP WORKSPACE VIEW (>= 768px) */
        <div className="space-y-5">
          <AcademicCalendarBanner
            institutionId={activeInstitutionId}
            variant="faculty"
            cohortScopes={facultyCohortScopes}
            programCodes={Array.from(new Set(allocations.map((a) => a.program_code)))}
            onNavigateAction={handleFacultyCalAction}
          />
          <PortalCircularsFeed
            institutionId={activeInstitutionId}
            institutionName={instName}
            audiences={['ALL', 'FACULTY', 'NON_TEACHING', 'HODS']}
          />
          {/* Top Greeting Banner */}
          <div className="rounded-3xl mt-indigo-hero text-white p-5 flex flex-wrap items-center justify-between gap-4 shadow-md border border-amber-300/20 mt-page-enter">
            <div className="flex items-center gap-3.5">
              <button
                type="button"
                onClick={() => setPhotoModalOpen(true)}
                title="Click to upload or update your Staff ID & 360° profile photo"
                className="relative h-16 w-14 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center font-extrabold text-xl shrink-0 shadow-sm overflow-hidden ring-2 ring-amber-300/70 hover:ring-amber-300 transition"
              >
                {signedFacultyPhotoUrl ? (
                  <img
                    src={signedFacultyPhotoUrl}
                    alt={fac.full_name}
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  firstInitial
                )}
                <span className="absolute bottom-0 inset-x-0 bg-[#1A1C4B]/85 text-[9px] font-bold text-amber-200 py-0.5 flex items-center justify-center gap-0.5">
                  <Camera className="h-2.5 w-2.5" /> Photo
                </span>
              </button>
              <div>
                <p className="text-xs font-semibold text-amber-200/90">
                  {new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                </p>
                <h2 className="text-xl font-extrabold text-white">Welcome, {fac.full_name}</h2>
                <p className="text-xs text-indigo-100/85">
                  {fac.designation} · ID: <span className="font-mono font-semibold text-amber-200">{fac.employee_code}</span> ·{' '}
                  {fac.branch_label || fac.unit_name || fac.department_label || 'Faculty'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <div className="rounded-xl bg-orange-50 border border-orange-200 px-4 py-2 text-right">
                <p className="text-[10px] font-bold uppercase text-orange-700">Active Term</p>
                <p className="text-sm font-extrabold text-orange-950">
                  AY {activeAcademicYear} · {activeTerm}
                </p>
              </div>
              <div className="rounded-xl bg-sky-50 border border-sky-200 px-4 py-2 text-right">
                <p className="text-[10px] font-bold uppercase text-sky-700">Allocated Subjects</p>
                <p className="text-sm font-extrabold text-sky-900">
                  {String(allocations.length).padStart(2, '0')} Sections
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Column: Utilities + Assigned IA Papers */}
            <div className="lg:col-span-7 space-y-5">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <h3 className="text-sm font-extrabold text-slate-900">Teaching &amp; Examination Utilities</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {[
                    { label: 'IA Evaluation (CIE)', icon: FileText, bg: 'bg-indigo-100', badge: false, onClick: () => setView('ia_marks') },
                    { label: 'IA QP Setter', icon: BookOpen, bg: 'bg-indigo-100', badge: pendingIaCount > 0, onClick: () => openIaSetter() },
                    { label: 'SEE QP Setting', icon: Lock, bg: 'bg-indigo-100', badge: pendingSeeCount > 0, onClick: () => setView('see_duties') },
                    { label: 'Invigilation', icon: ShieldAlert, bg: 'bg-orange-100', badge: invigDuties.length > 0, onClick: () => setView('invigilation') },
                    { label: 'Evaluation', icon: ClipboardCheck, bg: 'bg-orange-100', badge: evalDuties.length > 0, onClick: () => setView('evaluation') },
                    { label: 'Course Book (Att/Plan)', icon: CalendarCheck2, bg: 'bg-emerald-100', badge: allocations.length > 0, onClick: () => { setSelectedBookClass(null); setView('course_book') } },
                  ].map(({ label, icon: Icon, bg, badge, onClick }) => (
                    <button
                      key={label}
                      type="button"
                      onClick={onClick}
                      className="relative rounded-2xl border border-amber-200/75 bg-[#FFFBF2] p-4 flex flex-col items-center gap-2 hover:border-amber-400 hover:bg-white mt-card-lift"
                    >
                      {badge && <span className="absolute top-2.5 right-2.5 h-3 w-3 rounded-full bg-red-500 ring-2 ring-white" />}
                      <div className={cn('h-12 w-12 rounded-2xl flex items-center justify-center text-amber-800', bg)}>
                        <Icon className="h-6 w-6" />
                      </div>
                      <span className="text-xs font-bold text-slate-800 text-center">{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-slate-900">
                    My Course Books — Attendance, Lesson Plan &amp; CIE ({allocations.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setView('syllabus')}
                    className="text-xs font-bold text-indigo-600 hover:underline"
                  >
                    All BOS Syllabi →
                  </button>
                </div>
                {allocations.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No classroom sections assigned yet. Ask your HOD to map your subjects under <strong>Department Desk (HOD) → Section &amp; Faculty Allocations</strong>.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {allocations.map((cls) => (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => {
                          setSelectedBookClass(cls)
                          setView('course_book')
                        }}
                        className="text-left rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 hover:border-indigo-400 hover:bg-white transition space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-extrabold text-indigo-900">{cls.course_code}</span>
                          <span className="rounded bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                            {cls.program_code} · S{cls.semester_number} · Sec {cls.section_name}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-slate-700 line-clamp-1">{cls.course_title}</p>
                        <p className="text-[11px] font-bold text-emerald-700">Open Attendance &amp; Lesson Planner →</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Assigned IA Question Papers ({iaAllocations.length})
                </h3>
                {iaAllocations.length === 0 ? (
                  <p className="text-xs text-slate-500">No IA Question Paper assignments currently allocated.</p>
                ) : (
                  <div className="space-y-2.5">
                    {iaAllocations.map((ia) => {
                      const isDone = ia.status === 'SUBMITTED'
                      const isOmr = ia.qp_pattern.startsWith('OMR')
                      return (
                        <button
                          key={ia.id}
                          type="button"
                          onClick={() => openIaSetter(ia.id)}
                          className={cn(
                            'w-full text-left rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-2 transition',
                            isDone
                              ? 'border-emerald-200 bg-emerald-50/50 hover:bg-emerald-50'
                              : 'border-slate-200 bg-slate-50 hover:border-indigo-300'
                          )}
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <strong className="font-mono text-sm text-slate-900">{ia.course_code}</strong>
                              <span className="rounded bg-blue-100 text-blue-900 px-2 py-0.5 text-[10px] font-bold">
                                {ia.ia_number === 3 ? 'Improvement IA' : `IA-${ia.ia_number}`} · {ia.num_sets} Set(s)
                              </span>
                              <span
                                className={cn(
                                  'rounded px-2 py-0.5 text-[10px] font-bold',
                                  isOmr ? 'bg-purple-100 text-purple-900' : 'bg-indigo-100 text-indigo-900'
                                )}
                              >
                                {isOmr ? ia.qp_pattern : 'Descriptive (50M)'}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 mt-1">{ia.course_title}</p>
                          </div>
                          <span className={cn('text-xs font-bold', isDone ? 'text-emerald-700' : 'text-amber-700')}>
                            {isDone ? '🔒 Submitted' : 'Open Drafter →'}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Actions Required Feed */}
            <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
              <button
                type="button"
                onClick={() => setView('agreements')}
                className="w-full rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-indigo-100 transition mb-2"
              >
                <div className="flex items-center gap-2">
                  <Handshake className="h-4 w-4 text-indigo-600 shrink-0" />
                  <div>
                    <p className="text-xs font-extrabold text-indigo-950">Learning Charters &amp; Alignment Mirror</p>
                    <p className="text-[10px] text-indigo-700">Publish Week-1 deliverables &amp; inspect private Week-6 EDAS</p>
                  </div>
                </div>
                <span className="text-xs font-bold text-indigo-700 shrink-0">Open →</span>
              </button>
              <button
                type="button"
                onClick={() => setView('self_service')}
                className="w-full rounded-xl border border-purple-200 bg-purple-50/70 px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-purple-100 transition mb-2"
              >
                <div className="flex items-center gap-2">
                  <Award className="h-4 w-4 text-purple-700 shrink-0" />
                  <div>
                    <p className="text-xs font-extrabold text-purple-950">My Payouts, 360° Appraisal, R&amp;D &amp; Leaves</p>
                    <p className="text-[10px] text-purple-800">Track COE remuneration bills, print appraisal PDF, submit R&amp;D &amp; leaves</p>
                  </div>
                </div>
                <span className="text-xs font-bold text-purple-800 shrink-0">Open →</span>
              </button>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-900">Actions Required</h3>
                <span className="text-xs font-bold text-amber-700">{feedItems.length} Items</span>
              </div>
              <div className="rounded-2xl bg-[#FFFBF2] border border-amber-200/75 p-3.5 space-y-2.5">
                {feedItems.length === 0 ? (
                  <p className="text-xs text-slate-600 text-center py-6">No pending actions required.</p>
                ) : (
                  feedItems.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={it.onClick}
                      className="w-full text-left rounded-xl bg-white p-3 flex items-center gap-3 hover:shadow-xs transition"
                    >
                      <div className="rounded-xl bg-orange-50 px-2.5 py-2 text-center min-w-[52px]">
                        <p className="text-[10px] font-bold text-amber-800">{it.month}</p>
                        <p className="text-base font-extrabold text-amber-800">{it.date}</p>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-900 truncate">{it.title}</p>
                        <p className="text-[11px] text-slate-600 truncate">
                          {it.code} · {it.time}
                        </p>
                        <div className="flex items-center justify-between mt-1">
                          <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                            <MapPin className="h-3 w-3" /> {it.location}
                          </span>
                          <span className="text-[10px] font-bold text-amber-800">{it.status}</span>
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {photoToast && (
        <div className="fixed bottom-20 right-4 z-40 rounded-xl bg-emerald-700 text-white px-4 py-2.5 text-xs font-bold shadow-lg flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-200" />
          <span>{photoToast}</span>
        </div>
      )}
      {photoModalOpen && fac && (
        <FacultyPhotoUploadModal
          institutionId={activeInstitutionId}
          faculty={fac}
          currentPhotoUrl={signedFacultyPhotoUrl}
          isPreviewMode={Boolean(activePreviewCode)}
          onClose={() => setPhotoModalOpen(false)}
          onUploaded={() => {
            void refetchFacultyPhoto()
            setPhotoToast('Profile photo updated for Staff ID & 360°!')
            window.setTimeout(() => setPhotoToast(null), 3500)
          }}
        />
      )}
    </div>
  )
}
