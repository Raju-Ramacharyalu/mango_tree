import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Papa from 'papaparse'
import { AlertTriangle, BookOpen, CalendarClock, CheckCircle2, Download, Sparkles, Sun, Upload, Zap } from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import type { CourseCatalogOption, ExamCycle } from '@/types/exams'
import type { StudentFrontOfficeRecord } from '@/types/frontOffice'
import { printOfficialCourseRegistrationForms } from './courseRegPrint'
import { printSpecialCycleApplicationForm } from './course-reg/specialCyclePrint'
import { cn } from '@/utils/cn'
import {
  computeOdeFeeBreakdown,
  computeSummerFeeBreakdown,
  extractErrorMessage,
  unwrap,
  type AcademicRegRow,
  type CourseRegWindowRow,
  type FailedCourseCandidate,
  type LatestAttemptCourseRow,
  type NewWindowPayload,
  type StudentRegContextResponse,
  type TrackerCohortRow,
} from './course-reg/types'
import { CourseRegWindowsPanel } from './course-reg/CourseRegWindowsPanel'
import { CourseRegTrackerPanel } from './course-reg/CourseRegTrackerPanel'
import { SingleStudentRegPanel } from './course-reg/SingleStudentRegPanel'
import { SpecialCycleRegPanel } from './course-reg/SpecialCycleRegPanel'
import {
  buildElectiveTemplateCsv,
  buildSpecializationTemplateCsv,
  parseElectiveCsvRecords,
  parseSpecializationCsvRecords,
  resolveSpecializationId,
} from './course-reg/csvUploadHelpers'

interface Props {
  institutionId: string
  cycle: ExamCycle | null
  students: StudentFrontOfficeRecord[]
  canManage: boolean
  canApproveCreditOverride: boolean
}

export function CourseRegistrationTab({
  institutionId,
  cycle,
  students,
  canManage,
  canApproveCreditOverride,
}: Props) {
  const queryClient = useQueryClient()
  const {
    session,
    activeAcademicYear,
    activeTerm,
    setActiveAcademicTerm,
    platformRoles,
    memberships,
    activeInstitutionId,
  } = useAppStore()
  const csvInputRef = useRef<HTMLInputElement | null>(null)
  const specCsvInputRef = useRef<HTMLInputElement | null>(null)

  const activeMembership = memberships.find((m) => m.institution_id === activeInstitutionId)
  const canTriggerWindows =
    platformRoles.some((r) => r === 'SUPER_ADMIN' || r === 'PLATFORM_ADMIN') ||
    (activeMembership?.roles ?? []).some((r) =>
      ['INSTITUTION_ADMIN', 'PRINCIPAL_DIRECTOR', 'EXAM_CONTROLLER', 'ACADEMIC_ADMIN'].includes(r)
    )

  const [mode, setMode] = useState<'TRACKER' | 'SINGLE' | 'SUMMER' | 'ODE'>('TRACKER')
  const [filterBranch, setFilterBranch] = useState('ALL')
  const [filterSem, setFilterSem] = useState(activeTerm === 'ODD' ? '3' : '2')
  const [filterLevel, setFilterLevel] = useState<'ALL' | 'UG' | 'PG'>('ALL')
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'SUBMITTED' | 'PENDING'>('ALL')
  const [printingBulk, setPrintingBulk] = useState(false)

  const [targetId, setTargetId] = useState('')
  const [pickedSpec1Id, setPickedSpec1Id] = useState('')
  const [pickedSpec2Id, setPickedSpec2Id] = useState('')
  const [pickedPeId, setPickedPeId] = useState('')
  const [pickedOeId, setPickedOeId] = useState('')
  const [editDeskOverride, setEditDeskOverride] = useState(false)

  const [selectedSpecialCycleId, setSelectedSpecialCycleId] = useState<string>(cycle?.id ?? '')
  const [selectedFailedIds, setSelectedFailedIds] = useState<string[]>([])
  const [utrRef, setUtrRef] = useState('')
  const [allowCreditOverride, setAllowCreditOverride] = useState(false)
  const [overrideReason, setOverrideReason] = useState('')
  const [odeAttemptChoice, setOdeAttemptChoice] = useState<Record<string, number>>({})

  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const studentByLookup = useMemo(() => {
    const map = new Map<string, StudentFrontOfficeRecord>()
    for (const s of students) {
      map.set(s.registration_number.trim().toUpperCase(), s)
      if (s.admission_number) map.set(s.admission_number.trim().toUpperCase(), s)
    }
    return map
  }, [students])

  const activeStudent = useMemo(() => {
    const clean = targetId.trim().toUpperCase()
    return clean ? (studentByLookup.get(clean) ?? null) : null
  }, [targetId, studentByLookup])

  const branches = useMemo(
    () => Array.from(new Set(students.map((s) => s.program_code).filter(Boolean))).sort(),
    [students]
  )

  const { data: windows = [] } = useQuery<CourseRegWindowRow[]>({
    queryKey: ['course_registration_windows', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('course_registration_windows')
        .select('*')
        .eq('institution_id', institutionId)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as CourseRegWindowRow[]
    },
  })

  const cleanAy = activeAcademicYear.trim()

  const programIdByCode = useMemo(() => {
    const map = new Map<string, string>()
    for (const s of students) {
      if (s.program_code && s.program_id && !map.has(s.program_code)) {
        map.set(s.program_code, s.program_id)
      }
    }
    return map
  }, [students])

  const selectedProgramId = filterBranch !== 'ALL' ? (programIdByCode.get(filterBranch) ?? null) : null
  const selectedSemNum = filterSem !== 'ALL' ? Number(filterSem) : null

  const { data: termRegs = [], isLoading: loadingRegs, error: termRegsError } = useQuery<AcademicRegRow[]>({
    queryKey: ['term_academic_course_regs', institutionId, cleanAy, activeTerm, selectedProgramId ?? 'ALL', selectedSemNum ?? 'ALL'],
    enabled: Boolean(institutionId && mode === 'TRACKER' && (filterBranch === 'ALL' || selectedProgramId)),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_term_course_registrations_fast', {
        p_institution_id: institutionId,
        p_academic_year: cleanAy,
        p_term: activeTerm,
        p_program_id: selectedProgramId,
        p_semester_number: selectedSemNum,
      })
      if (error) throw error
      return (data ?? []) as AcademicRegRow[]
    },
  })

  const { data: catalogCourses = [] } = useQuery<CourseCatalogOption[]>({
    queryKey: ['front_office_course_catalog', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('course_catalog')
        .select('id, course_code, title, default_credits, course_categories(code, is_online)')
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .eq('is_active', true)
        .order('course_code')
      if (error) throw error
      return (data ?? []).map((row) => {
        const cat = unwrap(
          row.course_categories as { code: string; is_online: boolean } | { code: string; is_online: boolean }[] | null
        )
        return {
          id: row.id as string,
          course_code: row.course_code as string,
          title: row.title as string,
          default_credits: Number(row.default_credits ?? 0),
          is_online: Boolean(cat?.is_online),
          category_code: cat?.code ?? null,
        }
      })
    },
  })

  const catalogById = useMemo(() => new Map(catalogCourses.map((c) => [c.id, c])), [catalogCourses])
  const catalogByCode = useMemo(
    () => new Map(catalogCourses.map((c) => [c.course_code.trim().toUpperCase(), c])),
    [catalogCourses]
  )

  const { data: singleCtx } = useQuery<StudentRegContextResponse>({
    queryKey: ['desk_student_reg_ctx', institutionId, activeStudent?.registration_number, activeAcademicYear, activeTerm],
    enabled: Boolean(mode === 'SINGLE' && activeStudent?.registration_number),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_student_course_reg_context', {
        p_institution_id: institutionId,
        p_preview_usn: activeStudent!.registration_number,
      })
      if (error) throw error
      return data as StudentRegContextResponse
    },
  })

  useEffect(() => {
    setPickedSpec1Id(singleCtx?.selected_primary_specialization_id ?? '')
    setPickedSpec2Id(singleCtx?.selected_secondary_specialization_id ?? '')
  }, [activeStudent?.id, singleCtx?.selected_primary_specialization_id, singleCtx?.selected_secondary_specialization_id])

  const { data: examCycles = [] } = useQuery<ExamCycle[]>({
    queryKey: ['exam_cycles', institutionId],
    enabled: mode === 'SUMMER' || mode === 'ODE',
    queryFn: async () => {
      const { data, error } = await supabase
        .from('exam_cycles')
        .select('*')
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .order('is_default_active', { ascending: false })
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as ExamCycle[]
    },
  })

  useEffect(() => {
    if ((mode !== 'SUMMER' && mode !== 'ODE') || examCycles.length === 0) return
    const currentValid = examCycles.find((c) => c.id === selectedSpecialCycleId && c.cycle_type === mode)
    if (currentValid) return
    const preferred =
      examCycles.find((c) => c.cycle_type === mode && c.status !== 'ARCHIVED' && c.status !== 'COMPLETED') ??
      examCycles.find((c) => c.cycle_type === mode) ??
      cycle ??
      examCycles[0]
    if (preferred) setSelectedSpecialCycleId(preferred.id)
  }, [mode, examCycles, selectedSpecialCycleId, cycle])

  const activeSpecialCycle = useMemo(
    () => examCycles.find((c) => c.id === selectedSpecialCycleId) ?? cycle ?? null,
    [examCycles, selectedSpecialCycleId, cycle]
  )

  const { data: latestAttempts = [] } = useQuery<LatestAttemptCourseRow[]>({
    queryKey: ['student_latest_course_status', institutionId, activeStudent?.id],
    enabled: Boolean(activeStudent?.id && (mode === 'SUMMER' || mode === 'ODE')),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_student_latest_course_status', {
        p_institution_id: institutionId,
        p_student_id: activeStudent!.id,
        p_published_only: false,
      })
      if (error) throw error
      return (data ?? []) as LatestAttemptCourseRow[]
    },
  })

  const { data: priorOdeCounts = new Map<string, number>() } = useQuery({
    queryKey: ['student_prior_ode_counts', institutionId, activeStudent?.id, activeSpecialCycle?.id],
    enabled: Boolean(activeStudent?.id && mode === 'ODE'),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('exam_registration_courses')
        .select('course_id, exam_cycle_id, registration_category')
        .eq('institution_id', institutionId)
        .eq('student_id', activeStudent!.id)
      if (error) throw error
      const map = new Map<string, number>()
      for (const row of data ?? []) {
        if (row.exam_cycle_id === activeSpecialCycle?.id) continue
        if (String(row.registration_category ?? '').toUpperCase().includes('ODE')) {
          map.set(row.course_id as string, (map.get(row.course_id as string) ?? 0) + 1)
        }
      }
      return map
    },
  })

  const failedCandidates = useMemo<FailedCourseCandidate[]>(() => {
    if (!activeStudent) return []
    const cieThreshold = activeStudent.program_level.toUpperCase() === 'PG' ? 25 : 20
    const out: FailedCourseCandidate[] = []
    for (const r of latestAttempts) {
      if (!['FAIL', 'ABSENT', 'MALPRACTICE'].includes(r.result_status)) continue
      const cie = Number(r.cie_marks ?? 0)
      const grade = String(r.grade_code ?? (r.result_status === 'ABSENT' ? 'AB' : 'F')).toUpperCase()
      let summerRule: 'RULE_1' | 'RULE_2' | 'RULE_3' = 'RULE_3'
      let summerRuleLabel = 'Rule 3: Exam Only (SEE Fail / MP)'
      if (cie < cieThreshold) {
        summerRule = 'RULE_1'
        summerRuleLabel = 'Rule 1: Mandatory Classes (CIE Fail)'
      } else if (grade === 'AB' || r.result_status === 'ABSENT') {
        summerRule = 'RULE_2'
        summerRuleLabel = 'Rule 2: Exam Only (Absent)'
      }
      out.push({
        course_id: r.course_id,
        course_code: r.course_code,
        course_title: r.course_title,
        credits: Number(r.credits ?? 3),
        cie_marks: cie,
        grade_code: grade,
        summerRule,
        summerRuleLabel,
        priorOdeAttempts: priorOdeCounts.get(r.course_id) ?? 0,
        latestCycleCode: r.latest_cycle_code,
      })
    }
    return out.sort((a, b) => a.course_code.localeCompare(b.course_code))
  }, [activeStudent, latestAttempts, priorOdeCounts])

  const regsByStudent = useMemo(() => {
    const map = new Map<string, AcademicRegRow[]>()
    for (const r of termRegs) {
      const list = map.get(r.student_id) ?? []
      list.push(r)
      map.set(r.student_id, list)
    }
    return map
  }, [termRegs])

  const excludedNonActiveCounts = useMemo(() => {
    const targetSemNum = filterSem === 'ALL' ? null : Number(filterSem)
    let detained = 0
    let discontinued = 0
    for (const s of students) {
      if (filterBranch !== 'ALL' && s.program_code !== filterBranch) continue
      if (filterLevel !== 'ALL' && s.program_level !== filterLevel) continue
      if (targetSemNum !== null && s.current_sem !== targetSemNum) continue
      if (s.enrollment_status === 'DETAINED') detained += 1
      else if (s.enrollment_status !== 'ACTIVE') discontinued += 1
    }
    return { detained, discontinued }
  }, [students, filterBranch, filterLevel, filterSem])

  const trackerCohort = useMemo<TrackerCohortRow[]>(() => {
    const targetSemNum = filterSem === 'ALL' ? null : Number(filterSem)
    return students
      .filter((s) => {
        if (s.enrollment_status !== 'ACTIVE') return false
        if (filterBranch !== 'ALL' && s.program_code !== filterBranch) return false
        if (filterLevel !== 'ALL' && s.program_level !== filterLevel) return false
        if (targetSemNum !== null && s.current_sem !== targetSemNum) return false
        return true
      })
      .map((s) => {
        const list = regsByStudent.get(s.id) ?? []
        const submitted = list.length > 0
        const byStudent = list.some((r) => r.submitted_by_student || r.registration_source === 'STUDENT_PORTAL')
        const totalCredits = list.reduce((sum, r) => sum + Number(r.credits || 0), 0)
        return { student: s, courses: list, submitted, byStudent, totalCredits }
      })
      .sort((a, b) =>
        a.student.registration_number.localeCompare(b.student.registration_number, undefined, { numeric: true })
      )
  }, [students, filterBranch, filterLevel, filterSem, regsByStudent])

  const visibleTrackerRows = useMemo(() => {
    if (filterStatus === 'SUBMITTED') return trackerCohort.filter((r) => r.submitted)
    if (filterStatus === 'PENDING') return trackerCohort.filter((r) => !r.submitted)
    return trackerCohort
  }, [trackerCohort, filterStatus])

  const trackerStats = useMemo(() => {
    const total = trackerCohort.length
    const submitted = trackerCohort.filter((r) => r.submitted).length
    const byPortal = trackerCohort.filter((r) => r.submitted && r.byStudent).length
    const pending = total - submitted
    return { total, submitted, byPortal, byDesk: submitted - byPortal, pending }
  }, [trackerCohort])

  const createWindowMutation = useMutation({
    mutationFn: async ({ payload, onDone }: { payload: NewWindowPayload; onDone: () => void }) => {
      const sems = payload.semestersCsv
        .split(',')
        .map((x) => Number(x.trim()))
        .filter((n) => !Number.isNaN(n) && n >= 1 && n <= 8)
      if (sems.length === 0) throw new Error('Enter at least one valid semester number (e.g. 1, 3, 5).')
      const title =
        payload.title.trim() ||
        `${activeTerm} Semester ${activeAcademicYear} · ${payload.programLevel}${payload.schemeBatch ? ` (${payload.schemeBatch} Scheme)` : ''} · Sem ${sems.join(', ')}`

      const { error } = await supabase.from('course_registration_windows').insert({
        institution_id: institutionId,
        title,
        academic_year: activeAcademicYear,
        term: activeTerm,
        program_level: payload.programLevel,
        scheme_batch: payload.schemeBatch.trim() ? Number(payload.schemeBatch) : null,
        target_semesters: sems,
        status: 'OPEN',
        closes_at: payload.closesAt ? new Date(`${payload.closesAt}T23:59:59+05:30`).toISOString() : null,
        allow_student_self_reg: true,
        instructions: payload.instructions.trim() || null,
        created_by: session?.user.id ?? null,
        updated_by: session?.user.id ?? null,
      })
      if (error) throw error
      return { title, onDone }
    },
    onSuccess: ({ title, onDone }) => {
      setErrorMsg(null)
      onDone()
      setNotice(
        `Triggered Course Registration Window: "${title}". Eligible students now see a high-priority banner in Student Portal.`
      )
      queryClient.invalidateQueries({ queryKey: ['course_registration_windows', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err, 'Failed to open registration window')),
  })

  const toggleWindowStatusMutation = useMutation({
    mutationFn: async ({ id, nextStatus }: { id: string; nextStatus: 'OPEN' | 'CLOSED' }) => {
      const { error } = await supabase
        .from('course_registration_windows')
        .update({ status: nextStatus, updated_by: session?.user.id ?? null })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['course_registration_windows', institutionId] })
    },
  })

  const autoRegisterPureCoreMutation = useMutation({
    mutationFn: async () => {
      if (filterBranch === 'ALL' || filterSem === 'ALL') {
        throw new Error('Select a specific Branch and Semester in the tracker filter above before auto-registering.')
      }
      const targetSem = Number(filterSem)
      if ((targetSem % 2 !== 0) !== (activeTerm === 'ODD')) {
        throw new Error(`Term parity mismatch: Active term is ${activeTerm}, cannot register Sem ${targetSem}.`)
      }
      const pendingStudents = trackerCohort.filter((r) => !r.submitted).map((r) => r.student)
      if (pendingStudents.length === 0) {
        throw new Error(`All ${trackerCohort.length} students in ${filterBranch} Sem ${targetSem} are already registered!`)
      }

      const programId = pendingStudents[0].program_id
      const periodId = pendingStudents[0].current_period_id
      if (!programId || !periodId) throw new Error('Students are missing program/semester enrollment mapping.')
      const sampleScheme = pendingStudents.find((s) => s.scheme_batch != null)?.scheme_batch ?? null

      const { data: curRows, error: cErr } = await supabase
        .from('curricula')
        .select('id, scheme_batch, version_number')
        .eq('institution_id', institutionId)
        .eq('program_id', programId)
        .eq('is_active', true)
        .is('deleted_at', null)
        .order('scheme_batch', { ascending: false })
        .order('version_number', { ascending: false })
      if (cErr) throw cErr
      const matched =
        (sampleScheme !== null ? (curRows ?? []).find((c) => Number(c.scheme_batch) === Number(sampleScheme)) : null) ??
        (curRows ?? [])[0]
      if (!matched) throw new Error(`No active curriculum found for ${filterBranch}. Configure it in Academics → Curricula.`)

      const { data: ccRows, error: ccErr } = await supabase
        .from('curriculum_courses')
        .select('course_id, credits, is_elective, course_slot_type, program_specialization_id, course_categories(code, is_online), course_catalog(id, course_code, title, default_credits, course_categories(code, is_online))')
        .eq('curriculum_id', matched.id)
        .eq('academic_period_id', periodId)
        .eq('is_active', true)
      if (ccErr) throw ccErr

      const allMapped = ccRows ?? []
      const hasSpecTracks = allMapped.some((r) => Boolean(r.program_specialization_id))

      const enrSpecByStudent = new Map<string, { primary: string | null; secondary: string | null }>()
      const validTrackSpecIds = new Set<string>(
        allMapped.map((r) => r.program_specialization_id as string | null).filter((x): x is string => Boolean(x))
      )

      if (hasSpecTracks) {
        const pendingIds = pendingStudents.map((s) => s.id)
        for (let i = 0; i < pendingIds.length; i += 200) {
          const { data: enrRows, error: eErr } = await supabase
            .from('student_enrollments')
            .select('student_id, program_specialization_id, secondary_specialization_id')
            .eq('institution_id', institutionId)
            .eq('is_current', true)
            .in('student_id', pendingIds.slice(i, i + 200))
          if (eErr) throw eErr
          for (const er of enrRows ?? []) {
            enrSpecByStudent.set(er.student_id as string, {
              primary: (er.program_specialization_id as string | null) ?? null,
              secondary: (er.secondary_specialization_id as string | null) ?? null,
            })
          }
        }
      }

      const commonCoreRows = allMapped.filter((r) => {
        if (r.program_specialization_id) return false
        const cat = unwrap(r.course_categories as { code: string } | { code: string }[] | null)
        const code = String(cat?.code ?? 'CORE').toUpperCase()
        const slot = String((r as { course_slot_type?: string | null }).course_slot_type ?? '').toUpperCase()
        return !r.is_elective && !['PE', 'OE', 'LATERAL', 'AUDIT', 'EQUIVALENCE'].includes(code) && !['PE', 'OE', 'AUDIT', 'EQUIVALENCE'].includes(slot)
      })
      const lateralRows = allMapped.filter((r) => {
        const cat = unwrap(r.course_categories as { code: string } | { code: string }[] | null)
        return String(cat?.code ?? '').toUpperCase() === 'LATERAL'
      })
      const specRowsBySpecId = new Map<string, typeof allMapped>()
      for (const r of allMapped) {
        const spId = r.program_specialization_id as string | null
        if (!spId) continue
        const cat = unwrap(r.course_categories as { code: string } | { code: string }[] | null)
        const code = String(cat?.code ?? '').toUpperCase()
        const slot = String((r as { course_slot_type?: string | null }).course_slot_type ?? '').toUpperCase()
        if (['PE', 'OE', 'AUDIT', 'EQUIVALENCE'].includes(code) || ['PE', 'OE', 'AUDIT', 'EQUIVALENCE'].includes(slot)) continue
        const list = specRowsBySpecId.get(spId) ?? []
        list.push(r)
        specRowsBySpecId.set(spId, list)
      }

      const readyStudents = hasSpecTracks
        ? pendingStudents.filter((s) => {
            const sp = enrSpecByStudent.get(s.id)
            return Boolean(
              (sp?.primary && validTrackSpecIds.has(sp.primary)) ||
                (sp?.secondary && validTrackSpecIds.has(sp.secondary))
            )
          })
        : pendingStudents
      const missingSpecCount = pendingStudents.length - readyStudents.length

      if (hasSpecTracks && readyStudents.length === 0) {
        throw new Error(
          `None of the ${pendingStudents.length} pending student(s) in ${filterBranch} Sem ${targetSem} have a Specialization Track assigned yet. Upload a Specialization CSV above (or assign in Governance → Specializations & Electives) first.`
        )
      }

      const hasElectives = allMapped.some((r) => {
        if (r.program_specialization_id) return false
        const cat = unwrap(r.course_categories as { code: string } | { code: string }[] | null)
        return Boolean(r.is_elective) || ['PE', 'OE'].includes(String(cat?.code ?? '').toUpperCase())
      })

      if (hasSpecTracks && missingSpecCount > 0) {
        const proceed = window.confirm(
          `${readyStudents.length} student(s) in ${filterBranch} Sem ${targetSem} have Specialization Tracks assigned and will be bulk-registered with Common Core + Specialization courses. ${missingSpecCount} student(s) missing a specialization will be skipped. Continue?`
        )
        if (!proceed) return null
      } else if (hasElectives) {
        const proceed = window.confirm(
          `${filterBranch} Sem ${targetSem} has PE/OE electives mapped. Auto-Register will assign Mandatory Core${hasSpecTracks ? ' + Specialization Track' : ''} + Lateral courses to ${readyStudents.length} student(s) (you can upload OE/PE via CSV right after). Continue?`
        )
        if (!proceed) return null
      }

      const payloadMap = new Map<string, Record<string, unknown>>()
      let registeredStudents = 0
      for (const stu of readyStudents) {
        const isLat = String(stu.student_category ?? '').toUpperCase() === 'LATERAL'
        const sp = enrSpecByStudent.get(stu.id)
        const specCourses = [
          ...(sp?.primary ? (specRowsBySpecId.get(sp.primary) ?? []) : []),
          ...(sp?.secondary && sp.secondary !== sp.primary ? (specRowsBySpecId.get(sp.secondary) ?? []) : []),
        ]
        const assigned = [...commonCoreRows, ...specCourses, ...(isLat ? lateralRows : [])]
        if (assigned.length === 0) continue
        registeredStudents += 1
        for (const cc of assigned) {
          const joinedCat = unwrap(
            (cc as Record<string, unknown>).course_catalog as
              | {
                  id: string
                  course_code: string
                  title: string
                  default_credits: number | null
                  course_categories: { code: string; is_online: boolean } | { code: string; is_online: boolean }[] | null
                }
              | Array<{
                  id: string
                  course_code: string
                  title: string
                  default_credits: number | null
                  course_categories: { code: string; is_online: boolean } | { code: string; is_online: boolean }[] | null
                }>
              | null
          )
          const joinedCCat = unwrap(joinedCat?.course_categories ?? null)
          const catObj =
            catalogById.get(cc.course_id as string) ??
            (joinedCat
              ? {
                  id: joinedCat.id,
                  course_code: joinedCat.course_code,
                  title: joinedCat.title,
                  default_credits: Number(joinedCat.default_credits ?? 0),
                  is_online: Boolean(joinedCCat?.is_online),
                  category_code: joinedCCat?.code ?? null,
                }
              : undefined)
          if (!catObj) continue
          const cCat = unwrap(
            cc.course_categories as { code: string; is_online: boolean } | { code: string; is_online: boolean }[] | null
          )
          const isSpecCourse = Boolean(cc.program_specialization_id)
          payloadMap.set(`${stu.id}::${catObj.id}`, {
            institution_id: institutionId,
            academic_year: activeAcademicYear.trim(),
            term: activeTerm,
            student_id: stu.id,
            program_id: stu.program_id!,
            academic_period_id: stu.current_period_id,
            semester_number: targetSem,
            course_id: catObj.id,
            course_code: catObj.course_code,
            course_type: isSpecCourse
              ? 'SPEC'
              : cCat?.is_online || catObj.is_online
                ? 'ONLINE'
                : (cCat?.code ?? catObj.category_code ?? 'CORE'),
            course_slot_type: isSpecCourse ? 'SPEC_ELECTIVE' : 'CORE',
            program_specialization_id: (cc.program_specialization_id as string | null) ?? null,
            credits: Number(cc.credits ?? catObj.default_credits),
            registration_source: 'MANUAL',
            status: 'ACTIVE',
            submitted_by_student: false,
            submitted_at: new Date().toISOString(),
            created_by: session?.user.id ?? null,
            updated_by: session?.user.id ?? null,
          })
        }
      }

      const uniqueRows = Array.from(payloadMap.values())
      if (uniqueRows.length === 0) {
        throw new Error(`No eligible Core or Specialization courses mapped for ${filterBranch} Sem ${targetSem}.`)
      }
      const chunkSize = 400
      for (let i = 0; i < uniqueRows.length; i += chunkSize) {
        const { error } = await supabase
          .from('academic_course_registrations')
          .upsert(uniqueRows.slice(i, i + chunkSize), {
            onConflict: 'institution_id,academic_year,term,student_id,course_id',
          })
        if (error) throw error
      }
      return { studentsCount: registeredStudents, rowCount: uniqueRows.length, missingSpecCount }
    },
    onSuccess: (res) => {
      if (!res) return
      setErrorMsg(null)
      setNotice(
        `Auto-registered ${res.studentsCount} student(s) in ${filterBranch} Sem ${filterSem} (${res.rowCount} Core/Spec course entries saved${res.missingSpecCount ? ` · ${res.missingSpecCount} missing specialization skipped` : ''}). You can now upload OE/PE CSV or Bulk Print.`
      )
      queryClient.invalidateQueries({ queryKey: ['term_academic_course_regs', institutionId, cleanAy, activeTerm] })
      queryClient.refetchQueries({ queryKey: ['term_academic_course_regs', institutionId, cleanAy, activeTerm] })
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err, 'Auto-registration failed')),
  })

  const saveSingleDeskMutation = useMutation({
    mutationFn: async () => {
      if (!activeStudent || !activeStudent.program_id) throw new Error('Select a valid student.')
      if (activeStudent.enrollment_status !== 'ACTIVE') {
        throw new Error(`Phase 1 Regular registration blocked: student status is ${activeStudent.enrollment_status}.`)
      }
      if ((activeStudent.current_sem % 2 !== 0) !== (activeTerm === 'ODD')) {
        throw new Error(`Term parity mismatch: Active term is ${activeTerm}, student is in Sem ${activeStudent.current_sem}.`)
      }

      const requiresSpec = Boolean(singleCtx?.requires_specialization)
      if (requiresSpec && !pickedSpec1Id) {
        throw new Error('Select a Primary Specialization Track before saving registration.')
      }

      const chosenSpecIds = new Set<string>(
        [
          pickedSpec1Id,
          singleCtx?.allow_dual_specialization && pickedSpec2Id !== pickedSpec1Id ? pickedSpec2Id : '',
        ].filter(Boolean)
      )
      const chosenSpecCourseIds = new Set<string>(
        (singleCtx?.specialization_courses ?? [])
          .filter((sc) => chosenSpecIds.has(sc.specialization_id))
          .map((sc) => sc.course_id)
      )

      if (requiresSpec && activeStudent.enrollment_id) {
        const { error: specErr } = await supabase
          .from('student_enrollments')
          .update({
            program_specialization_id: pickedSpec1Id || null,
            secondary_specialization_id:
              singleCtx?.allow_dual_specialization && pickedSpec2Id && pickedSpec2Id !== pickedSpec1Id
                ? pickedSpec2Id
                : null,
            updated_by: session?.user.id ?? null,
          })
          .eq('id', activeStudent.enrollment_id)
        if (specErr) throw specErr
      }

      const allIds = new Set<string>()
      for (const m of singleCtx?.mandatory_courses ?? []) allIds.add(m.course_id)
      for (const scId of chosenSpecCourseIds) allIds.add(scId)
      for (const l of singleCtx?.lateral_courses ?? []) allIds.add(l.course_id)
      if (pickedPeId) allIds.add(pickedPeId)
      if (pickedOeId) allIds.add(pickedOeId)

      if (allIds.size === 0) throw new Error('No courses selected to register.')

      const rows = Array.from(allIds)
        .map((cid) => {
          const cat = catalogById.get(cid)
          if (!cat) return null
          const cType =
            cid === pickedPeId
              ? 'PE'
              : cid === pickedOeId
                ? 'OE'
                : chosenSpecCourseIds.has(cid)
                  ? 'SPEC'
                  : cat.is_online
                    ? 'ONLINE'
                    : (cat.category_code ?? 'CORE')
          return {
            institution_id: institutionId,
            academic_year: activeAcademicYear.trim(),
            term: activeTerm,
            student_id: activeStudent.id,
            program_id: activeStudent.program_id!,
            academic_period_id: activeStudent.current_period_id,
            semester_number: activeStudent.current_sem,
            course_id: cat.id,
            course_code: cat.course_code,
            course_type: cType,
            credits: cat.default_credits,
            registration_source: 'MANUAL',
            status: 'ACTIVE',
            submitted_by_student: false,
            submitted_at: new Date().toISOString(),
            created_by: session?.user.id ?? null,
            updated_by: session?.user.id ?? null,
          }
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)

      const { error: delErr } = await supabase
        .from('academic_course_registrations')
        .delete()
        .eq('institution_id', institutionId)
        .eq('academic_year', activeAcademicYear.trim())
        .eq('term', activeTerm)
        .eq('student_id', activeStudent.id)
        .eq('semester_number', activeStudent.current_sem)
      if (delErr) throw delErr

      const { error: insErr } = await supabase.from('academic_course_registrations').insert(rows)
      if (insErr) throw insErr
      return rows
    },
    onSuccess: (rows) => {
      setErrorMsg(null)
      setEditDeskOverride(false)
      setNotice(`Saved ${rows.length} courses for ${activeStudent?.registration_number} (${activeAcademicYear} ${activeTerm}).`)
      queryClient.invalidateQueries({ queryKey: ['term_academic_course_regs', institutionId, cleanAy, activeTerm] })
      queryClient.refetchQueries({ queryKey: ['term_academic_course_regs', institutionId, cleanAy, activeTerm] })
      queryClient.invalidateQueries({ queryKey: ['desk_student_reg_ctx', institutionId, activeStudent?.registration_number] })
      queryClient.invalidateQueries({ queryKey: ['front_office_students', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err, 'Single student registration failed')),
  })

  const handleBulkPhase1Csv = (file: File) => {
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (parsed) => {
        try {
          const parsedRows = parseElectiveCsvRecords(parsed.data)
          if (parsedRows.length === 0) {
            throw new Error(
              'No valid rows found. Use columns: usn, pe_course_code, oe_course_code (wide) OR usn, course_code, slot_type (tall).'
            )
          }

          const { data: progRows } = await supabase
            .from('programs')
            .select('id, academic_unit_id')
            .eq('institution_id', institutionId)
          const unitByProgId = new Map<string, string | null>(
            (progRows ?? []).map((p) => [p.id as string, (p.academic_unit_id as string | null) ?? null])
          )

          const payloadMap = new Map<string, Record<string, unknown>>()
          let skipped = 0
          let paritySkipped = 0

          for (const rec of parsedRows) {
            const stu = studentByLookup.get(rec.usn)
            const crs = catalogByCode.get(rec.course_code)
            if (!stu || !stu.program_id || !crs || stu.enrollment_status !== 'ACTIVE') {
              skipped += 1
              continue
            }
            if ((stu.current_sem % 2 !== 0) !== (activeTerm === 'ODD')) {
              paritySkipped += 1
              continue
            }
            const inferredSlot =
              rec.slot_type ??
              (crs.category_code && ['PE', 'OE', 'SPEC_ELECTIVE', 'AUDIT', 'EQUIVALENCE'].includes(crs.category_code.toUpperCase())
                ? crs.category_code.toUpperCase()
                : 'PE')
            payloadMap.set(`${stu.id}::${crs.id}`, {
              institution_id: institutionId,
              academic_year: activeAcademicYear.trim(),
              term: activeTerm,
              student_id: stu.id,
              program_id: stu.program_id,
              academic_period_id: stu.current_period_id,
              semester_number: stu.current_sem,
              course_id: crs.id,
              course_code: crs.course_code,
              course_type: crs.is_online ? 'ONLINE' : inferredSlot,
              course_slot_type: inferredSlot,
              elective_basket_code: rec.basket_code,
              home_academic_unit_id: unitByProgId.get(stu.program_id) ?? null,
              offering_academic_unit_id: null,
              credits: inferredSlot === 'AUDIT' ? 0 : crs.default_credits,
              registration_source: 'CSV_ELECTIVE',
              status: 'ACTIVE',
              submitted_by_student: false,
              submitted_at: new Date().toISOString(),
              created_by: session?.user.id ?? null,
              updated_by: session?.user.id ?? null,
            })
          }

          const uniqueRows = Array.from(payloadMap.values())
          const chunkSize = 400
          for (let i = 0; i < uniqueRows.length; i += chunkSize) {
            const { error } = await supabase
              .from('academic_course_registrations')
              .upsert(uniqueRows.slice(i, i + chunkSize), {
                onConflict: 'institution_id,academic_year,term,student_id,course_id',
              })
            if (error) throw error
          }
          setErrorMsg(null)
          setNotice(
            `OE / PE / Elective CSV sync complete: ${uniqueRows.length} course rows saved` +
              (skipped ? ` · ${skipped} unmatched skipped` : '') +
              (paritySkipped ? ` · ${paritySkipped} term-parity mismatch skipped` : '') +
              '.'
          )
          queryClient.invalidateQueries({ queryKey: ['term_academic_course_regs', institutionId, cleanAy, activeTerm] })
          queryClient.refetchQueries({ queryKey: ['term_academic_course_regs', institutionId, cleanAy, activeTerm] })
        } catch (err) {
          setErrorMsg(extractErrorMessage(err, 'Bulk OE/PE CSV import failed'))
        }
      },
    })
  }

  const handleBulkSpecializationCsv = (file: File) => {
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (parsed) => {
        try {
          const parsedRows = parseSpecializationCsvRecords(parsed.data)
          if (parsedRows.length === 0) {
            throw new Error(
              'No valid rows found. Required columns: usn, primary_specialization (optional: secondary_specialization).'
            )
          }

          const { data: allSpecs, error: spErr } = await supabase
            .from('program_specializations')
            .select('id, program_id, code, name')
            .eq('institution_id', institutionId)
            .eq('is_active', true)
          if (spErr) throw spErr

          const specsByProgram = new Map<string, Array<{ id: string; code: string; name: string }>>()
          for (const sp of allSpecs ?? []) {
            const pid = sp.program_id as string
            const list = specsByProgram.get(pid) ?? []
            list.push({ id: sp.id as string, code: sp.code as string, name: sp.name as string })
            specsByProgram.set(pid, list)
          }

          let updated = 0
          let unmatchedStudent = 0
          let unmatchedSpec = 0

          for (const rec of parsedRows) {
            const stu = studentByLookup.get(rec.usn)
            if (!stu || !stu.program_id || !stu.enrollment_id) {
              unmatchedStudent += 1
              continue
            }
            const progSpecs = specsByProgram.get(stu.program_id) ?? []
            const primaryId = resolveSpecializationId(rec.primary_spec, progSpecs)
            if (!primaryId) {
              unmatchedSpec += 1
              continue
            }
            const secondaryId = rec.secondary_spec
              ? resolveSpecializationId(rec.secondary_spec, progSpecs)
              : null

            const { error: uErr } = await supabase
              .from('student_enrollments')
              .update({
                program_specialization_id: primaryId,
                secondary_specialization_id: secondaryId && secondaryId !== primaryId ? secondaryId : null,
                updated_by: session?.user.id ?? null,
              })
              .eq('id', stu.enrollment_id)
              .eq('institution_id', institutionId)
            if (uErr) throw uErr
            updated += 1
          }

          setErrorMsg(null)
          setNotice(
            `MBA / MCA Specialization CSV sync complete: updated ${updated} student(s)` +
              (unmatchedStudent ? ` · ${unmatchedStudent} USN unmatched` : '') +
              (unmatchedSpec ? ` · ${unmatchedSpec} specialization code/name not found` : '') +
              '. You can now click "Auto-Register Pending Core" to bulk-register their Core + Specialization subjects.'
          )
          queryClient.invalidateQueries({ queryKey: ['front_office_students', institutionId] })
          queryClient.invalidateQueries({ queryKey: ['elective_cohort', institutionId] })
        } catch (err) {
          setErrorMsg(extractErrorMessage(err, 'Bulk Specialization CSV import failed'))
        }
      },
    })
  }

  const downloadSpecTemplateCsv = async () => {
    const sampleUsns = trackerCohort.slice(0, 2).map((r) => r.student.registration_number)
    let specCodes: string[] = []
    if (selectedProgramId) {
      const { data } = await supabase
        .from('program_specializations')
        .select('code')
        .eq('institution_id', institutionId)
        .eq('program_id', selectedProgramId)
        .eq('is_active', true)
      specCodes = (data ?? []).map((r) => String(r.code ?? '')).filter((c) => c && c.toUpperCase() !== 'GENERAL')
    }
    const csv = buildSpecializationTemplateCsv(sampleUsns, specCodes)
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `MBA_MCA_Specializations_Template_${filterBranch || 'ALL'}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const downloadElectiveTemplateCsv = () => {
    const sampleUsns = trackerCohort.slice(0, 2).map((r) => r.student.registration_number)
    const csv = buildElectiveTemplateCsv(sampleUsns)
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `OE_PE_Electives_Template_${filterBranch || 'ALL'}_${activeAcademicYear}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const saveSpecialCycleMutation = useMutation({
    mutationFn: async () => {
      if (!activeSpecialCycle) throw new Error('Select a Target Exam Cycle for this Summer / ODE application.')
      if (!activeStudent || !activeStudent.program_id) throw new Error('Select a valid student first.')
      if (!['ACTIVE', 'DETAINED'].includes(activeStudent.enrollment_status)) {
        throw new Error(`Registration Blocked: ${activeStudent.registration_number} is marked ${activeStudent.enrollment_status}.`)
      }
      if (
        activeSpecialCycle.program_level &&
        activeSpecialCycle.program_level !== 'ALL' &&
        activeSpecialCycle.program_level.toUpperCase() !== activeStudent.program_level.toUpperCase()
      ) {
        throw new Error(
          `Cycle Program Mismatch: Student is ${activeStudent.program_level}, but cycle ${activeSpecialCycle.code} is restricted to ${activeSpecialCycle.program_level}.`
        )
      }

      const chosen = failedCandidates.filter((c) => selectedFailedIds.includes(c.course_id))
      if (chosen.length === 0) throw new Error('Select at least one eligible failed course.')

      let appFee = 0
      let gradeCardFee = 0
      let subjectFeeTotal = 0
      let totalFee = 0
      let perCourseFees: number[] = []

      if (mode === 'SUMMER') {
        const rule1Credits = chosen.filter((c) => c.summerRule === 'RULE_1').reduce((s, c) => s + c.credits, 0)
        const maxCredits = allowCreditOverride && canApproveCreditOverride ? 15 : 14
        if (rule1Credits > maxCredits) {
          throw new Error(`Rule 1 credit cap exceeded (${rule1Credits} credits selected; max ${maxCredits}).`)
        }
        const sumB = computeSummerFeeBreakdown(chosen)
        appFee = sumB.baseFee
        subjectFeeTotal = sumB.subjectFeeTotal
        totalFee = sumB.total
        perCourseFees = sumB.perItemFees
      } else {
        const odeItems = chosen.map((c) => ({
          attemptNum: odeAttemptChoice[c.course_id] ?? (c.priorOdeAttempts >= 1 ? 2 : 1),
        }))
        const odeB = computeOdeFeeBreakdown(odeItems)
        appFee = odeB.appFee
        gradeCardFee = odeB.gradeCardFee
        subjectFeeTotal = odeB.subjectFeeTotal
        totalFee = odeB.total
        perCourseFees = odeItems.map((i) => (i.attemptNum <= 1 ? 6000 : 3000))
      }

      const { data: regRow, error: regErr } = await supabase
        .from('exam_registrations')
        .upsert(
          {
            institution_id: institutionId,
            exam_cycle_id: activeSpecialCycle.id,
            student_id: activeStudent.id,
            program_id: activeStudent.program_id,
            academic_period_id: activeStudent.current_period_id,
            registration_type: mode === 'SUMMER' ? 'SUMMER' : 'ODE',
            status: 'SUBMITTED',
            payment_status: utrRef.trim() ? 'PAID' : 'PENDING',
            payment_reference: utrRef.trim().toUpperCase() || null,
            application_fee: appFee,
            grade_card_fee: gradeCardFee,
            subject_fee_total: subjectFeeTotal,
            late_fee: 0,
            credit_override_approved: mode === 'SUMMER' && allowCreditOverride && canApproveCreditOverride,
            credit_override_by:
              mode === 'SUMMER' && allowCreditOverride && canApproveCreditOverride ? (session?.user.id ?? null) : null,
            credit_override_reason:
              mode === 'SUMMER' && allowCreditOverride && canApproveCreditOverride
                ? (overrideReason.trim() || 'Principal/HOD 15-Credit Override')
                : null,
            updated_by: session?.user.id ?? null,
          },
          { onConflict: 'exam_cycle_id,student_id' }
        )
        .select('id')
        .single()
      if (regErr) throw regErr

      const coursePayloads = chosen.map((c, idx) => {
        const att = mode === 'ODE' ? (odeAttemptChoice[c.course_id] ?? (c.priorOdeAttempts >= 1 ? 2 : 1)) : 1
        return {
          institution_id: institutionId,
          exam_cycle_id: activeSpecialCycle.id,
          registration_id: regRow.id as string,
          student_id: activeStudent.id,
          course_id: c.course_id,
          academic_period_id: activeStudent.current_period_id,
          attempt_number: att,
          registration_category: mode === 'SUMMER' ? 'SUMMER' : 'ODE',
          rule_category:
            mode === 'SUMMER' ? c.summerRuleLabel : att === 1 ? 'Attempt 1 (Rs 6000)' : 'Attempt 2+ (Rs 3000)',
          is_online_exempt: false,
          subject_fee: perCourseFees[idx] ?? 0,
          eligibility_status: 'ELIGIBLE',
          updated_by: session?.user.id ?? null,
        }
      })

      const { error: delErr } = await supabase.from('exam_registration_courses').delete().eq('registration_id', regRow.id)
      if (delErr) throw delErr
      const { error: insErr } = await supabase.from('exam_registration_courses').insert(coursePayloads)
      if (insErr) throw insErr

      return { count: chosen.length, totalFee, cycleCode: activeSpecialCycle.code }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(
        `Saved ${mode} application for ${activeStudent?.registration_number} (${res.count} courses · ₹${res.totalFee.toLocaleString('en-IN')}) directly to ${res.cycleCode}.`
      )
      queryClient.invalidateQueries({ queryKey: ['exam_registrations', institutionId, activeSpecialCycle?.id] })
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err, 'Failed to submit special cycle registration')),
  })

  const handleBulkPrintSubmitted = async () => {
    const submittedBatch = trackerCohort.filter((r) => r.submitted)
    if (submittedBatch.length === 0) {
      setErrorMsg('No submitted course registrations in this filter to print.')
      return
    }
    setPrintingBulk(true)
    setErrorMsg(null)
    try {
      await printOfficialCourseRegistrationForms({
        institutionId,
        institutionName: activeMembership?.institution.name,
        academicYear: activeAcademicYear,
        term: activeTerm,
        items: submittedBatch.map((item) => ({
          student: item.student,
          courses: item.courses.map((c) => ({
            course_code: c.course_code,
            course_title:
              catalogById.get(c.course_id)?.title ??
              catalogByCode.get(c.course_code.toUpperCase())?.title ??
              c.course_code,
            credits: Number(c.credits || 0),
            course_type: c.course_type,
          })),
        })),
        documentTitle: `Course_Registrations_${filterBranch}_Sem${filterSem}_${activeAcademicYear}_${activeTerm}`,
      })
    } finally {
      setPrintingBulk(false)
    }
  }

  const handleExportPendingCsv = () => {
    const pending = trackerCohort.filter((r) => !r.submitted)
    if (pending.length === 0) return
    const lines = [
      'USN,Student_Name,Branch,Level,Semester,Scheme,Category',
      ...pending.map(
        (r) =>
          `"${r.student.registration_number}","${r.student.full_name.replace(/"/g, '""')}","${r.student.program_code}","${r.student.program_level}",${r.student.current_sem},"${r.student.scheme_batch ?? ''}","${r.student.student_category}"`
      ),
    ]
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Pending_Course_Registrations_${filterBranch}_Sem${filterSem}_${activeAcademicYear}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const printSpecialCycleForm = async () => {
    if (!activeStudent) return
    const picked = failedCandidates.filter((c) => selectedFailedIds.includes(c.course_id))
    await printSpecialCycleApplicationForm({
      institutionId,
      institutionName: activeMembership?.institution.name,
      mode: mode === 'ODE' ? 'ODE' : 'SUMMER',
      activeAcademicYear,
      activeSpecialCycle,
      student: activeStudent,
      pickedCourses: picked,
      odeAttemptChoice,
      utrRef,
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-md border border-slate-300 bg-white p-0.5 text-xs">
          {(
            [
              { id: 'TRACKER', label: 'COE Windows & Compliance', icon: CalendarClock },
              { id: 'SINGLE', label: 'Single Student Desk', icon: BookOpen },
              { id: 'SUMMER', label: 'Summer Rules 1–3', icon: Sun },
              { id: 'ODE', label: 'On-Demand (ODE)', icon: Zap },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setMode(id)
                setNotice(null)
                setErrorMsg(null)
              }}
              className={cn(
                'inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-medium transition',
                mode === id ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {(mode === 'TRACKER' || mode === 'SINGLE') && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={activeAcademicYear}
              onChange={(e) => setActiveAcademicTerm(e.target.value, activeTerm)}
              className="w-24 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
              placeholder="YYYY-YY"
            />
            <select
              value={activeTerm}
              onChange={(e) => setActiveAcademicTerm(activeAcademicYear, e.target.value as 'ODD' | 'EVEN')}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
            >
              <option value="ODD">ODD Term</option>
              <option value="EVEN">EVEN Term</option>
            </select>
            {canManage && (
              <>
                <input
                  ref={specCsvInputRef}
                  type="file"
                  accept=".csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) handleBulkSpecializationCsv(f)
                    e.target.value = ''
                  }}
                />
                <input
                  ref={csvInputRef}
                  type="file"
                  accept=".csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) handleBulkPhase1Csv(f)
                    e.target.value = ''
                  }}
                />
                <div className="inline-flex items-center rounded-md border border-violet-300 bg-violet-50/70 overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => specCsvInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-violet-900 hover:bg-violet-100"
                    title="Upload MBA/MCA Specialization CSV (usn, primary_specialization, secondary_specialization)"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    MBA/MCA Spec CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => void downloadSpecTemplateCsv()}
                    className="border-l border-violet-200 px-2 py-1.5 text-violet-700 hover:bg-violet-100"
                    title="Download MBA/MCA Specialization CSV Template"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="inline-flex items-center rounded-md border border-indigo-300 bg-indigo-50/70 overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => csvInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-indigo-900 hover:bg-indigo-100"
                    title="Upload OE / PE / Elective CSV (usn, pe_course_code, oe_course_code OR usn, course_code, slot_type)"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    OE / PE CSV Upload
                  </button>
                  <button
                    type="button"
                    onClick={downloadElectiveTemplateCsv}
                    className="border-l border-indigo-200 px-2 py-1.5 text-indigo-700 hover:bg-indigo-100"
                    title="Download OE / PE CSV Template"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> {notice}
        </div>
      )}
      {(errorMsg || termRegsError) && (
        <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />{' '}
          {errorMsg || extractErrorMessage(termRegsError, 'Failed to read academic_course_registrations')}
        </div>
      )}

      {mode === 'TRACKER' && (
        <div className="space-y-4">
          <CourseRegWindowsPanel
            windows={windows}
            activeAcademicYear={activeAcademicYear}
            activeTerm={activeTerm}
            canTriggerWindows={canTriggerWindows}
            isCreating={createWindowMutation.isPending}
            onCreateWindow={(payload, onDone) => createWindowMutation.mutate({ payload, onDone })}
            onToggleWindow={(id, nextStatus) => toggleWindowStatusMutation.mutate({ id, nextStatus })}
          />
          <CourseRegTrackerPanel
            trackerStats={trackerStats}
            excludedNonActiveCounts={excludedNonActiveCounts}
            branches={branches}
            filterLevel={filterLevel}
            filterBranch={filterBranch}
            filterSem={filterSem}
            filterStatus={filterStatus}
            onFilterLevelChange={setFilterLevel}
            onFilterBranchChange={setFilterBranch}
            onFilterSemChange={setFilterSem}
            onFilterStatusChange={setFilterStatus}
            canManage={canManage}
            isAutoRegistering={autoRegisterPureCoreMutation.isPending}
            onAutoRegisterCore={() => autoRegisterPureCoreMutation.mutate()}
            printingBulk={printingBulk}
            onBulkPrint={handleBulkPrintSubmitted}
            onExportPendingCsv={handleExportPendingCsv}
            loadingRegs={loadingRegs}
            visibleTrackerRows={visibleTrackerRows}
            onPrintSingleRow={(row) =>
              printOfficialCourseRegistrationForms({
                institutionId,
                institutionName: activeMembership?.institution.name,
                academicYear: activeAcademicYear,
                term: activeTerm,
                items: [
                  {
                    student: row.student,
                    courses: row.courses.map((c) => ({
                      course_code: c.course_code,
                      course_title: catalogById.get(c.course_id)?.title ?? c.course_code,
                      credits: Number(c.credits || 0),
                      course_type: c.course_type,
                    })),
                  },
                ],
              })
            }
            onOpenSingleStudent={(row) => {
              setTargetId(row.student.registration_number)
              setEditDeskOverride(!row.submitted)
              setPickedPeId('')
              setPickedOeId('')
              setMode('SINGLE')
            }}
          />
        </div>
      )}

      {mode === 'SINGLE' && (
        <SingleStudentRegPanel
          targetId={targetId}
          onTargetIdChange={(val) => {
            setTargetId(val)
            setEditDeskOverride(false)
            setPickedPeId('')
            setPickedOeId('')
          }}
          activeStudent={activeStudent}
          singleCtx={singleCtx}
          activeAcademicYear={activeAcademicYear}
          activeTerm={activeTerm}
          canManage={canManage}
          editDeskOverride={editDeskOverride}
          onSetEditDeskOverride={setEditDeskOverride}
          pickedSpec1Id={pickedSpec1Id}
          pickedSpec2Id={pickedSpec2Id}
          pickedPeId={pickedPeId}
          pickedOeId={pickedOeId}
          onPickedSpec1Change={setPickedSpec1Id}
          onPickedSpec2Change={setPickedSpec2Id}
          onPickedPeChange={setPickedPeId}
          onPickedOeChange={setPickedOeId}
          isSaving={saveSingleDeskMutation.isPending}
          onSave={() => saveSingleDeskMutation.mutate()}
          onPrintSubmitted={() => {
            if (!activeStudent || !singleCtx) return
            printOfficialCourseRegistrationForms({
              institutionId,
              institutionName: activeMembership?.institution.name,
              academicYear: activeAcademicYear,
              term: activeTerm,
              items: [{ student: activeStudent, courses: singleCtx.submitted_courses }],
            })
          }}
        />
      )}

      {(mode === 'SUMMER' || mode === 'ODE') && (
        <SpecialCycleRegPanel
          mode={mode}
          targetId={targetId}
          onTargetIdChange={(val) => {
            setTargetId(val)
            setSelectedFailedIds([])
          }}
          examCycles={examCycles}
          activeSpecialCycle={activeSpecialCycle}
          onSelectSpecialCycle={setSelectedSpecialCycleId}
          activeStudent={activeStudent}
          failedCandidates={failedCandidates}
          selectedFailedIds={selectedFailedIds}
          onToggleFailedCourse={(courseId) =>
            setSelectedFailedIds((prev) =>
              prev.includes(courseId) ? prev.filter((x) => x !== courseId) : [...prev, courseId]
            )
          }
          odeAttemptChoice={odeAttemptChoice}
          onChangeOdeAttempt={(courseId, attempt) =>
            setOdeAttemptChoice((prev) => ({ ...prev, [courseId]: attempt }))
          }
          canApproveCreditOverride={canApproveCreditOverride}
          allowCreditOverride={allowCreditOverride}
          onAllowCreditOverrideChange={setAllowCreditOverride}
          overrideReason={overrideReason}
          onOverrideReasonChange={setOverrideReason}
          utrRef={utrRef}
          onUtrRefChange={setUtrRef}
          canManage={canManage}
          isSubmitting={saveSpecialCycleMutation.isPending}
          onSubmit={() => saveSpecialCycleMutation.mutate()}
          onPrintForm={printSpecialCycleForm}
        />
      )}
    </div>
  )
}
