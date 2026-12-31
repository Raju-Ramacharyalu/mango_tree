import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Papa from 'papaparse'
import { Award, CheckCircle2, ClipboardEdit, Sparkles, Trophy } from 'lucide-react'
import { supabase, fetchAllRows } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import type {
  CourseResultStatus,
  ExamCourseResultItem,
  ExamCycle,
  ExamSemesterResultItem,
  GradeScaleItemRow,
  ProgramLevel,
  SemesterResultStatus,
} from '@/types/exams'
import { evaluateCourseGrade, normalizeCourseCode } from './bundleEngine'
import { RankAndLedgerPanel } from './RankAndLedgerPanel'
import { compareVtuCourseCodes, type CycleCgpaMap } from './masterLedgerExcel'
import { cn } from '@/utils/cn'
import { buildSemesterResultRollups, downloadCsv, unwrap } from './results-proc/sgpaRollup'
import { printProvisionalGradeCards } from './results-proc/gradeCardPrint'
import { ResultsControlBar } from './results-proc/ResultsControlBar'
import { CourseLedgerTable } from './results-proc/CourseLedgerTable'
import { fetchPriorCieLookupMaps, resolvePriorCieMarks } from './results-proc/cieLookupHelpers'
import { downloadCieTemplateExcel, extractMarksRecordFields, parseExcelMarksRecords } from './results-proc/cieImportHelpers'
import { SemesterResultsTable } from './results-proc/SemesterResultsTable'
import { OmrEvaluatorPanel } from './OmrEvaluatorPanel'

interface Props {
  institutionId: string
  institutionName: string
  cycle: ExamCycle | null
  canEnterCie: boolean
  canPublish: boolean
}



export function ResultsProcessingTab({
  institutionId,
  institutionName,
  cycle,
  canEnterCie,
  canPublish,
}: Props) {
  const queryClient = useQueryClient()
  const { session, platformRoles, memberships, activeInstitutionId } = useAppStore()
  const activeMembership = memberships.find((m) => m.institution_id === activeInstitutionId)
  const isPrincipalOrAdmin =
    platformRoles.some((r) => r === 'SUPER_ADMIN' || r === 'PLATFORM_ADMIN') ||
    (activeMembership?.roles ?? []).some((r) => r === 'INSTITUTION_ADMIN' || r === 'PRINCIPAL_DIRECTOR')
  const cieCsvRef = useRef<HTMLInputElement | null>(null)

  const [subTab, setSubTab] = useState<'LEDGER' | 'SEMESTER' | 'RANK_LEDGER' | 'OMR_EVAL'>('LEDGER')
  const [programFilter, setProgramFilter] = useState('ALL')
  const [courseFilter, setCourseFilter] = useState('ALL')
  const [searchQuery, setSearchQuery] = useState('')
  const [minCiePct, setMinCiePct] = useState('40')
  const [minSeePct, setMinSeePct] = useState('35')
  const [minTotalPct, setMinTotalPct] = useState('40')
  const [notice, setNotice] = useState<string | null>(null)
  const [isExportingCieTemplate, setIsExportingCieTemplate] = useState(false)

  const { data: gradeScaleItems = [] } = useQuery<GradeScaleItemRow[]>({
    queryKey: ['exam_grade_scale_items', institutionId],
    queryFn: async () => {
      const { data: scales } = await supabase
        .from('grading_scales')
        .select('id')
        .eq('institution_id', institutionId)
        .eq('is_active', true)
        .order('is_default', { ascending: false })
        .limit(1)

      if (!scales || scales.length === 0) return []
      const { data: items, error } = await supabase
        .from('grade_scale_items')
        .select('grade_code, description, grade_point, min_percentage, max_percentage, is_pass, sort_order')
        .eq('grading_scale_id', scales[0].id)
        .order('sort_order', { ascending: true })
      if (error) throw error
      return (items ?? []).map((i) => ({
        grade_code: i.grade_code as string,
        description: i.description as string,
        grade_point: Number(i.grade_point ?? 0),
        min_percentage: i.min_percentage !== null ? Number(i.min_percentage) : null,
        max_percentage: i.max_percentage !== null ? Number(i.max_percentage) : null,
        is_pass: Boolean(i.is_pass),
        sort_order: Number(i.sort_order ?? 100),
      }))
    },
  })

  const {
    data: courseResults = [],
    isLoading: loadingLedger,
    error: courseLedgerError,
  } = useQuery<ExamCourseResultItem[]>({
    queryKey: ['exam_course_results', institutionId, cycle?.id],
    enabled: Boolean(cycle?.id),
    queryFn: async () => {
      const data = await fetchAllRows<Record<string, unknown>>((from, to) =>
        supabase
          .from('exam_course_results')
          .select(`
            id, institution_id, exam_cycle_id, registration_id, registration_course_id,
            student_id, course_id, program_id, effective_course_code, credits, is_online_exempt,
            cie_marks, cie_max_marks, see_marks, see_max_marks, total_marks, max_total_marks,
            percentage, grade_code, grade_point, result_status, source_bundle_id, is_published, remarks,
            students (registration_number, full_name),
            course_catalog (course_code, title),
            programs (code, program_level),
            exam_registrations (academic_periods (name))
          `)
          .eq('institution_id', institutionId)
          .eq('exam_cycle_id', cycle!.id)
          .order('effective_course_code', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
      )

      return (data ?? [])
        .map((row) => {
          const stu = unwrap(
            row.students as
              | { registration_number: string; full_name: string }
              | { registration_number: string; full_name: string }[]
              | null
          )
          const cc = unwrap(
            row.course_catalog as
              | { course_code: string; title: string }
              | { course_code: string; title: string }[]
              | null
          )
          const prog = unwrap(
            row.programs as
              | { code: string; program_level: ProgramLevel }
              | { code: string; program_level: ProgramLevel }[]
              | null
          )
          const er = unwrap(row.exam_registrations as Record<string, unknown> | Record<string, unknown>[] | null)
          const per = er ? unwrap(er.academic_periods as { name: string } | { name: string }[] | null) : null
          return {
            id: row.id as string,
            institution_id: row.institution_id as string,
            exam_cycle_id: row.exam_cycle_id as string,
            registration_id: row.registration_id as string,
            registration_course_id: row.registration_course_id as string,
            student_id: row.student_id as string,
            student_reg_no: stu?.registration_number ?? '—',
            student_name: stu?.full_name ?? '—',
            course_id: row.course_id as string,
            course_code: cc?.course_code ?? (row.effective_course_code as string),
            course_title: cc?.title ?? '—',
            effective_course_code: row.effective_course_code as string,
            program_id: row.program_id as string,
            program_code: prog?.code ?? '—',
            program_level: prog?.program_level ?? 'UG',
            period_name: per?.name ?? null,
            credits: Number(row.credits ?? 3),
            is_online_exempt: Boolean(row.is_online_exempt),
            cie_marks: row.cie_marks !== null ? Number(row.cie_marks) : null,
            cie_max_marks: Number(row.cie_max_marks ?? 50),
            see_marks: row.see_marks !== null ? Number(row.see_marks) : null,
            see_max_marks: Number(row.see_max_marks ?? 50),
            total_marks: row.total_marks !== null ? Number(row.total_marks) : null,
            max_total_marks: Number(row.max_total_marks ?? 100),
            percentage: row.percentage !== null ? Number(row.percentage) : null,
            grade_code: (row.grade_code as string | null) ?? null,
            grade_point: row.grade_point !== null ? Number(row.grade_point) : null,
            result_status: row.result_status as CourseResultStatus,
            source_bundle_id: (row.source_bundle_id as string | null) ?? null,
            is_published: Boolean(row.is_published),
            remarks: (row.remarks as string | null) ?? null,
          }
        })
        .sort(
          (a, b) =>
            a.student_reg_no.localeCompare(b.student_reg_no, undefined, { numeric: true }) ||
            compareVtuCourseCodes(a.effective_course_code, b.effective_course_code)
        )
    },
  })

  const { data: semesterResults = [] } = useQuery<ExamSemesterResultItem[]>({
    queryKey: ['exam_semester_results', institutionId, cycle?.id],
    enabled: Boolean(cycle?.id),
    queryFn: async () => {
      const data = await fetchAllRows<Record<string, unknown>>((from, to) =>
        supabase
          .from('exam_semester_results')
          .select(`
            *,
            students (registration_number, full_name),
            programs (code, name, program_level),
            academic_periods (name)
          `)
          .eq('institution_id', institutionId)
          .eq('exam_cycle_id', cycle!.id)
          .order('id', { ascending: true })
          .range(from, to)
      )

      return (data ?? [])
        .map((row) => {
          const stu = unwrap(
            row.students as
              | { registration_number: string; full_name: string }
              | { registration_number: string; full_name: string }[]
              | null
          )
          const prog = unwrap(
            row.programs as
              | { code: string; name: string; program_level: ProgramLevel }
              | { code: string; name: string; program_level: ProgramLevel }[]
              | null
          )
          const per = unwrap(row.academic_periods as { name: string } | { name: string }[] | null)
          return {
            id: row.id as string,
            institution_id: row.institution_id as string,
            exam_cycle_id: row.exam_cycle_id as string,
            registration_id: row.registration_id as string,
            student_id: row.student_id as string,
            student_reg_no: stu?.registration_number ?? '—',
            student_name: stu?.full_name ?? '—',
            program_id: row.program_id as string,
            program_code: prog?.code ?? '—',
            program_name: prog?.name ?? '—',
            program_level: prog?.program_level ?? 'UG',
            academic_period_id: (row.academic_period_id as string | null) ?? null,
            period_name: per?.name ?? null,
            total_courses: Number(row.total_courses ?? 0),
            passed_courses: Number(row.passed_courses ?? 0),
            failed_courses: Number(row.failed_courses ?? 0),
            credits_registered: Number(row.credits_registered ?? 0),
            credits_earned: Number(row.credits_earned ?? 0),
            total_grade_points: Number(row.total_grade_points ?? 0),
            sgpa: Number(row.sgpa ?? 0),
            overall_status: row.overall_status as SemesterResultStatus,
            is_withheld: Boolean(row.is_withheld),
            withheld_reason: (row.withheld_reason as string | null) ?? null,
            pre_withhold_status: (row.pre_withhold_status as string | null) ?? null,
            is_published: Boolean(row.is_published),
            published_at: (row.published_at as string | null) ?? null,
          }
        })
        .sort((a, b) => a.student_reg_no.localeCompare(b.student_reg_no, undefined, { numeric: true }))
    },
  })

  const { data: cycleCgpaMap = {} } = useQuery<CycleCgpaMap>({
    queryKey: ['exam_cycle_vtu_cgpa_map', institutionId, cycle?.id],
    enabled: Boolean(cycle?.id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_cycle_vtu_cgpa_map', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle!.id,
      })
      if (error) throw error
      return (data ?? {}) as CycleCgpaMap
    },
  })

  const syncLedgerMutation = useMutation({
    mutationFn: async () => {
      if (!cycle) throw new Error('Select an exam cycle first.')
      const [regCoursesData, seatsData, existingData] = await Promise.all([
        fetchAllRows<Record<string, unknown>>((from, to) =>
          supabase
            .from('exam_registration_courses')
            .select(`
              id, registration_id, student_id, course_id, is_online_exempt,
              course_catalog (course_code, default_credits, course_categories (default_max_cie, default_max_see)),
              exam_registrations!inner (status, program_id)
            `)
            .eq('institution_id', institutionId)
            .eq('exam_cycle_id', cycle.id)
            .order('id', { ascending: true })
            .range(from, to)
        ),
        fetchAllRows<Record<string, unknown>>((from, to) =>
          supabase
            .from('exam_seat_allotments')
            .select('registration_course_id, effective_course_code, attendance_status')
            .eq('institution_id', institutionId)
            .eq('exam_cycle_id', cycle.id)
            .order('id', { ascending: true })
            .range(from, to)
        ),
        fetchAllRows<Record<string, unknown>>((from, to) =>
          supabase
            .from('exam_course_results')
            .select('id, registration_course_id, student_id, course_id, effective_course_code, cie_marks, cie_max_marks, is_online_exempt, is_published')
            .eq('exam_cycle_id', cycle.id)
            .order('id', { ascending: true })
            .range(from, to)
        ),
      ])

      const allStudentIds = Array.from(
        new Set([
          ...(regCoursesData ?? []).map((r) => String(r.student_id ?? '')),
          ...(existingData ?? []).map((r) => String(r.student_id ?? '')),
        ].filter(Boolean))
      )
      const priorMaps = await fetchPriorCieLookupMaps({
        institutionId,
        excludeCycleId: cycle.id,
        studentIds: allStudentIds,
      })

      const seatMap = new Map<string, { effectiveCode: string; status: string }>()
      for (const s of seatsData ?? []) {
        seatMap.set(s.registration_course_id as string, {
          effectiveCode: s.effective_course_code as string,
          status: s.attendance_status as string,
        })
      }
      const existingByRcId = new Map((existingData ?? []).map((r) => [r.registration_course_id as string, r]))

      const toInsert: Array<Record<string, unknown>> = []
      let cieBackfilled = 0

      for (const rc of regCoursesData ?? []) {
        const er = unwrap(rc.exam_registrations as Record<string, unknown> | Record<string, unknown>[] | null)
        if (!er || er.status !== 'APPROVED') continue
        if (existingByRcId.has(rc.id as string)) continue

        const cc = unwrap(rc.course_catalog as Record<string, unknown> | Record<string, unknown>[] | null)
        const cat = cc
          ? unwrap(
              cc.course_categories as
                | { default_max_cie: number; default_max_see: number }
                | { default_max_cie: number; default_max_see: number }[]
                | null
            )
          : null
        const seat = seatMap.get(rc.id as string)
        const isOnline = Boolean(rc.is_online_exempt)
        const cieMax = isOnline ? 0 : Number(cat?.default_max_cie ?? 50)
        const seeMax = isOnline ? 0 : Number(cat?.default_max_see ?? 50)
        const effCode = normalizeCourseCode(seat?.effectiveCode ?? String(cc?.course_code ?? ''))

        const pulledCie = isOnline
          ? 0
          : resolvePriorCieMarks({
              studentId: String(rc.student_id ?? ''),
              courseId: String(rc.course_id ?? ''),
              courseCode: effCode,
              targetCieMax: cieMax,
              maps: priorMaps,
            })
        if (!isOnline && pulledCie !== null) cieBackfilled += 1

        let initStatus: CourseResultStatus = 'PENDING'
        if (isOnline) initStatus = 'EXEMPT'
        else if (seat?.status === 'ABSENT') initStatus = 'ABSENT'
        else if (seat?.status === 'MALPRACTICE') initStatus = 'MALPRACTICE'

        toInsert.push({
          institution_id: institutionId,
          exam_cycle_id: cycle.id,
          registration_id: rc.registration_id as string,
          registration_course_id: rc.id as string,
          student_id: rc.student_id as string,
          course_id: rc.course_id as string,
          program_id: er.program_id as string,
          effective_course_code: effCode,
          credits: Number(cc?.default_credits ?? 3),
          is_online_exempt: isOnline,
          cie_marks: pulledCie,
          cie_max_marks: cieMax,
          see_max_marks: seeMax,
          max_total_marks: Math.max(1, cieMax + seeMax),
          result_status: initStatus,
          created_by: session?.user.id ?? null,
          updated_by: session?.user.id ?? null,
        })
      }

      const chunkSize = 400
      for (let i = 0; i < toInsert.length; i += chunkSize) {
        const { error } = await supabase
          .from('exam_course_results')
          .upsert(toInsert.slice(i, i + chunkSize), { onConflict: 'exam_cycle_id,registration_course_id' })
        if (error) throw error
      }

      for (const ex of existingData ?? []) {
        if (ex.is_online_exempt || ex.is_published || ex.cie_marks !== null) continue
        const pulled = resolvePriorCieMarks({
          studentId: String(ex.student_id ?? ''),
          courseId: String(ex.course_id ?? ''),
          courseCode: String(ex.effective_course_code ?? ''),
          targetCieMax: Number(ex.cie_max_marks ?? 50),
          maps: priorMaps,
        })
        if (pulled === null) continue
        const { error } = await supabase
          .from('exam_course_results')
          .update({ cie_marks: pulled, updated_by: session?.user.id ?? null })
          .eq('id', ex.id as string)
        if (error) throw error
        cieBackfilled += 1
      }

      return { inserted: toInsert.length, cieBackfilled }
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['exam_course_results', institutionId, cycle?.id] })
      setNotice(
        `Synced ${res.inserted} new registration row(s) and auto-pulled prior DB CIE for ${res.cieBackfilled} course row(s).`
      )
    },
    onError: (err) => {
      setNotice(err instanceof Error ? err.message : 'Failed to sync marks ledger')
    },
  })

  const pullPriorCieMutation = useMutation({
    mutationFn: async (overwriteExisting: boolean) => {
      if (!cycle) throw new Error('Select an exam cycle first.')
      const eligible = courseResults.filter(
        (r) => !r.is_online_exempt && !r.is_published && (overwriteExisting || r.cie_marks === null)
      )
      if (eligible.length === 0) {
        return { updated: 0, missing: 0, overwriteExisting }
      }
      const maps = await fetchPriorCieLookupMaps({
        institutionId,
        excludeCycleId: cycle.id,
        studentIds: eligible.map((r) => r.student_id),
      })

      let updated = 0
      let missing = 0
      for (const row of eligible) {
        const pulled = resolvePriorCieMarks({
          studentId: row.student_id,
          courseId: row.course_id,
          courseCode: row.effective_course_code,
          targetCieMax: row.cie_max_marks,
          maps,
        })
        if (pulled === null) {
          missing += 1
          continue
        }
        if (row.cie_marks === pulled) continue
        const { error } = await supabase
          .from('exam_course_results')
          .update({ cie_marks: pulled, updated_by: session?.user.id ?? null })
          .eq('id', row.id)
        if (error) throw error
        updated += 1
      }
      return { updated, missing, overwriteExisting }
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['exam_course_results', institutionId, cycle?.id] })
      setNotice(
        res.overwriteExisting
          ? `Overrode CIE from DB for ${res.updated} course row(s) (${res.missing} had no prior DB CIE — edit inline or upload CSV/XLSX).`
          : `Pulled prior DB CIE into ${res.updated} blank course row(s) (${res.missing} had no prior DB CIE — edit inline or upload CSV/XLSX).`
      )
    },
    onError: (err) => {
      setNotice(err instanceof Error ? err.message : 'Failed to pull prior CIE from DB')
    },
  })

  const updateMarkCellMutation = useMutation({
    mutationFn: async (patch: { id: string; cie_marks?: number | null; see_marks?: number | null }) => {
      const updateObj: Record<string, unknown> = { updated_by: session?.user.id ?? null }
      if (patch.cie_marks !== undefined) updateObj.cie_marks = patch.cie_marks
      if (patch.see_marks !== undefined) updateObj.see_marks = patch.see_marks
      const { error } = await supabase.from('exam_course_results').update(updateObj).eq('id', patch.id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_course_results', institutionId, cycle?.id] })
    },
  })

  const computeGradesMutation = useMutation({
    mutationFn: async () => {
      if (!cycle) throw new Error('Select an exam cycle first.')
      if (courseResults.length === 0) throw new Error('No course result rows to process.')

      const cieMin = Number(minCiePct) || 40
      const seeMin = Number(minSeePct) || 35
      const totMin = Number(minTotalPct) || 40

      const evaluatedCourseUpdates = courseResults.map((row) => ({
        row,
        evalOut: evaluateCourseGrade({
          is_online_exempt: row.is_online_exempt,
          current_status: row.result_status,
          credits: row.credits,
          cie_marks: row.cie_marks,
          cie_max_marks: row.cie_max_marks,
          see_marks: row.see_marks,
          see_max_marks: row.see_max_marks,
          min_cie_percent: cieMin,
          min_see_percent: seeMin,
          min_total_percent: totMin,
          scaleItems: gradeScaleItems,
        }),
      }))

      const coursePayloads = evaluatedCourseUpdates.map(({ row, evalOut }) => ({
        id: row.id,
        institution_id: row.institution_id,
        exam_cycle_id: row.exam_cycle_id,
        registration_id: row.registration_id,
        registration_course_id: row.registration_course_id,
        student_id: row.student_id,
        course_id: row.course_id,
        program_id: row.program_id,
        effective_course_code: row.effective_course_code,
        credits: row.credits,
        is_online_exempt: row.is_online_exempt,
        cie_marks: row.cie_marks,
        cie_max_marks: row.cie_max_marks,
        see_marks: row.see_marks,
        see_max_marks: row.see_max_marks,
        total_marks: evalOut.total_marks,
        max_total_marks: evalOut.max_total_marks,
        percentage: evalOut.percentage,
        grade_code: evalOut.grade_code,
        grade_point: evalOut.grade_point,
        result_status: evalOut.result_status,
        updated_by: session?.user.id ?? null,
      }))

      const chunkSize = 400
      for (let i = 0; i < coursePayloads.length; i += chunkSize) {
        const { error } = await supabase
          .from('exam_course_results')
          .upsert(coursePayloads.slice(i, i + chunkSize), { onConflict: 'exam_cycle_id,registration_course_id' })
        if (error) throw error
      }

      const regs = await fetchAllRows<{ id: string; academic_period_id: string | null }>((from, to) =>
        supabase
          .from('exam_registrations')
          .select('id, academic_period_id')
          .eq('exam_cycle_id', cycle.id)
          .order('id', { ascending: true })
          .range(from, to)
      )
      const regPeriodMap = new Map(
        (regs ?? []).map((r) => [r.id as string, (r.academic_period_id as string | null) ?? null])
      )

      const semPayloads = buildSemesterResultRollups({
        institutionId,
        cycle,
        evaluatedCourseUpdates,
        regPeriodMap,
        updatedBy: session?.user.id ?? null,
      })

      for (let i = 0; i < semPayloads.length; i += chunkSize) {
        const { error } = await supabase
          .from('exam_semester_results')
          .upsert(semPayloads.slice(i, i + chunkSize), { onConflict: 'exam_cycle_id,student_id' })
        if (error) throw error
      }

      return { coursesProcessed: coursePayloads.length, studentsProcessed: semPayloads.length }
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['exam_course_results', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_semester_results', institutionId, cycle?.id] })
      setNotice(
        `Processed grades for ${res.coursesProcessed} course entries and computed SGPA for ${res.studentsProcessed} students.`
      )
    },
    onError: (err) => {
      setNotice(err instanceof Error ? err.message : 'Result computation failed')
    },
  })

  const submitApprovalMutation = useMutation({
    mutationFn: async () => {
      if (!cycle) throw new Error('No active cycle.')
      const remarks = window.prompt(
        `Optional submission note for Principal approval (${cycle.code}):`,
        'All bundles decoded, moderation & SGPA verified by COE'
      )
      if (remarks === null) return null
      const { data, error } = await supabase.rpc('submit_results_for_approval', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle.id,
        p_remarks: remarks,
        p_ignore_pending_third_val: false,
      })
      if (error) throw error
      return data as { total_students: number; withheld_students: number }
    },
    onSuccess: (res) => {
      if (!res) return
      queryClient.invalidateQueries({ queryKey: ['exam_cycles', institutionId] })
      setNotice(
        `Submitted ${cycle?.code} (${res.total_students} students, ${res.withheld_students} withheld) to Principal for final publication sign-off.`
      )
    },
    onError: (err) => setNotice(err instanceof Error ? err.message : 'Submission failed'),
  })

  const approvePublishMutation = useMutation({
    mutationFn: async () => {
      if (!cycle) throw new Error('No active cycle.')
      const remarks = window.prompt(
        `Principal Approval Note to publish ${cycle.code} results:`,
        'Approved for publication'
      )
      if (remarks === null) return null
      const { data, error } = await supabase.rpc('approve_and_publish_cycle_results', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle.id,
        p_remarks: remarks,
      })
      if (error) throw error
      return data as { published_students: number; withheld_students: number }
    },
    onSuccess: (res) => {
      if (!res) return
      queryClient.invalidateQueries({ queryKey: ['exam_cycles', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['exam_course_results', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_semester_results', institutionId, cycle?.id] })
      setNotice(
        `APPROVED & PUBLISHED ${cycle?.code}: ${res.published_students} student results live (${res.withheld_students} withheld kept masked).`
      )
    },
    onError: (err) => setNotice(err instanceof Error ? err.message : 'Approval failed'),
  })

  const returnToDraftMutation = useMutation({
    mutationFn: async () => {
      if (!cycle) throw new Error('No active cycle.')
      const reason = window.prompt(`Reason to return ${cycle.code} results to COE Draft:`, 'Reopened for corrections')
      if (reason === null) return null
      const { error } = await supabase.rpc('unpublish_or_return_cycle_results', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle.id,
        p_reason: reason,
      })
      if (error) throw error
      return true
    },
    onSuccess: (ok) => {
      if (!ok) return
      queryClient.invalidateQueries({ queryKey: ['exam_cycles', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['exam_course_results', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_semester_results', institutionId, cycle?.id] })
      setNotice(`Results for ${cycle?.code} returned to DRAFT (unpublished).`)
    },
    onError: (err) => setNotice(err instanceof Error ? err.message : 'Return to draft failed'),
  })

  const withholdStudentMutation = useMutation({
    mutationFn: async ({
      studentId,
      withhold,
      reason,
    }: {
      studentId: string
      withhold: boolean
      reason: string | null
    }) => {
      if (!cycle) throw new Error('No active cycle.')
      const { error } = await supabase.rpc('toggle_student_result_withhold', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle.id,
        p_student_id: studentId,
        p_withhold: withhold,
        p_reason: reason,
      })
      if (error) throw error
      return withhold
    },
    onSuccess: (withheld) => {
      queryClient.invalidateQueries({ queryKey: ['exam_semester_results', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_course_results', institutionId, cycle?.id] })
      setNotice(withheld ? 'Student result WITHHELD and masked from Student Portal.' : 'Student result RELEASED.')
    },
    onError: (err) => setNotice(err instanceof Error ? err.message : 'Withhold action failed'),
  })

  const applyImportedMarksRows = async (records: Array<Record<string, string>>) => {
    if (courseResults.length === 0) {
      setNotice('Marks ledger is empty — click "Sync Approved Registrations" first, then re-upload your CIE CSV/XLSX.')
      return
    }
    const byKey = new Map(
      courseResults.map((r) => [
        `${r.student_reg_no.trim().toUpperCase()}::${normalizeCourseCode(r.effective_course_code)}`,
        r,
      ])
    )
    let updated = 0
    let unmatched = 0
    let skippedPublished = 0

    for (const row of records) {
      const { usn, courseCode, cieStr, seeStr } = extractMarksRecordFields(row)
      if (!usn || !courseCode) continue
      const target = byKey.get(`${usn}::${courseCode}`)
      if (!target) {
        unmatched += 1
        continue
      }
      if (target.is_published) {
        skippedPublished += 1
        continue
      }

      const patch: Record<string, unknown> = { updated_by: session?.user.id ?? null }
      let changed = false
      if (cieStr !== '' && !Number.isNaN(Number(cieStr))) {
        patch.cie_marks = Math.min(target.cie_max_marks, Math.max(0, Number(cieStr)))
        changed = true
      }
      if (seeStr !== '' && !Number.isNaN(Number(seeStr))) {
        patch.see_marks = Math.min(target.see_max_marks, Math.max(0, Number(seeStr)))
        changed = true
      }
      if (!changed) continue
      const { error } = await supabase.from('exam_course_results').update(patch).eq('id', target.id)
      if (!error) updated += 1
    }
    queryClient.invalidateQueries({ queryKey: ['exam_course_results', institutionId, cycle?.id] })
    const extras: string[] = []
    if (unmatched > 0) extras.push(`${unmatched} row(s) had unmatched USN/Course_Code`)
    if (skippedPublished > 0) extras.push(`${skippedPublished} published row(s) locked`)
    setNotice(
      `Imported / overrode CIE & SEE marks for ${updated} course result row(s)${
        extras.length > 0 ? ` (${extras.join('; ')})` : ''
      }. Click "Compute Grades & SGPA" to recalculate totals.`
    )
  }

  const handleCieCsvImport = async (file: File) => {
    if (!cycle) return
    if (file.name.toLowerCase().endsWith('.xlsx')) {
      try {
        const records = await parseExcelMarksRecords(await file.arrayBuffer())
        await applyImportedMarksRows(records)
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Failed to parse Excel CIE/SEE sheet.')
      }
      return
    }
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (parsed) => {
        await applyImportedMarksRows(parsed.data)
      },
    })
  }

  const handleDownloadCieTemplate = async () => {
    if (!cycle || filteredLedger.length === 0) return
    setIsExportingCieTemplate(true)
    try {
      await downloadCieTemplateExcel({
        cycleCode: cycle.code,
        programFilter,
        courseFilter,
        rows: filteredLedger,
      })
    } finally {
      setIsExportingCieTemplate(false)
    }
  }

  const filterOptions = useMemo(() => {
    const progs = Array.from(new Set(courseResults.map((r) => r.program_code))).sort()
    const courses = Array.from(new Set(courseResults.map((r) => r.effective_course_code))).sort(compareVtuCourseCodes)
    return { progs, courses }
  }, [courseResults])

  const filteredLedger = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return courseResults.filter((r) => {
      if (programFilter !== 'ALL' && r.program_code !== programFilter) return false
      if (courseFilter !== 'ALL' && r.effective_course_code !== courseFilter) return false
      if (q) {
        const hay = `${r.student_reg_no} ${r.student_name} ${r.effective_course_code} ${r.program_code}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [courseResults, programFilter, courseFilter, searchQuery])

  const filteredSemester = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return semesterResults.filter((r) => {
      if (programFilter !== 'ALL' && r.program_code !== programFilter) return false
      if (q) {
        const hay = `${r.student_reg_no} ${r.student_name} ${r.program_code}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [semesterResults, programFilter, searchQuery])

  if (!cycle) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
        Select an Exam Cycle to manage CIE Marks, Decoded SEE Marks, and Result Processing.
      </div>
    )
  }

  const isPublished = semesterResults.some((r) => r.is_published)

  const handlePrintBatch = (batch: ExamSemesterResultItem[]) =>
    printProvisionalGradeCards({
      institutionId,
      institutionName,
      cycle,
      batch,
      courseResults,
      cycleCgpaMap,
    })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Marks Ledger &amp; Result Processing — {cycle.code}</h2>
          <p className="text-xs text-slate-500">
            Combine CIE + decoded SEE marks, compute institutional grades &amp; SGPA, export result CSVs, and print
            provisional grade cards.
          </p>
        </div>

        <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setSubTab('LEDGER')}
            className={cn(
              'inline-flex items-center gap-1 rounded px-3 py-1.5 font-medium',
              subTab === 'LEDGER' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            <ClipboardEdit className="h-3.5 w-3.5" />
            CIE / SEE Ledger ({courseResults.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('SEMESTER')}
            className={cn(
              'inline-flex items-center gap-1 rounded px-3 py-1.5 font-medium',
              subTab === 'SEMESTER' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            <Award className="h-3.5 w-3.5" />
            SGPA &amp; Grade Cards ({semesterResults.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('RANK_LEDGER')}
            className={cn(
              'inline-flex items-center gap-1 rounded px-3 py-1.5 font-medium',
              subTab === 'RANK_LEDGER' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            <Trophy className="h-3.5 w-3.5" />
            Rank Lists &amp; A3 Ledger
          </button>
          <button
            type="button"
            onClick={() => setSubTab('OMR_EVAL')}
            className={cn(
              'inline-flex items-center gap-1 rounded px-3 py-1.5 font-medium',
              subTab === 'OMR_EVAL' ? 'bg-violet-700 text-white' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            <Sparkles className="h-3.5 w-3.5" />
            OMR Evaluator (A–D)
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-md bg-indigo-50 border border-indigo-200 px-3 py-2 text-xs text-indigo-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-indigo-600" />
          {notice}
        </div>
      )}

      {subTab !== 'OMR_EVAL' && (
        <ResultsControlBar
          cycle={cycle}
          subTab={subTab}
        minCiePct={minCiePct}
        minSeePct={minSeePct}
        minTotalPct={minTotalPct}
        onMinCiePctChange={setMinCiePct}
        onMinSeePctChange={setMinSeePct}
        onMinTotalPctChange={setMinTotalPct}
        canEnterCie={canEnterCie}
        canPublish={canPublish}
        isPrincipalOrAdmin={isPrincipalOrAdmin}
        isPublished={isPublished}
        courseResultsCount={courseResults.length}
        semesterResultsCount={semesterResults.length}
        filteredLedgerCount={filteredLedger.length}
        filteredSemesterCount={filteredSemester.length}
        cieCsvRef={cieCsvRef}
        isSyncing={syncLedgerMutation.isPending}
        isPullingCie={pullPriorCieMutation.isPending}
        blankCieCount={courseResults.filter((r) => !r.is_online_exempt && r.cie_marks === null).length}
        isComputing={computeGradesMutation.isPending}
        isSubmittingApproval={submitApprovalMutation.isPending}
        isApprovingPublish={approvePublishMutation.isPending}
        isReturningDraft={returnToDraftMutation.isPending}
        onSyncLedger={() => syncLedgerMutation.mutate()}
        onPullPriorCie={(overwrite) => pullPriorCieMutation.mutate(overwrite)}
        onDownloadCieTemplate={() => void handleDownloadCieTemplate()}
        isExportingCieTemplate={isExportingCieTemplate}
        onImportCieCsv={handleCieCsvImport}
        onComputeGrades={() => computeGradesMutation.mutate()}
        onSubmitApproval={() => submitApprovalMutation.mutate()}
        onApprovePublish={() => approvePublishMutation.mutate()}
        onReturnToDraft={() => returnToDraftMutation.mutate()}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        programFilter={programFilter}
        onProgramFilterChange={setProgramFilter}
        courseFilter={courseFilter}
        onCourseFilterChange={setCourseFilter}
        programOptions={filterOptions.progs}
        courseOptions={filterOptions.courses}
        onExportCsv={() =>
          downloadCsv(
            `${cycle.code}_Results_Sheet.csv`,
            ['USN', 'Student_Name', 'Program', 'Course_Code', 'Credits', 'CIE', 'SEE', 'TOT', 'GRD', 'GP', 'Status'],
            filteredLedger.map((r) => [
              r.student_reg_no,
              r.student_name,
              r.program_code,
              r.effective_course_code,
              r.credits,
              r.is_online_exempt ? 'EX' : r.cie_marks ?? '',
              r.is_online_exempt ? 'EX' : r.see_marks ?? '',
              r.is_online_exempt ? 'EX' : r.total_marks ?? '',
              r.grade_code ?? '',
              r.grade_point ?? '',
              r.result_status,
            ])
          )
        }
          onPrintGradeCards={() => handlePrintBatch(filteredSemester)}
        />
      )}

      {subTab === 'OMR_EVAL' && (
        <OmrEvaluatorPanel
          mode="RESULTS_LEDGER"
          institutionId={institutionId}
          cycle={cycle}
          courseResults={courseResults}
          canPostMarks={canEnterCie || canPublish}
          onMarksPosted={(msg) => setNotice(msg)}
        />
      )}

      {subTab === 'RANK_LEDGER' && (
        <RankAndLedgerPanel
          institutionId={institutionId}
          institutionName={institutionName}
          cycle={cycle}
          courseResults={courseResults}
          semesterResults={semesterResults}
          loadingCourses={loadingLedger}
          coursesError={courseLedgerError instanceof Error ? courseLedgerError.message : null}
          cgpaMap={cycleCgpaMap}
        />
      )}

      {subTab === 'LEDGER' && (
        <CourseLedgerTable
          loadingLedger={loadingLedger}
          filteredLedger={filteredLedger}
          canEnterCie={canEnterCie}
          canPublish={canPublish}
          onUpdateMarkCell={(patch) => updateMarkCellMutation.mutate(patch)}
        />
      )}

      {subTab === 'SEMESTER' && (
        <SemesterResultsTable
          cycle={cycle}
          filteredSemester={filteredSemester}
          cycleCgpaMap={cycleCgpaMap}
          canPublish={canPublish}
          isWithholding={withholdStudentMutation.isPending}
          onToggleWithhold={(args) => withholdStudentMutation.mutate(args)}
          onPrintSingle={(sr) => handlePrintBatch([sr])}
        />
      )}
    </div>
  )
}
