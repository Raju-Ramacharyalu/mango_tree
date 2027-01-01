import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Plus, Users } from 'lucide-react'
import { supabase, fetchAllRows } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import type {
  CourseCatalogOption,
  ExamCycle,
  ExamFeeRule,
  ExamRegistrationCourseItem,
  ExamRegistrationItem,
  PaymentStatus,
  RegistrationCourseCategory,
  RegistrationStatus,
} from '@/types/exams'
import {
  computeCourseFee,
  isAuditCourse,
  mapCycleToCourseCategory,
  resolveFeeRule,
  shouldAutoApproveCohortRegistration,
  sortRegistrationsByBranchAndUsn,
  unwrap,
  type BulkCohortPayload,
  type CreateRegistrationPayload,
  type PeriodOption,
  type ProgramOption,
} from './registrations/helpers'
import { RegistrationsTable } from './registrations/RegistrationsTable'
import { NewRegistrationModal } from './registrations/NewRegistrationModal'
import { BulkCohortModal } from './registrations/BulkCohortModal'

interface Props {
  institutionId: string
  cycle: ExamCycle | null
  canManage: boolean
  canDelete: boolean
}

export function RegistrationsTab({ institutionId, cycle, canManage, canDelete }: Props) {
  const queryClient = useQueryClient()
  const { session, activeAcademicYear, activeTerm } = useAppStore()

  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('ALL')
  const [paymentFilter, setPaymentFilter] = useState<string>('ALL')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [showNewModal, setShowNewModal] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [showBulkModal, setShowBulkModal] = useState(false)
  const [bulkNotice, setBulkNotice] = useState<string | null>(null)

  const { data: feeRules = [] } = useQuery<ExamFeeRule[]>({
    queryKey: ['exam_fee_rules', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('exam_fee_rules')
        .select('*')
        .eq('institution_id', institutionId)
      if (error) throw error
      return (data ?? []) as ExamFeeRule[]
    },
  })

  const { data: programs = [] } = useQuery<ProgramOption[]>({
    queryKey: ['exam_programs', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('programs')
        .select('id, code, name, program_level')
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .eq('is_active', true)
        .order('code')
      if (error) throw error
      return (data ?? []) as ProgramOption[]
    },
  })

  const { data: periods = [] } = useQuery<PeriodOption[]>({
    queryKey: ['exam_periods', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('academic_periods')
        .select('id, code, name, sequence_number')
        .eq('institution_id', institutionId)
        .eq('is_active', true)
        .order('sequence_number')
      if (error) throw error
      return (data ?? []) as PeriodOption[]
    },
  })

  const { data: coursesCatalog = [] } = useQuery<CourseCatalogOption[]>({
    queryKey: ['exam_course_catalog', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('course_catalog')
        .select('id, course_code, title, default_credits, course_categories(code, is_online), academic_units(code, name)')
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .eq('is_active', true)
        .order('course_code')
      if (error) throw error
      return (data ?? []).map((row) => {
        const cat = unwrap(
          row.course_categories as { code: string; is_online: boolean } | { code: string; is_online: boolean }[] | null
        )
        const u = unwrap(row.academic_units as { code: string; name: string } | { code: string; name: string }[] | null)
        return {
          id: row.id as string,
          course_code: row.course_code as string,
          title: row.title as string,
          default_credits: Number(row.default_credits ?? 0),
          is_online: Boolean(cat?.is_online),
          category_code: cat?.code ?? null,
          unit_code: u?.code ?? null,
          unit_name: u?.name ?? null,
        }
      })
    },
  })

  const { data: registrations = [], isLoading: isLoadingRegs } = useQuery<ExamRegistrationItem[]>({
    queryKey: ['exam_registrations', institutionId, cycle?.id],
    enabled: Boolean(cycle?.id),
    queryFn: async () => {
      const data = await fetchAllRows<Record<string, unknown>>((from, to) =>
        supabase
          .from('exam_registrations')
          .select(`
            id, institution_id, exam_cycle_id, student_id, enrollment_id, program_id, academic_period_id,
            registration_type, status, application_fee, grade_card_fee, subject_fee_total, late_fee, total_fee,
            payment_status, payment_reference, paid_at, approved_at, remarks, created_at,
            students (registration_number, full_name),
            programs (code, name),
            academic_periods (name),
            exam_registration_courses (
              id, registration_id, course_id, attempt_number, registration_category,
              is_online_exempt, subject_fee, eligibility_status,
              course_catalog (course_code, title)
            )
          `)
          .eq('institution_id', institutionId)
          .eq('exam_cycle_id', cycle!.id)
          .order('created_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to)
      )

      const mapped: ExamRegistrationItem[] = (data ?? []).map((row) => {
        const stu = unwrap(
          row.students as
            | { registration_number: string; full_name: string }
            | { registration_number: string; full_name: string }[]
            | null
        )
        const prog = unwrap(row.programs as { code: string; name: string } | { code: string; name: string }[] | null)
        const per = unwrap(row.academic_periods as { name: string } | { name: string }[] | null)
        const rawCourses = (row.exam_registration_courses ?? []) as Array<Record<string, unknown>>
        const courses: ExamRegistrationCourseItem[] = rawCourses.map((rc) => {
          const cc = unwrap(
            rc.course_catalog as { course_code: string; title: string } | { course_code: string; title: string }[] | null
          )
          return {
            id: rc.id as string,
            registration_id: rc.registration_id as string,
            course_id: rc.course_id as string,
            attempt_number: Number(rc.attempt_number ?? 1),
            registration_category: rc.registration_category as RegistrationCourseCategory,
            is_online_exempt: Boolean(rc.is_online_exempt),
            subject_fee: Number(rc.subject_fee ?? 0),
            eligibility_status: rc.eligibility_status as ExamRegistrationCourseItem['eligibility_status'],
            course_code: cc?.course_code ?? '—',
            course_title: cc?.title ?? '—',
          }
        })

        return {
          id: row.id as string,
          institution_id: row.institution_id as string,
          exam_cycle_id: row.exam_cycle_id as string,
          student_id: row.student_id as string,
          enrollment_id: (row.enrollment_id as string | null) ?? null,
          program_id: row.program_id as string,
          academic_period_id: (row.academic_period_id as string | null) ?? null,
          registration_type: row.registration_type as ExamCycle['cycle_type'],
          status: row.status as RegistrationStatus,
          application_fee: Number(row.application_fee ?? 0),
          grade_card_fee: Number(row.grade_card_fee ?? 0),
          subject_fee_total: Number(row.subject_fee_total ?? 0),
          late_fee: Number(row.late_fee ?? 0),
          total_fee: Number(row.total_fee ?? 0),
          payment_status: row.payment_status as PaymentStatus,
          payment_reference: (row.payment_reference as string | null) ?? null,
          paid_at: (row.paid_at as string | null) ?? null,
          approved_at: (row.approved_at as string | null) ?? null,
          remarks: (row.remarks as string | null) ?? null,
          created_at: row.created_at as string,
          student_reg_no: stu?.registration_number ?? '—',
          student_name: stu?.full_name ?? '—',
          program_code: prog?.code ?? '—',
          program_name: prog?.name ?? '—',
          period_name: per?.name ?? null,
          courses,
        }
      })
      return sortRegistrationsByBranchAndUsn(mapped)
    },
  })

  const createRegMutation = useMutation({
    mutationFn: async (payload: CreateRegistrationPayload) => {
      if (!cycle) throw new Error('Select an exam cycle first.')
      const { student, selectedCourses, matchedRule, feeSummary, remarks } = payload
      if (!student.program_id) throw new Error('Selected student has no active program enrollment.')

      const feeTriggerMode = cycle.fee_trigger_mode ?? 'ARREAR_ONLY'
      const arrearRule =
        resolveFeeRule(feeRules, { id: cycle.id, cycle_type: 'ARREAR' }, student.program_level) ?? matchedRule
      const hasRegular = selectedCourses.some((c) => c.registration_category === 'REGULAR')
      const resolvedRegType = hasRegular ? 'REGULAR' : cycle.cycle_type === 'REGULAR' ? 'ARREAR' : cycle.cycle_type

      // Upsert into existing student registration in this cycle so staff can append Arrears onto Regular drafts
      const { data: existingHeader } = await supabase
        .from('exam_registrations')
        .select('id, payment_status')
        .eq('institution_id', institutionId)
        .eq('exam_cycle_id', cycle.id)
        .eq('student_id', student.id)
        .maybeSingle()

      let registrationId: string
      if (existingHeader?.id) {
        registrationId = existingHeader.id as string
      } else {
        const { data: header, error: headerErr } = await supabase
          .from('exam_registrations')
          .insert({
            institution_id: institutionId,
            exam_cycle_id: cycle.id,
            student_id: student.id,
            enrollment_id: student.enrollment_id,
            program_id: student.program_id,
            academic_period_id: student.current_period_id,
            registration_type: resolvedRegType,
            status: 'SUBMITTED',
            application_fee: feeSummary.appFee,
            grade_card_fee: feeSummary.gradeFee,
            subject_fee_total: feeSummary.subjectTotal,
            late_fee: feeSummary.lateFee,
            payment_status: feeSummary.total <= 0 ? 'WAIVED' : 'PENDING',
            remarks: remarks.trim() || null,
            created_by: session?.user.id ?? null,
            updated_by: session?.user.id ?? null,
          })
          .select('id')
          .single()
        if (headerErr) throw headerErr
        registrationId = header.id as string
      }

      const courseRows = selectedCourses.map((item) => {
        const isArr = item.registration_category !== 'REGULAR' || item.attempt_number > 1
        return {
          institution_id: institutionId,
          exam_cycle_id: cycle.id,
          registration_id: registrationId,
          student_id: student.id,
          course_id: item.course.id,
          academic_period_id: student.current_period_id,
          attempt_number: item.attempt_number,
          registration_category: item.registration_category,
          is_online_exempt: item.course.is_online,
          subject_fee: computeCourseFee(item.course, item.attempt_number, isArr ? arrearRule : matchedRule, {
            registrationCategory: item.registration_category,
            feeTriggerMode,
          }),
          eligibility_status: item.course.is_online ? 'EXEMPT' : 'ELIGIBLE',
          created_by: session?.user.id ?? null,
          updated_by: session?.user.id ?? null,
        }
      })

      const { error: courseErr } = await supabase
        .from('exam_registration_courses')
        .upsert(courseRows, { onConflict: 'registration_id,course_id' })
      if (courseErr) throw courseErr

      if (existingHeader?.id) {
        const { data: allRows } = await supabase
          .from('exam_registration_courses')
          .select('subject_fee, registration_category')
          .eq('registration_id', registrationId)
        const recomputedSubjTotal = (allRows ?? []).reduce((s, r) => s + Number(r.subject_fee ?? 0), 0)
        const anyRegular = (allRows ?? []).some((r) => r.registration_category === 'REGULAR')
        const totalPay = feeSummary.appFee + feeSummary.gradeFee + recomputedSubjTotal + feeSummary.lateFee
        const { error: updErr } = await supabase
          .from('exam_registrations')
          .update({
            registration_type: anyRegular ? 'REGULAR' : resolvedRegType,
            status: 'SUBMITTED',
            application_fee: feeSummary.appFee,
            grade_card_fee: feeSummary.gradeFee,
            subject_fee_total: recomputedSubjTotal,
            late_fee: feeSummary.lateFee,
            payment_status:
              existingHeader.payment_status === 'PAID'
                ? 'PAID'
                : totalPay <= 0
                  ? 'WAIVED'
                  : 'PENDING',
            remarks: remarks.trim() || null,
            updated_by: session?.user.id ?? null,
          })
          .eq('id', registrationId)
        if (updErr) throw updErr
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_registrations', institutionId, cycle?.id] })
      setShowNewModal(false)
      setModalError(null)
    },
    onError: (err) => {
      setModalError(err instanceof Error ? err.message : 'Failed to create registration')
    },
  })

  const bulkCohortMutation = useMutation({
    mutationFn: async (payload: BulkCohortPayload) => {
      if (!cycle) throw new Error('No active cycle selected.')
      const { programId, periodId, schemeBatch, autoApproveRegular } = payload
      if (!programId || !periodId) throw new Error('Choose both a Program and an Academic Period.')

      const targetPrograms =
        programId === 'ALL_CYCLE_PROGRAMS'
          ? programs.filter((p) => {
              const levelOk =
                !cycle.program_level ||
                cycle.program_level === 'ALL' ||
                p.program_level.toUpperCase() === cycle.program_level.toUpperCase()
              const progOk =
                !Array.isArray(cycle.target_program_ids) ||
                cycle.target_program_ids.length === 0 ||
                cycle.target_program_ids.includes(p.id)
              return levelOk && progOk
            })
          : programs.filter((p) => p.id === programId)

      if (targetPrograms.length === 0) {
        throw new Error('No eligible active programs matched this cycle.')
      }

      const existing = await fetchAllRows<{ student_id: string }>((from, to) =>
        supabase
          .from('exam_registrations')
          .select('student_id')
          .eq('exam_cycle_id', cycle.id)
          .order('id', { ascending: true })
          .range(from, to)
      )
      const existingSet = new Set((existing ?? []).map((r) => r.student_id as string))

      const catalogById = new Map(coursesCatalog.map((c) => [c.id, c]))
      const defaultCategory = mapCycleToCourseCategory(cycle.cycle_type)
      const feeTriggerMode = cycle.fee_trigger_mode ?? 'ARREAR_ONLY'
      const nowIso = new Date().toISOString()

      let createdCount = 0
      let autoApprovedCount = 0
      let skippedCount = 0
      let coursesAttached = 0
      const chunkSize = 100

      for (const prog of targetPrograms) {
        const rule = resolveFeeRule(feeRules, cycle, prog.program_level ?? null)

        const rawEnrollments = await fetchAllRows<Record<string, unknown>>((from, to) =>
          supabase
            .from('student_enrollments')
            .select('id, student_id, program_id, current_period_id, program_specialization_id, secondary_specialization_id, academic_batches (scheme_batch)')
            .eq('institution_id', institutionId)
            .eq('program_id', prog.id)
            .eq('current_period_id', periodId)
            .eq('enrollment_status', 'ACTIVE')
            .eq('is_current', true)
            .order('id', { ascending: true })
            .range(from, to)
        )
        const enrollments = rawEnrollments
          .map((e) => {
            const ab = unwrap(
              e.academic_batches as { scheme_batch: number | null } | { scheme_batch: number | null }[] | null
            )
            return {
              id: e.id as string,
              student_id: e.student_id as string,
              program_id: e.program_id as string,
              current_period_id: (e.current_period_id as string | null) ?? null,
              program_specialization_id: (e.program_specialization_id as string | null) ?? null,
              secondary_specialization_id: (e.secondary_specialization_id as string | null) ?? null,
              scheme_batch: ab?.scheme_batch ?? null,
            }
          })
          .filter((e) => schemeBatch === 'AUTO' || String(e.scheme_batch ?? '') === schemeBatch)

        if (enrollments.length === 0) continue

        const toInsert = enrollments.filter((e) => !existingSet.has(e.student_id))
        skippedCount += enrollments.length - toInsert.length
        if (toInsert.length === 0) continue

        const { data: curricula } = await supabase
          .from('curricula')
          .select('id, scheme_batch, version_number')
          .eq('institution_id', institutionId)
          .eq('program_id', prog.id)
          .eq('is_active', true)
          .is('deleted_at', null)
          .order('scheme_batch', { ascending: false })
          .order('version_number', { ascending: false })

        const targetScheme =
          schemeBatch !== 'AUTO'
            ? Number(schemeBatch)
            : (toInsert.find((e) => e.scheme_batch !== null)?.scheme_batch ?? null)

        const matchedCurriculum =
          (targetScheme !== null ? (curricula ?? []).find((c) => Number(c.scheme_batch) === targetScheme) : null) ??
          (curricula ?? [])[0] ??
          null

        let curriculumMapped: Array<{ course_id: string; program_specialization_id: string | null }> = []
        if (matchedCurriculum) {
          const { data: ccRows } = await supabase
            .from('curriculum_courses')
            .select('course_id, program_specialization_id')
            .eq('curriculum_id', matchedCurriculum.id)
            .eq('academic_period_id', periodId)
            .eq('is_active', true)
          curriculumMapped = (ccRows ?? []).map((r) => ({
            course_id: r.course_id as string,
            program_specialization_id: (r.program_specialization_id as string | null) ?? null,
          }))
        }

        const enrollmentByStudent = new Map(toInsert.map((e) => [e.student_id, e]))
        const resolveFallbackCohortCourses = (studentId: string): CourseCatalogOption[] => {
          const enr = enrollmentByStudent.get(studentId)
          const allowedSpecIds = new Set(
            [enr?.program_specialization_id, enr?.secondary_specialization_id].filter((x): x is string => Boolean(x))
          )
          const ids = new Set(
            curriculumMapped
              .filter((r) => !r.program_specialization_id || allowedSpecIds.has(r.program_specialization_id))
              .map((r) => r.course_id)
          )
          return coursesCatalog.filter((c) => ids.has(c.id))
        }

        const phase1Rows = await fetchAllRows<{ student_id: string; course_id: string; course_slot_type?: string | null }>((from, to) =>
          supabase
            .from('academic_course_registrations')
            .select('student_id, course_id, course_slot_type')
            .eq('institution_id', institutionId)
            .eq('academic_year', activeAcademicYear)
            .eq('term', activeTerm)
            .eq('program_id', prog.id)
            .eq('status', 'ACTIVE')
            .order('id', { ascending: true })
            .range(from, to)
        )
        const phase1ByStudent = new Map<string, Array<CourseCatalogOption & { course_slot_type?: string | null }>>()
        for (const row of phase1Rows ?? []) {
          const crs = catalogById.get(row.course_id)
          if (!crs) continue
          const list = phase1ByStudent.get(row.student_id) ?? []
          if (!list.some((x) => x.id === crs.id)) list.push({ ...crs, course_slot_type: row.course_slot_type ?? null })
          phase1ByStudent.set(row.student_id, list)
        }

        const billBase = !(feeTriggerMode === 'ARREAR_ONLY' && defaultCategory === 'REGULAR')
        const appFee = billBase ? Number(rule?.application_fee ?? 0) : 0
        const gradeFee = billBase ? Number(rule?.grade_card_fee ?? 0) : 0

        for (let i = 0; i < toInsert.length; i += chunkSize) {
          const batch = toInsert.slice(i, i + chunkSize)
          const headerRows = batch.map((e) => {
            const stuCourses = phase1ByStudent.get(e.student_id) ?? resolveFallbackCohortCourses(e.student_id)
            const stuSubjTotal = stuCourses.reduce(
              (sum, c) =>
                sum +
                computeCourseFee(c, 1, rule, {
                  registrationCategory: defaultCategory,
                  feeTriggerMode,
                }),
              0
            )
            const totalFee = appFee + gradeFee + stuSubjTotal
            const doAutoApprove = shouldAutoApproveCohortRegistration({
              autoApproveRegular,
              defaultCategory,
              totalFee,
            })
            if (doAutoApprove) autoApprovedCount += 1
            return {
              institution_id: institutionId,
              exam_cycle_id: cycle.id,
              student_id: e.student_id,
              enrollment_id: e.id,
              program_id: e.program_id,
              academic_period_id: e.current_period_id,
              registration_type: cycle.cycle_type,
              status: doAutoApprove ? 'APPROVED' : 'DRAFT',
              approved_at: doAutoApprove ? nowIso : null,
              approved_by: doAutoApprove ? (session?.user.id ?? null) : null,
              application_fee: appFee,
              grade_card_fee: gradeFee,
              subject_fee_total: stuSubjTotal,
              late_fee: 0,
              payment_status: totalFee <= 0 ? 'WAIVED' : 'PENDING',
              created_by: session?.user.id ?? null,
              updated_by: session?.user.id ?? null,
            }
          })

          const { data: insertedHeaders, error: insErr } = await supabase
            .from('exam_registrations')
            .insert(headerRows)
            .select('id, student_id')
          if (insErr) throw insErr

          createdCount += (insertedHeaders ?? []).length
          for (const h of insertedHeaders ?? []) existingSet.add(h.student_id as string)

          if (insertedHeaders && insertedHeaders.length > 0) {
            const coursePayload = insertedHeaders.flatMap((h) => {
              const stuCourses = phase1ByStudent.get(h.student_id as string) ?? resolveFallbackCohortCourses(h.student_id as string)
              return stuCourses.map((c) => {
                const auditExempt = isAuditCourse(c)
                const exempt = Boolean(c.is_online || auditExempt)
                return {
                  institution_id: institutionId,
                  exam_cycle_id: cycle.id,
                  registration_id: h.id as string,
                  student_id: h.student_id as string,
                  course_id: c.id,
                  academic_period_id: periodId,
                  attempt_number: 1,
                  registration_category: defaultCategory,
                  is_online_exempt: exempt,
                  subject_fee: computeCourseFee(c, 1, rule, {
                    registrationCategory: defaultCategory,
                    feeTriggerMode,
                  }),
                  eligibility_status: exempt ? 'EXEMPT' : 'ELIGIBLE',
                  created_by: session?.user.id ?? null,
                  updated_by: session?.user.id ?? null,
                }
              })
            })
            if (coursePayload.length > 0) {
              const { error: cErr } = await supabase.from('exam_registration_courses').insert(coursePayload)
              if (cErr) throw cErr
              coursesAttached += coursePayload.length
            }
          }
        }
      }

      if (createdCount === 0 && skippedCount === 0) {
        throw new Error('No ACTIVE student enrollments found for the selected Program(s) and Period.')
      }

      return { created: createdCount, autoApproved: autoApprovedCount, skipped: skippedCount, coursesAttached }
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['exam_registrations', institutionId, cycle?.id] })
      setBulkNotice(
        `Created ${res.created} registration(s) (${res.autoApproved} auto-approved, ${res.coursesAttached} course entries attached, ${res.skipped} already registered skipped).`
      )
    },
    onError: (err) => {
      setBulkNotice(err instanceof Error ? err.message : 'Batch generation failed')
    },
  })

  const bulkApproveZeroFeeMutation = useMutation({
    mutationFn: async (targetIds: string[]) => {
      if (!cycle || targetIds.length === 0) return 0
      const nowIso = new Date().toISOString()
      const chunkSize = 100
      let approved = 0
      for (let i = 0; i < targetIds.length; i += chunkSize) {
        const chunk = targetIds.slice(i, i + chunkSize)
        const { error } = await supabase
          .from('exam_registrations')
          .update({
            status: 'APPROVED',
            payment_status: 'WAIVED',
            approved_at: nowIso,
            approved_by: session?.user.id ?? null,
            updated_by: session?.user.id ?? null,
          })
          .in('id', chunk)
        if (error) throw error
        approved += chunk.length
      }
      return approved
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_registrations', institutionId, cycle?.id] })
    },
  })

  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: RegistrationStatus }) => {
      const patch: Record<string, unknown> = { status, updated_by: session?.user.id ?? null }
      if (status === 'APPROVED') {
        patch.approved_by = session?.user.id ?? null
        patch.approved_at = new Date().toISOString()
      }
      const { error } = await supabase.from('exam_registrations').update(patch).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_registrations', institutionId, cycle?.id] })
    },
  })

  const markPaidMutation = useMutation({
    mutationFn: async ({ id, reference }: { id: string; reference: string }) => {
      const { error } = await supabase
        .from('exam_registrations')
        .update({
          payment_status: 'PAID',
          payment_reference: reference.trim() || null,
          paid_at: new Date().toISOString(),
          updated_by: session?.user.id ?? null,
        })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_registrations', institutionId, cycle?.id] })
    },
  })

  const deleteRegMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('exam_registrations').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_registrations', institutionId, cycle?.id] })
    },
  })

  const filteredRegistrations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return registrations.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false
      if (paymentFilter !== 'ALL' && r.payment_status !== paymentFilter) return false
      if (q) {
        const hay = `${r.student_reg_no} ${r.student_name} ${r.program_code} ${r.payment_reference ?? ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [registrations, searchQuery, statusFilter, paymentFilter])

  const zeroFeeDraftIds = useMemo(
    () =>
      filteredRegistrations
        .filter(
          (r) =>
            (r.status === 'DRAFT' || r.status === 'SUBMITTED') &&
            Number(r.total_fee ?? 0) <= 0 &&
            !r.courses.some((c) => c.registration_category !== 'REGULAR' && c.eligibility_status === 'WITHHELD')
        )
        .map((r) => r.id),
    [filteredRegistrations]
  )

  if (!cycle) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
        Create and select an Exam Cycle in the <strong>Exam Cycles</strong> tab before managing student registrations.
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Student Registrations — {cycle.code} ({cycle.cycle_type})
          </h2>
          <p className="text-xs text-slate-500">
            ONLINE courses are automatically flagged as CIE/SEE and seating exempt upon registration.
          </p>
        </div>
        {canManage && (
          <div className="flex items-center gap-2">
            {zeroFeeDraftIds.length > 0 && (
              <button
                type="button"
                disabled={bulkApproveZeroFeeMutation.isPending}
                onClick={() => {
                  if (
                    window.confirm(
                      `Approve all ${zeroFeeDraftIds.length} visible ₹0 DRAFT/SUBMITTED Regular registration(s) and mark fee WAIVED?`
                    )
                  ) {
                    bulkApproveZeroFeeMutation.mutate(zeroFeeDraftIds)
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
              >
                <CheckCircle2 className="h-4 w-4" />
                {bulkApproveZeroFeeMutation.isPending
                  ? 'Approving...'
                  : `Approve ₹0 Drafts (${zeroFeeDraftIds.length})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setBulkNotice(null)
                setShowBulkModal(true)
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Users className="h-4 w-4" />
              Batch Cohort Register
            </button>
            <button
              type="button"
              onClick={() => {
                setModalError(null)
                setShowNewModal(true)
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Register Student
            </button>
          </div>
        )}
      </div>

      <RegistrationsTable
        cycle={cycle}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        paymentFilter={paymentFilter}
        onPaymentFilterChange={setPaymentFilter}
        isLoadingRegs={isLoadingRegs}
        filteredRegistrations={filteredRegistrations}
        expandedId={expandedId}
        onToggleExpand={(id) => setExpandedId((cur) => (cur === id ? null : id))}
        canManage={canManage}
        canDelete={canDelete}
        onMarkPaid={(id, reference) => markPaidMutation.mutate({ id, reference })}
        onApprove={(id) => updateStatusMutation.mutate({ id, status: 'APPROVED' })}
        onDelete={(id) => deleteRegMutation.mutate(id)}
      />

      {showNewModal && (
        <NewRegistrationModal
          institutionId={institutionId}
          cycle={cycle}
          feeRules={feeRules}
          coursesCatalog={coursesCatalog}
          isSubmitting={createRegMutation.isPending}
          modalError={modalError}
          onClose={() => setShowNewModal(false)}
          onSubmit={(payload) => createRegMutation.mutate(payload)}
        />
      )}

      {showBulkModal && (
        <BulkCohortModal
          cycle={cycle}
          programs={programs}
          periods={periods}
          isGenerating={bulkCohortMutation.isPending}
          bulkNotice={bulkNotice}
          onClose={() => setShowBulkModal(false)}
          onGenerate={(payload) => bulkCohortMutation.mutate(payload)}
        />
      )}
    </div>
  )
}
