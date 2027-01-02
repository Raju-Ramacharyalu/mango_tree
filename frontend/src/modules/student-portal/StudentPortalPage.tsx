import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  Smartphone,
  Monitor,
  Calendar,
  Ticket,
  Award,
  Search,
  AlertTriangle,
  BookOpen,
  Home,
  User,
  Bell,
  Download,
  ClipboardCheck,
  CalendarCheck2,
  Target,
  LogOut,
  Briefcase,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { resolveStandaloneMobileApp } from '@/app/rbac'
import type { StudentPortalSnapshot } from '@/types/operations'
import { signStudentPhotosWithFallback } from '@/modules/exams/printBranding'
import { StudentLiveAttendancePanel, type StudentLiveAttendanceResponse } from './StudentLiveAttendancePanel'
import { StudentChallansPanel, type StudentChallansResponse } from './StudentChallansPanel'
import { cn } from '@/utils/cn'
import { AcademicCalendarBanner, type CalendarBannerAction } from '@/modules/academics/AcademicCalendarBanner'
import { PortalCircularsFeed } from '@/modules/principal-desk/PortalCircularsFeed'
import { resolveCohortScope } from '@/modules/academics/calendarHelpers'
import {
  groupConsolidatedResultsBySemester,
  type PortalSection,
  type StudentCourseRegContext,
  type StudentExamApplicationContext,
} from './portal/types'
import {
  printStudentConsolidatedTranscript,
  printStudentCycleStatement,
  printStudentHallTicket,
} from './portal/studentPortalPrint'
import { StudentResultsPanel } from './portal/StudentResultsPanel'
import { StudentProgressionCard } from './StudentProgressionCard'

const StudentGrowthGoalsPanel = lazy(() =>
  import('./StudentGrowthGoalsPanel').then((m) => ({ default: m.StudentGrowthGoalsPanel }))
)
const StudentCareerPortfolioPanel = lazy(() =>
  import('./StudentCareerPortfolioPanel').then((m) => ({ default: m.StudentCareerPortfolioPanel }))
)
import { StudentCourseRegPanel } from './portal/StudentCourseRegPanel'
import { StudentExamApplyPanel } from './portal/StudentExamApplyPanel'
import {
  StudentExamsPanel,
  StudentHallTicketPanel,
  StudentProfilePanel,
  StudentSubjectsPanel,
} from './portal/StudentExamOverviewPanels'

export function StudentPortalPage() {
  const navigate = useNavigate()
  const { context, activeInstitutionId, memberships, platformRoles, signOut } = useAppStore()
  const handleStudentSignOut = async () => {
    await signOut()
    navigate('/student', { replace: true })
  }
  const activeMembership = memberships.find((m) => m.institution_id === activeInstitutionId)
  const institutionName = activeMembership?.institution.name ?? 'Institution'

  const [section, setSection] = useState<PortalSection>('home')
  const [resultMode, setResultMode] = useState<'CONSOLIDATED' | 'CYCLE'>('CONSOLIDATED')
  const [selectedCycleId, setSelectedCycleId] = useState<string>('')
  const [selectedApplyCycleId, setSelectedApplyCycleId] = useState<string>('')
  const [usnInput, setUsnInput] = useState('')
  const [activePreviewUsn, setActivePreviewUsn] = useState('')
  const [signedPhotoUrl, setSignedPhotoUrl] = useState<string | null>(null)
  const [photoFailed, setPhotoFailed] = useState(false)
  const [isDesktopViewport, setIsDesktopViewport] = useState(() => window.innerWidth >= 768)
  const queryClient = useQueryClient()
  const [viewMode, setViewMode] = useState<'MOBILE' | 'DESKTOP'>('MOBILE')
  const [selectedSpec1Id, setSelectedSpec1Id] = useState('')
  const [selectedSpec2Id, setSelectedSpec2Id] = useState('')
  const [selectedPeId, setSelectedPeId] = useState('')
  const [selectedOeId, setSelectedOeId] = useState('')
  const [regNotice, setRegNotice] = useState<string | null>(null)
  const [regError, setRegError] = useState<string | null>(null)

  useEffect(() => {
    const onResize = () => setIsDesktopViewport(window.innerWidth >= 768)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const { data: snapshot, isLoading, error } = useQuery<StudentPortalSnapshot>({
    queryKey: ['student_portal_snapshot', activeInstitutionId, selectedCycleId || null, activePreviewUsn],
    enabled: context === 'INSTITUTION' && Boolean(activeInstitutionId),
    queryFn: async () => {
      const { data, error: rpcErr } = await supabase.rpc('get_student_portal_snapshot', {
        p_institution_id: activeInstitutionId!,
        p_exam_cycle_id: selectedCycleId || null,
        p_preview_usn: activePreviewUsn.trim() || null,
      })
      if (rpcErr) throw rpcErr
      return data as StudentPortalSnapshot
    },
  })

  useEffect(() => {
    const stu = snapshot?.student
    if (!activeInstitutionId || !stu) {
      setSignedPhotoUrl(null)
      return
    }
    let cancelled = false
    signStudentPhotosWithFallback(activeInstitutionId, [
      {
        key: stu.id,
        photo_url: stu.photo_url,
        registration_number: stu.registration_number,
        admission_number: stu.admission_number,
      },
    ]).then((map) => {
      if (!cancelled) {
        setPhotoFailed(false)
        setSignedPhotoUrl(map.get(stu.id) ?? null)
      }
    })
    return () => {
      cancelled = true
    }
  }, [activeInstitutionId, snapshot?.student])

  const { data: studentChallans, isLoading: loadingChallans } = useQuery<StudentChallansResponse>({
    queryKey: ['student_exam_challans', activeInstitutionId, activePreviewUsn],
    enabled: context === 'INSTITUTION' && Boolean(activeInstitutionId),
    queryFn: async () => {
      const { data, error: rpcErr } = await supabase.rpc('get_student_exam_challans', {
        p_institution_id: activeInstitutionId!,
        p_preview_usn: activePreviewUsn.trim() || null,
      })
      if (rpcErr) throw rpcErr
      return data as StudentChallansResponse
    },
  })

  const { data: liveAttendance, isLoading: loadingAttendance } = useQuery<StudentLiveAttendanceResponse>({
    queryKey: ['student_live_attendance', activeInstitutionId, activePreviewUsn],
    enabled: context === 'INSTITUTION' && Boolean(activeInstitutionId),
    queryFn: async () => {
      const { data, error: rpcErr } = await supabase.rpc('get_student_live_attendance', {
        p_institution_id: activeInstitutionId!,
        p_preview_usn: activePreviewUsn.trim() || null,
      })
      if (rpcErr) throw rpcErr
      return data as StudentLiveAttendanceResponse
    },
  })

  const { data: courseRegCtx, error: courseRegLoadError } = useQuery<StudentCourseRegContext>({
    queryKey: ['student_course_reg_ctx', activeInstitutionId, activePreviewUsn],
    enabled: context === 'INSTITUTION' && Boolean(activeInstitutionId),
    queryFn: async () => {
      const { data, error: rpcErr } = await supabase.rpc('get_student_course_reg_context', {
        p_institution_id: activeInstitutionId!,
        p_preview_usn: activePreviewUsn.trim() || null,
      })
      if (rpcErr) throw rpcErr
      return data as StudentCourseRegContext
    },
  })

  const { data: examAppCtx, isLoading: loadingExamApp } = useQuery<StudentExamApplicationContext>({
    queryKey: ['student_exam_application_ctx', activeInstitutionId, selectedApplyCycleId || null, activePreviewUsn],
    enabled: context === 'INSTITUTION' && Boolean(activeInstitutionId),
    queryFn: async () => {
      const { data, error: rpcErr } = await supabase.rpc('get_student_exam_application_context', {
        p_institution_id: activeInstitutionId!,
        p_exam_cycle_id: selectedApplyCycleId || null,
        p_preview_usn: activePreviewUsn.trim() || null,
      })
      if (rpcErr) throw rpcErr
      return data as StudentExamApplicationContext
    },
  })

  useEffect(() => {
    setSelectedSpec1Id(courseRegCtx?.selected_primary_specialization_id ?? '')
    setSelectedSpec2Id(courseRegCtx?.selected_secondary_specialization_id ?? '')
  }, [
    courseRegCtx?.student?.id,
    courseRegCtx?.selected_primary_specialization_id,
    courseRegCtx?.selected_secondary_specialization_id,
  ])

  const submitStudentRegMutation = useMutation({
    mutationFn: async () => {
      if (!activeInstitutionId || !courseRegCtx?.active_window) {
        throw new Error('No open Course Registration Window found.')
      }
      const { data, error: rpcErr } = await supabase.rpc('submit_student_course_registration', {
        p_institution_id: activeInstitutionId,
        p_window_id: courseRegCtx.active_window.id,
        p_selected_pe_ids: selectedPeId ? [selectedPeId] : [],
        p_selected_oe_ids: selectedOeId ? [selectedOeId] : [],
        p_preview_usn: activePreviewUsn.trim() || null,
        p_primary_specialization_id: selectedSpec1Id || null,
        p_secondary_specialization_id:
          courseRegCtx.allow_dual_specialization && selectedSpec2Id && selectedSpec2Id !== selectedSpec1Id
            ? selectedSpec2Id
            : null,
      })
      if (rpcErr) throw rpcErr
      return data as { courses_registered: number; academic_year: string; term: string; semester_number: number }
    },
    onSuccess: (res) => {
      setRegError(null)
      setRegNotice(
        `Course Registration submitted (${res.courses_registered} courses for Sem ${res.semester_number} · ${res.academic_year} ${res.term}). Download your Official Copy below.`
      )
      queryClient.invalidateQueries({ queryKey: ['student_course_reg_ctx', activeInstitutionId] })
      queryClient.invalidateQueries({ queryKey: ['student_portal_snapshot', activeInstitutionId] })
    },
    onError: (err) => {
      const msg =
        err instanceof Error
          ? err.message
          : typeof (err as { message?: unknown })?.message === 'string'
            ? String((err as { message: string }).message)
            : 'Submission failed'
      setRegError(msg)
    },
  })

  const semesterGroups = useMemo(() => {
    const frozenMap = (snapshot as unknown as { frozen_semester_sgpas?: Record<string, number> })?.frozen_semester_sgpas
    return groupConsolidatedResultsBySemester(snapshot?.consolidated_results, frozenMap)
  }, [snapshot])

  if (!activeInstitutionId || context === 'PLATFORM') {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center space-y-2">
        <Smartphone className="h-8 w-8 text-amber-500 mx-auto" />
        <h1 className="text-lg font-semibold text-slate-900">Select an Institution Workspace</h1>
        <p className="text-sm text-slate-500">
          Switch to <strong>Institution</strong> mode to open the Mobile-First Student Portal.
        </p>
      </div>
    )
  }

  const stu = snapshot?.student
  const consolidatedResults = snapshot?.consolidated_results ?? []
  const consolidatedSummary = snapshot?.consolidated_summary
  const isStandaloneStudent = resolveStandaloneMobileApp(platformRoles, activeMembership) === 'STUDENT'
  const useMobileLayout = isStandaloneStudent || !isDesktopViewport || viewMode === 'MOBILE'
  const studentCohortScopes = stu
    ? [
        resolveCohortScope({
          programLevel: courseRegCtx?.student?.program_level ?? null,
          programCode: stu.program_code,
          semesterNumber: stu.current_sem,
        }),
      ]
    : []
  const handleStudentCalAction = (action: CalendarBannerAction) => {
    if (action === 'GOALS_GROWTH') setSection('growth')
    else if (action === 'ATTENDANCE') setSection('attendance')
    else if (action === 'EXAMS') setSection('exams')
    else if (action === 'HALL_TICKET') setSection('hall-ticket')
  }
  const firstInitial = stu?.full_name?.trim().charAt(0).toUpperCase() || 'S'
  const minAttPct = Number(liveAttendance?.min_attendance_pct ?? 85)
  const condAttPct = Number(liveAttendance?.condonation_attendance_pct ?? 75)

  const renderSectionBody = (targetSection: PortalSection) => {
    if (targetSection === 'growth') {
      return (
        <Suspense fallback={<div className="py-10 text-center text-xs text-slate-500">Loading Goals &amp; Growth...</div>}>
          <StudentGrowthGoalsPanel institutionId={activeInstitutionId!} previewUsn={activePreviewUsn} />
        </Suspense>
      )
    }
    if (targetSection === 'career') {
      return (
        <Suspense fallback={<div className="py-10 text-center text-xs text-slate-500">Loading CO-PO Career Portfolio...</div>}>
          <StudentCareerPortfolioPanel
            institutionId={activeInstitutionId!}
            institutionName={institutionName}
            previewUsn={activePreviewUsn}
            signedPhotoUrl={signedPhotoUrl}
          />
        </Suspense>
      )
    }
    if (!snapshot || !stu) return null
    if (targetSection === 'attendance') {
      return (
        <StudentLiveAttendancePanel
          data={liveAttendance}
          isLoading={loadingAttendance}
          currentSem={stu.current_sem}
        />
      )
    }
    if (targetSection === 'challans') {
      return (
        <StudentChallansPanel
          studentId={stu?.id}
          previewUsn={activePreviewUsn}
          institutionId={activeInstitutionId}
          institutionName={institutionName}
          data={studentChallans}
          isLoading={loadingChallans}
        />
      )
    }
    if (targetSection === 'exam-apply') {
      return (
        <StudentExamApplyPanel
          institutionId={activeInstitutionId}
          previewUsn={activePreviewUsn}
          selectedCycleId={selectedApplyCycleId}
          onSelectCycleId={setSelectedApplyCycleId}
          ctx={examAppCtx}
          isLoading={loadingExamApp}
          onOpenChallans={() => setSection('challans')}
        />
      )
    }
    if (targetSection === 'course-reg') {
      return (
        <StudentCourseRegPanel
          institutionId={activeInstitutionId}
          institutionName={institutionName}
          currentSem={stu.current_sem}
          courseRegCtx={courseRegCtx}
          courseRegLoadError={courseRegLoadError}
          regNotice={regNotice}
          regError={regError}
          selectedSpec1Id={selectedSpec1Id}
          selectedSpec2Id={selectedSpec2Id}
          selectedPeId={selectedPeId}
          selectedOeId={selectedOeId}
          onSelectedSpec1Change={setSelectedSpec1Id}
          onSelectedSpec2Change={setSelectedSpec2Id}
          onSelectedPeChange={setSelectedPeId}
          onSelectedOeChange={setSelectedOeId}
          isSubmitting={submitStudentRegMutation.isPending}
          onSubmit={() => submitStudentRegMutation.mutate()}
        />
      )
    }
    if (targetSection === 'results') {
      return (
        <StudentResultsPanel
          resultMode={resultMode}
          onResultModeChange={setResultMode}
          snapshot={snapshot}
          semesterGroups={semesterGroups}
          selectedCycleId={selectedCycleId}
          onSelectCycleId={setSelectedCycleId}
          onPrintConsolidated={() =>
            printStudentConsolidatedTranscript({
              institutionId: activeInstitutionId,
              institutionName,
              snapshot,
              semesterGroups,
            })
          }
          onPrintCycleStatement={() =>
            printStudentCycleStatement({
              institutionId: activeInstitutionId,
              institutionName,
              snapshot,
            })
          }
        />
      )
    }
    if (targetSection === 'exams') return <StudentExamsPanel snapshot={snapshot} />
    if (targetSection === 'hall-ticket') {
      const existingCourseIds = new Set(
        (examAppCtx?.existing_registration?.courses ?? []).map((c) => c.course_id)
      )
      const unappliedArrears = (examAppCtx?.arrear_courses ?? []).filter(
        (a) => !existingCourseIds.has(a.course_id)
      )
      return (
        <StudentHallTicketPanel
          snapshot={snapshot}
          unappliedArrears={unappliedArrears}
          openCycleCode={examAppCtx?.active_cycle?.code ?? null}
          onOpenExamApply={() => setSection('exam-apply')}
          onOpenChallans={() => setSection('challans')}
          onPrintHallTicket={() =>
            printStudentHallTicket({
              institutionId: activeInstitutionId,
              institutionName,
              snapshot,
              signedPhotoUrl,
            })
          }
        />
      )
    }
    if (targetSection === 'subjects') return <StudentSubjectsPanel snapshot={snapshot} />
    if (targetSection === 'profile') {
      return <StudentProfilePanel snapshot={snapshot} signedPhotoUrl={signedPhotoUrl} firstInitial={firstInitial} />
    }
    return null
  }

  return (
    <div className={isStandaloneStudent ? 'min-h-dvh w-full mt-mesh-bg flex flex-col' : 'space-y-4'}>
      {!isStandaloneStudent && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Student Portal</h1>
            <p className="text-xs text-slate-500">
              Mobile-first campus view for Semester-Wise Results (*), Official Cycle Statements, Hall Tickets &amp; Seat
              Locator.
            </p>
          </div>
          {isDesktopViewport && stu && (
            <button
              type="button"
              onClick={() => setViewMode((m) => (m === 'MOBILE' ? 'DESKTOP' : 'MOBILE'))}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {viewMode === 'MOBILE' ? (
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
      )}

      {!isStandaloneStudent && (snapshot?.can_preview || !snapshot?.found) && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            setSelectedCycleId('')
            setActivePreviewUsn(usnInput.trim().toUpperCase())
          }}
          className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 flex flex-wrap items-center gap-2"
        >
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              placeholder="Staff Preview: enter Student USN (e.g. INST25EC008)..."
              value={usnInput}
              onChange={(e) => setUsnInput(e.target.value.toUpperCase())}
              className="w-full rounded-md border border-indigo-300 bg-white pl-8 pr-3 py-1.5 text-xs font-mono uppercase"
            />
          </div>
          <button
            type="submit"
            className="rounded-md bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Load Student View
          </button>
          {activePreviewUsn && (
            <button
              type="button"
              onClick={() => {
                setUsnInput('')
                setActivePreviewUsn('')
                setSelectedCycleId('')
              }}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              Reset
            </button>
          )}
        </form>
      )}

      {error && (
        <div className="rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          {error instanceof Error
            ? error.message
            : typeof (error as { message?: unknown })?.message === 'string'
              ? String((error as { message: string }).message)
              : 'Unable to load student portal'}
        </div>
      )}

      {isLoading ? (
        <div className={cn('mx-auto w-full max-w-lg p-5 space-y-4', !isStandaloneStudent && 'max-w-4xl')}>
          <div className="h-28 rounded-3xl mt-shimmer" />
          <div className="grid grid-cols-3 gap-3">
            <div className="h-24 rounded-2xl mt-shimmer" />
            <div className="h-24 rounded-2xl mt-shimmer" />
            <div className="h-24 rounded-2xl mt-shimmer" />
          </div>
          <div className="h-36 rounded-3xl mt-shimmer" />
        </div>
      ) : !snapshot?.found || !stu ? (
        <div className={cn('rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-3', isStandaloneStudent && 'm-4 my-auto')}>
          <Smartphone className="h-8 w-8 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-800">No Student Profile Linked</p>
          <p className="text-xs text-slate-500">{snapshot?.reason}</p>
          {isStandaloneStudent && (
            <button
              type="button"
              onClick={handleStudentSignOut}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </button>
          )}
        </div>
      ) : useMobileLayout ? (
        <div
          className={cn(
            'mx-auto w-full mt-mesh-bg flex flex-col',
            isStandaloneStudent
              ? 'min-h-dvh max-w-lg relative'
              : 'max-w-[420px] min-h-[760px] rounded-[36px] border-[6px] border-[#1A1C4B] shadow-2xl relative overflow-hidden'
          )}
        >
          <div
            className={cn(
              'mt-indigo-hero text-white px-5 pb-7 rounded-b-[32px] shadow-md flex items-start justify-between gap-2',
              isStandaloneStudent ? 'pt-[max(1.25rem,env(safe-area-inset-top))]' : 'pt-6'
            )}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 rounded-xl bg-[#FFFBF2] p-1 shrink-0 ring-1 ring-amber-300/60 shadow-sm flex items-center justify-center">
                <img src="/mangotree-logo.png" alt="Mango Tree" className="h-full w-full object-contain" />
              </div>
              <div className="min-w-0">
                {isStandaloneStudent && (
                  <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300 truncate">
                    {institutionName}
                  </p>
                )}
                <p className="text-[11px] font-medium text-indigo-100/80">
                  {new Date().toLocaleDateString('en-IN', { weekday: 'long', month: 'short', day: 'numeric' })}
                </p>
                <h2 className="text-xl font-extrabold text-white truncate leading-tight">
                  Hi, {(stu.full_name || '').trim().split(/\s+/)[0] || 'Welcome'}
                </h2>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSection('results')}
                className="relative h-10 w-10 rounded-full bg-white/12 hover:bg-white/20 border border-white/20 backdrop-blur-sm flex items-center justify-center transition active:scale-95"
                title="Latest Results"
              >
                <Bell className="h-4 w-4 text-amber-200" />
                {consolidatedResults.length > 0 && (
                  <span className="absolute top-2 right-2.5 h-2 w-2 rounded-full bg-amber-400 ring-2 ring-[#1A1C4B]" />
                )}
              </button>
              {isStandaloneStudent && (
                <button
                  type="button"
                  onClick={handleStudentSignOut}
                  className="h-10 w-10 rounded-full bg-white/12 hover:bg-red-500/30 border border-white/20 backdrop-blur-sm flex items-center justify-center text-indigo-100 hover:text-white transition active:scale-95"
                  title="Sign Out"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-4 sm:px-5 -mt-4 pb-24 space-y-4">
            {courseRegCtx?.is_high_priority_pending && section !== 'course-reg' && (
              <button
                type="button"
                onClick={() => setSection('course-reg')}
                className="w-full text-left rounded-2xl bg-gradient-to-r from-red-600 to-orange-600 text-white p-3.5 shadow-md flex items-start gap-2.5 mt-card-lift"
              >
                <AlertTriangle className="h-5 w-5 shrink-0 text-amber-200 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-extrabold uppercase tracking-wide text-amber-200">
                    High Priority · Action Required
                  </p>
                  <p className="text-xs font-bold leading-snug">
                    Semester {stu.current_sem} Course Registration is OPEN
                    {courseRegCtx.active_window?.closes_at
                      ? ` (Closes ${courseRegCtx.active_window.closes_at.slice(0, 10)})`
                      : ''}
                    . Tap to submit now →
                  </p>
                </div>
              </button>
            )}

            {examAppCtx?.is_high_priority_pending && examAppCtx.active_cycle && section !== 'exam-apply' && (
              <button
                type="button"
                onClick={() => setSection('exam-apply')}
                className="w-full text-left rounded-2xl mt-indigo-hero text-white p-3.5 shadow-md flex items-start gap-2.5 border border-amber-400/60 mt-card-lift"
              >
                <AlertTriangle className="h-5 w-5 shrink-0 text-amber-300 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-extrabold uppercase tracking-wide text-amber-300">
                    Exam Registration Open · {examAppCtx.active_cycle.code}
                  </p>
                  <p className="text-xs font-bold leading-snug">
                    Apply for Regular
                    {examAppCtx.pending_arrear_count > 0
                      ? ` + ${examAppCtx.pending_arrear_count} Pending Arrear(s)`
                      : ' Subjects'}
                    {examAppCtx.active_cycle.registration_ends_at
                      ? ` (Closes ${examAppCtx.active_cycle.registration_ends_at.slice(0, 10)})`
                      : ''}
                    . Tap to apply →
                  </p>
                </div>
              </button>
            )}

            <div key={section} className="mt-page-enter space-y-4">
              {section === 'home' ? (
                <>
                  <div className="rounded-3xl bg-white p-4 shadow-md shadow-[#1A1C4B]/5 border border-amber-200/75 space-y-4">
                    <div className="flex items-center gap-3.5">
                      <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 p-0.5 shadow-sm shrink-0">
                        <div className="h-full w-full rounded-[14px] bg-amber-50 overflow-hidden flex items-center justify-center font-extrabold text-xl text-amber-800">
                          {signedPhotoUrl && !photoFailed ? (
                            <img
                              src={signedPhotoUrl}
                              alt={stu.full_name}
                              onError={() => setPhotoFailed(true)}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            firstInitial
                          )}
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-extrabold text-[#1A1C4B] truncate">{stu.full_name}</p>
                        <p className="text-xs text-slate-600 truncate">{stu.program_name || stu.program_code}</p>
                        <span className="inline-block mt-0.5 rounded-md bg-amber-50 border border-amber-200/80 px-1.5 py-0.5 text-[10px] font-mono font-bold text-amber-900">
                          {stu.registration_number}
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-4 rounded-2xl bg-gradient-to-r from-[#FFF7ED] via-[#FFFBF2] to-[#ECFDF5]/60 border border-amber-200/70 p-2.5 text-center">
                      <div className="border-r border-amber-200/80">
                        <p className="text-[9px] font-bold uppercase tracking-wide text-amber-700">Sem</p>
                        <p className="text-lg font-extrabold text-[#1A1C4B]">
                          {String(stu.current_sem).padStart(2, '0')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSection('attendance')}
                        className="border-r border-amber-200/80 hover:bg-amber-100/50 rounded-md transition"
                      >
                        <p className="text-[9px] font-bold uppercase tracking-wide text-amber-700">Att %</p>
                        <p
                          className={cn(
                            'text-lg font-extrabold',
                            liveAttendance?.overall_percentage == null
                              ? 'text-slate-500'
                              : liveAttendance.overall_percentage >= minAttPct
                                ? 'text-emerald-700'
                                : liveAttendance.overall_percentage >= condAttPct
                                  ? 'text-amber-600'
                                  : 'text-red-600'
                          )}
                        >
                          {liveAttendance?.overall_percentage != null
                            ? `${Math.round(liveAttendance.overall_percentage)}%`
                            : '—'}
                        </p>
                      </button>
                      <div className="border-r border-amber-200/80">
                        <p className="text-[9px] font-bold uppercase tracking-wide text-amber-700">CGPA</p>
                        <p className="text-lg font-extrabold text-orange-600">
                          {consolidatedSummary && consolidatedSummary.total_courses > 0
                            ? Number(consolidatedSummary.cgpa).toFixed(2)
                            : 'TBD'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[9px] font-bold uppercase tracking-wide text-amber-700">Backlogs</p>
                        <p
                          className={cn(
                            'text-lg font-extrabold',
                            (consolidatedSummary?.active_backlogs ?? 0) > 0 ? 'text-red-600' : 'text-emerald-700'
                          )}
                        >
                          {consolidatedSummary?.active_backlogs ?? 0}
                        </p>
                      </div>
                    </div>
                  </div>

                  {activeInstitutionId && (
                    <AcademicCalendarBanner
                      institutionId={activeInstitutionId}
                      variant="student"
                      cohortScopes={studentCohortScopes}
                      programCodes={stu?.program_code ? [stu.program_code] : []}
                      compact
                      onNavigateAction={handleStudentCalAction}
                    />
                  )}
                  {activeInstitutionId && (
                    <PortalCircularsFeed
                      institutionId={activeInstitutionId}
                      institutionName={institutionName}
                      audiences={['ALL', 'STUDENTS']}
                      compact
                    />
                  )}
                  {activeInstitutionId && stu?.id && (
                    <StudentProgressionCard institutionId={activeInstitutionId} studentId={stu.id} compact />
                  )}

                  <div className="space-y-2.5">
                    <button
                    type="button"
                    onClick={() => setSection('career')}
                    className="w-full rounded-2xl mt-indigo-hero text-white px-4 py-3 text-left flex items-center justify-between gap-2 shadow-sm mt-card-lift"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center shrink-0">
                        <Briefcase className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-white truncate">Career &amp; CO–PO Portfolio</p>
                        <p className="text-[10px] text-amber-200/90 truncate">Projects, CO–PO scores, Campus Drives &amp; Talent Sheet</p>
                      </div>
                    </div>
                    <span className="text-xs font-bold text-amber-300 shrink-0">Open →</span>
                  </button>

                  <h3 className="text-sm font-extrabold text-[#1A1C4B] px-0.5">Your campus, simplified</h3>
                    <div className="grid grid-cols-3 gap-2.5">
                      {[
                        {
                          label: 'Live Results (*)',
                          icon: Award,
                          iconBg: 'bg-amber-100/90',
                          color: 'text-orange-600',
                          onClick: () => {
                            setResultMode('CONSOLIDATED')
                            setSection('results')
                          },
                        },
                        {
                          label: 'Cycle Print',
                          icon: Download,
                          iconBg: 'bg-indigo-100/80',
                          color: 'text-[#1A1C4B]',
                          onClick: () => {
                            setResultMode('CYCLE')
                            setSection('results')
                          },
                        },
                        {
                          label: 'Exams & Seat',
                          icon: Calendar,
                          iconBg: 'bg-teal-100/80',
                          color: 'text-teal-700',
                          onClick: () => setSection('exams'),
                        },
                        {
                          label: 'Hall Ticket',
                          icon: Ticket,
                          iconBg: 'bg-violet-100/80',
                          color: 'text-violet-700',
                          onClick: () => setSection('hall-ticket'),
                        },
                        {
                          label: (studentChallans?.challans ?? []).some((c) => c.status === 'DISPUTED')
                            ? 'Fee Dispute (!)'
                            : 'Exam Challans',
                          icon: ClipboardCheck,
                          iconBg: (studentChallans?.challans ?? []).some((c) => c.status === 'DISPUTED')
                            ? 'bg-red-100'
                            : 'bg-orange-100/85',
                          color: (studentChallans?.challans ?? []).some((c) => c.status === 'DISPUTED')
                            ? 'text-red-600'
                            : 'text-orange-700',
                          onClick: () => setSection('challans'),
                        },
                        {
                          label: 'Attendance & CIE',
                          icon: CalendarCheck2,
                          iconBg: 'bg-emerald-100/85',
                          color: 'text-emerald-700',
                          onClick: () => setSection('attendance'),
                        },
                        {
                          label: courseRegCtx?.is_high_priority_pending ? 'Course Reg !' : 'Course Reg',
                          icon: ClipboardCheck,
                          iconBg: courseRegCtx?.is_high_priority_pending ? 'bg-red-100' : 'bg-emerald-100/85',
                          color: courseRegCtx?.is_high_priority_pending ? 'text-red-600' : 'text-emerald-700',
                          onClick: () => setSection('course-reg'),
                        },
                        {
                          label: examAppCtx?.is_high_priority_pending ? 'Exam Apply !' : 'Exam Apply',
                          icon: ClipboardCheck,
                          iconBg: examAppCtx?.is_high_priority_pending ? 'bg-amber-100' : 'bg-indigo-100/80',
                          color: examAppCtx?.is_high_priority_pending ? 'text-orange-700' : 'text-[#1A1C4B]',
                          onClick: () => setSection('exam-apply'),
                        },
                      ].map(({ label, icon: Icon, iconBg, color, onClick }) => (
                        <button
                          key={label}
                          type="button"
                          onClick={onClick}
                          className="rounded-2xl bg-white p-3 shadow-xs border border-amber-200/70 flex flex-col items-center gap-2 hover:border-amber-400 mt-card-lift"
                        >
                          <div className={cn('h-10 w-10 rounded-xl flex items-center justify-center', iconBg)}>
                            <Icon className={cn('h-5 w-5', color)} />
                          </div>
                          <span className="text-[11px] font-bold text-slate-800 text-center leading-tight">
                            {label}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between px-0.5">
                      <h3 className="text-sm font-extrabold text-[#1A1C4B]">Semester Performance</h3>
                      <button
                        type="button"
                        onClick={() => {
                          setResultMode('CONSOLIDATED')
                          setSection('results')
                        }}
                        className="text-xs font-bold text-orange-600 hover:underline"
                      >
                        View all →
                      </button>
                    </div>
                    {semesterGroups.length === 0 ? (
                      <div className="rounded-2xl bg-white p-4 text-center text-xs text-slate-400 border border-amber-200/60">
                        No published results yet.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5">
                        {semesterGroups.map((g) => (
                          <button
                            key={g.semNumber}
                            type="button"
                            onClick={() => {
                              setResultMode('CONSOLIDATED')
                              setSection('results')
                            }}
                            className="text-left rounded-2xl bg-white p-3.5 border border-amber-200/70 shadow-xs hover:border-amber-400 mt-card-lift"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-extrabold text-[#1A1C4B]">SEM {g.semNumber}</span>
                              <span
                                className={cn(
                                  'rounded-full px-2 py-0.5 text-[9px] font-bold',
                                  g.status === 'PASS' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'
                                )}
                              >
                                {g.status}
                              </span>
                            </div>
                            <p className="text-lg font-extrabold text-orange-600 mt-1">SGPA {g.sgpa.toFixed(2)}</p>
                            <p className="text-[10px] text-slate-500">
                              {g.crEarn}/{g.crReg} Cr · {g.pct.toFixed(1)}%
                            </p>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                renderSectionBody(section)
              )}
            </div>
          </div>

          <div
            className={cn(
              'bg-white/95 backdrop-blur-md border-t border-amber-200/80 rounded-t-3xl px-2.5 sm:px-5 pt-2.5 flex justify-between',
              isStandaloneStudent
                ? 'fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-lg z-30 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-6px_24px_rgba(26,28,75,0.08)]'
                : 'absolute bottom-0 left-0 right-0 pb-3'
            )}
          >
            {(
              [
                { id: 'home', label: 'Home', icon: Home },
                { id: 'results', label: 'Results', icon: Award },
                { id: 'exams', label: 'Exams', icon: Calendar },
                { id: 'growth', label: 'Goals', icon: Target },
                { id: 'career', label: 'Career & CO-PO', icon: Briefcase },
                { id: 'profile', label: 'Profile', icon: User },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = section === id || (id === 'exams' && section === 'hall-ticket')
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSection(id)}
                  className={cn(
                    'flex flex-col items-center gap-0.5 flex-1 min-w-0 py-1 rounded-2xl transition-all duration-200 active:scale-95',
                    active && 'bg-amber-50/90'
                  )}
                >
                  <Icon
                    className={cn(
                      'h-5 w-5 transition-transform duration-200',
                      active ? 'text-orange-600 scale-110' : 'text-slate-400'
                    )}
                  />
                  <span className={cn('text-[10px] font-bold', active ? 'text-[#1A1C4B]' : 'text-slate-400')}>
                    {label}
                  </span>
                  <span
                    className={cn(
                      'h-1 rounded-full transition-all duration-200',
                      active ? 'w-6 bg-gradient-to-r from-amber-500 to-orange-600' : 'w-0 bg-transparent'
                    )}
                  />
                </button>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="max-w-4xl mx-auto space-y-4">
          <div className="rounded-3xl mt-indigo-hero text-white p-5 flex items-center gap-4 shadow-md border border-amber-300/20">
            <div className="h-16 w-14 rounded-xl bg-slate-800 border border-slate-700 overflow-hidden flex items-center justify-center shrink-0 font-bold text-xl text-amber-300">
              {signedPhotoUrl && !photoFailed ? (
                <img
                  src={signedPhotoUrl}
                  alt={stu.full_name}
                  onError={() => setPhotoFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                firstInitial
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-base font-bold truncate">{stu.full_name}</p>
              <p className="text-xs font-mono text-amber-300">{stu.registration_number}</p>
              <p className="text-xs text-slate-300 mt-0.5 truncate">
                {stu.program_code ?? 'GEN'} · Current Sem {stu.current_sem}
                {stu.section_name ? ` · Sec ${stu.section_name}` : ''} · {stu.student_category}
              </p>
            </div>
            {consolidatedSummary && (
              <div className="hidden sm:flex gap-3 text-right text-xs">
                <div className="rounded-xl bg-white/10 px-3 py-1.5">
                  <p className="text-[10px] text-amber-200">CGPA</p>
                  <p className="text-base font-extrabold">{Number(consolidatedSummary.cgpa).toFixed(2)}</p>
                </div>
                <div className="rounded-xl bg-white/10 px-3 py-1.5">
                  <p className="text-[10px] text-slate-300">Backlogs</p>
                  <p className="text-base font-extrabold">{consolidatedSummary.active_backlogs}</p>
                </div>
              </div>
            )}
          </div>

          {courseRegCtx?.is_high_priority_pending && section !== 'course-reg' && (
            <button
              type="button"
              onClick={() => setSection('course-reg')}
              className="w-full text-left rounded-xl bg-red-600 text-white px-4 py-3 shadow-sm flex items-center justify-between gap-3 hover:bg-red-700"
            >
              <div className="flex items-center gap-2.5 text-xs">
                <AlertTriangle className="h-4 w-4 text-amber-200 shrink-0" />
                <span>
                  <strong>HIGH PRIORITY:</strong> Semester {stu.current_sem} Course Registration is open. Submit now to
                  avoid Exam Application &amp; Hall Ticket delays.
                </span>
              </div>
              <span className="rounded-lg bg-white px-3 py-1 text-xs font-extrabold text-red-700 shrink-0">
                Complete Now →
              </span>
            </button>
          )}

          {examAppCtx?.is_high_priority_pending && examAppCtx.active_cycle && section !== 'exam-apply' && (
            <button
              type="button"
              onClick={() => setSection('exam-apply')}
              className="w-full text-left rounded-xl bg-[#1a1c4b] text-white px-4 py-3 shadow-sm flex items-center justify-between gap-3 hover:bg-slate-900"
            >
              <div className="flex items-center gap-2.5 text-xs">
                <AlertTriangle className="h-4 w-4 text-amber-300 shrink-0" />
                <span>
                  <strong>EXAM APPLICATION OPEN ({examAppCtx.active_cycle.code}):</strong> Submit combined Regular
                  {examAppCtx.pending_arrear_count > 0
                    ? ` + ${examAppCtx.pending_arrear_count} Pending Arrear subject(s)`
                    : ' subjects'}{' '}
                  now.
                </span>
              </div>
              <span className="rounded-lg bg-amber-400 px-3 py-1 text-xs font-extrabold text-slate-950 shrink-0">
                Apply Now →
              </span>
            </button>
          )}

          {activeInstitutionId && (
            <AcademicCalendarBanner
              institutionId={activeInstitutionId}
              variant="student"
              cohortScopes={studentCohortScopes}
                    programCodes={stu?.program_code ? [stu.program_code] : []}
              onNavigateAction={handleStudentCalAction}
            />
          )}

          {activeInstitutionId && (
            <PortalCircularsFeed
              institutionId={activeInstitutionId}
              institutionName={institutionName}
              audiences={['ALL', 'STUDENTS']}
            />
          )}

          {activeInstitutionId && stu?.id && (
            <StudentProgressionCard institutionId={activeInstitutionId} studentId={stu.id} />
          )}

          <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-1.5 bg-white p-1.5 rounded-2xl border border-amber-200/80 shadow-xs text-xs">
            {(
              [
                { id: 'attendance', label: 'Attendance & CIE', icon: CalendarCheck2 },
                {
                  id: 'challans',
                  label: `Fee Challans${(studentChallans?.challans ?? []).some((c) => c.status === 'GENERATED' || c.status === 'DISPUTED') ? ' (!)' : ''}`,
                  icon: ClipboardCheck,
                },
                {
                  id: 'course-reg',
                  label: courseRegCtx?.is_high_priority_pending ? 'Course Reg (!)' : 'Course Reg',
                  icon: ClipboardCheck,
                },
                {
                  id: 'exam-apply',
                  label: examAppCtx?.is_high_priority_pending ? 'Exam Apply (!)' : 'Exam Apply',
                  icon: ClipboardCheck,
                },
                { id: 'results', label: 'Results (*)', icon: Award },
                { id: 'exams', label: 'Exams & Seat', icon: Calendar },
                { id: 'hall-ticket', label: 'Hall Ticket', icon: Ticket },
                { id: 'subjects', label: 'My Subjects', icon: BookOpen },
                { id: 'profile', label: 'Profile', icon: User },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={cn(
                  'flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg font-semibold transition',
                  (section === 'home' && id === 'results') || section === id
                    ? 'mt-mango-btn text-white'
                    : 'text-slate-600 hover:bg-amber-50/80 hover:text-[#1A1C4B]'
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div key={section} className="mt-page-enter">
            {renderSectionBody(section === 'home' ? 'results' : section)}
          </div>
        </div>
      )}
    </div>
  )
}
