import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Papa from 'papaparse'
import {
  Sparkles,
  Upload,
  Plus,
  Save,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Download,
  ArrowRightLeft,
  Layers,
  Users,
} from 'lucide-react'
import { supabase, fetchAllRows } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import {
  OpenBookSelect,
  buildCourseFolderOptions,
  type OpenBookOption,
} from '@/components/OpenBookSelect'
import {
  COURSE_SLOT_MAP,
  COURSE_SLOT_TYPES,
  filterRegistrationsByDeptView,
  isCrossDepartmentRegistration,
  isSpecialCourseSlot,
  type CourseSlotType,
} from './studentMappingHelpers'
import type { GovernanceProgramRow, GovernanceUnitRow } from '@/types/governance'
import { cn } from '@/utils/cn'
import {
  buildElectiveTemplateCsv,
  buildSpecializationTemplateCsv,
  parseElectiveCsvRecords,
  parseSpecializationCsvRecords,
  resolveSpecializationId,
} from '@/modules/front-office/course-reg/csvUploadHelpers'

interface CourseItem {
  id: string
  course_code: string
  title: string
  default_credits: number
  course_type?: string
  academic_unit_id?: string | null
  unit_code?: string | null
  unit_name?: string | null
}

interface SpecializationRow {
  id: string
  program_id: string
  code: string
  name: string
  is_default: boolean
}

interface CohortStudentRow {
  enrollment_id: string
  student_id: string
  usn: string
  full_name: string
  section_name: string
  program_specialization_id: string | null
  secondary_specialization_id: string | null
}

interface ElectiveRegRow {
  id: string
  student_id: string
  usn: string
  student_name: string
  program_id: string
  program_code: string
  semester_number: number
  course_id: string
  course_code: string
  course_title: string
  course_slot_type: CourseSlotType
  elective_basket_code: string | null
  credits: number
  home_academic_unit_id: string | null
  offering_academic_unit_id: string | null
  home_unit_label: string
  offering_unit_label: string
}

function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null
  return Array.isArray(val) ? (val[0] ?? null) : val
}

const MAPPABLE_SLOTS: CourseSlotType[] = ['PE', 'OE', 'SPEC_ELECTIVE', 'AUDIT', 'EQUIVALENCE']

export function StudentElectiveMappingPanel({
  institutionId,
  academicYear,
  term,
  programs,
  units,
  courses,
  allowedSemesters,
  scopedUnitId,
  preferredDept,
  canManage,
}: {
  institutionId: string
  academicYear: string
  term: 'ODD' | 'EVEN'
  programs: GovernanceProgramRow[]
  units: GovernanceUnitRow[]
  courses: CourseItem[]
  allowedSemesters: number[]
  scopedUnitId: string | null
  preferredDept?: string | string[] | null
  canManage: boolean
}) {
  const queryClient = useQueryClient()
  const { session } = useAppStore()

  const [mode, setMode] = useState<'SPECIALIZATIONS' | 'ELECTIVE_MAP' | 'SCOPE_ROSTER'>('SPECIALIZATIONS')
  const specCsvRef = useRef<HTMLInputElement | null>(null)
  const electiveCsvRef = useRef<HTMLInputElement | null>(null)
  const [programId, setProgramId] = useState(programs[0]?.id ?? '')
  const [semesterNumber, setSemesterNumber] = useState(allowedSemesters[0] ?? 3)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [newSpecCode, setNewSpecCode] = useState('')
  const [newSpecName, setNewSpecName] = useState('')
  const [specDrafts, setSpecDrafts] = useState<
    Record<string, { primary: string; secondary: string }>
  >({})

  const [slotType, setSlotType] = useState<CourseSlotType>('PE')
  const [targetCourseId, setTargetCourseId] = useState('')
  const [basketCode, setBasketCode] = useState('')
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([])
  const [studentSearch, setStudentSearch] = useState('')
  const [filterSpecId, setFilterSpecId] = useState('ALL')

  const [deptView, setDeptView] = useState<'HOME_DEPT' | 'OFFERING_DEPT' | 'ALL'>(
    scopedUnitId ? 'HOME_DEPT' : 'ALL'
  )
  const [rosterSlotFilter, setRosterSlotFilter] = useState<string>('ALL')
  const [rosterUnitId, setRosterUnitId] = useState<string>(scopedUnitId ?? '')

  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units])
  const progById = useMemo(() => new Map(programs.map((p) => [p.id, p])), [programs])
  const selectedProgram = progById.get(programId) ?? null

  const { data: periods = [] } = useQuery<Array<{ id: string; sem: number }>>({
    queryKey: ['elec_map_periods', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('academic_periods')
        .select('id, sequence_number, legacy_semester_id')
        .eq('institution_id', institutionId)
      if (error) throw error
      return (data ?? []).map((p) => ({
        id: p.id as string,
        sem: Number(p.legacy_semester_id ?? p.sequence_number ?? 1),
      }))
    },
  })

  const matchedPeriodIds = useMemo(
    () => periods.filter((p) => p.sem === semesterNumber).map((p) => p.id),
    [periods, semesterNumber]
  )

  const { data: specializations = [] } = useQuery<SpecializationRow[]>({
    queryKey: ['program_specializations', institutionId, programId],
    enabled: Boolean(institutionId && programId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('program_specializations')
        .select('id, program_id, code, name, is_default')
        .eq('institution_id', institutionId)
        .eq('program_id', programId)
        .eq('is_active', true)
        .order('code')
      if (error) throw error
      return (data ?? []) as SpecializationRow[]
    },
  })

  const { data: cohort = [], isLoading: loadingCohort } = useQuery<CohortStudentRow[]>({
    queryKey: ['elective_cohort', institutionId, programId, semesterNumber, matchedPeriodIds.join(',')],
    enabled: Boolean(programId && matchedPeriodIds.length > 0),
    queryFn: async () => {
      const raw = await fetchAllRows<Record<string, unknown>>((from, to) =>
        supabase
          .from('student_enrollments')
          .select(
            'id, student_id, program_specialization_id, secondary_specialization_id, students(registration_number, full_name), academic_sections(section_name)'
          )
          .eq('institution_id', institutionId)
          .eq('program_id', programId)
          .in('current_period_id', matchedPeriodIds)
          .eq('is_current', true)
          .eq('enrollment_status', 'ACTIVE')
          .order('id', { ascending: true })
          .range(from, to)
      )
      return raw
        .map((r) => {
          const stu = unwrap(
            r.students as { registration_number: string; full_name: string } | { registration_number: string; full_name: string }[] | null
          )
          const sec = unwrap(r.academic_sections as { section_name: string } | { section_name: string }[] | null)
          return {
            enrollment_id: r.id as string,
            student_id: r.student_id as string,
            usn: stu?.registration_number ?? '—',
            full_name: stu?.full_name ?? '—',
            section_name: sec?.section_name ? sec.section_name.trim().toUpperCase() : '—',
            program_specialization_id: (r.program_specialization_id as string | null) ?? null,
            secondary_specialization_id: (r.secondary_specialization_id as string | null) ?? null,
          }
        })
        .sort((a, b) => a.usn.localeCompare(b.usn, undefined, { numeric: true }))
    },
  })

  const { data: electiveRegs = [], isLoading: loadingRegs } = useQuery<ElectiveRegRow[]>({
    queryKey: ['elective_scope_regs', institutionId, academicYear, term],
    enabled: Boolean(institutionId && academicYear),
    queryFn: async () => {
      const raw = await fetchAllRows<Record<string, unknown>>((from, to) =>
        supabase
          .from('academic_course_registrations')
          .select(`
            id, student_id, program_id, semester_number, course_id, course_code,
            course_type, course_slot_type, elective_basket_code, credits,
            home_academic_unit_id, offering_academic_unit_id,
            students (registration_number, full_name),
            programs (code, academic_unit_id),
            course_catalog (title, offering_academic_unit_id)
          `)
          .eq('institution_id', institutionId)
          .eq('academic_year', academicYear)
          .eq('term', term)
          .neq('status', 'DROPPED')
          .in('course_slot_type', ['PE', 'OE', 'SPEC_ELECTIVE', 'AUDIT', 'EQUIVALENCE'])
          .order('created_at', { ascending: false })
          .range(from, to)
      )
      return raw.map((r) => {
        const stu = unwrap(
          r.students as { registration_number: string; full_name: string } | { registration_number: string; full_name: string }[] | null
        )
        const prg = unwrap(
          r.programs as { code: string; academic_unit_id: string | null } | { code: string; academic_unit_id: string | null }[] | null
        )
        const crs = unwrap(
          r.course_catalog as { title: string; offering_academic_unit_id: string | null } | { title: string; offering_academic_unit_id: string | null }[] | null
        )
        const homeUid = (r.home_academic_unit_id as string | null) ?? prg?.academic_unit_id ?? null
        const offUid = (r.offering_academic_unit_id as string | null) ?? crs?.offering_academic_unit_id ?? null
        const hu = homeUid ? unitById.get(homeUid) : null
        const ou = offUid ? unitById.get(offUid) : null
        const slot = ((r.course_slot_type as string) || 'PE') as CourseSlotType
        return {
          id: r.id as string,
          student_id: r.student_id as string,
          usn: stu?.registration_number ?? '—',
          student_name: stu?.full_name ?? '—',
          program_id: r.program_id as string,
          program_code: prg?.code ?? '—',
          semester_number: Number(r.semester_number ?? 1),
          course_id: r.course_id as string,
          course_code: r.course_code as string,
          course_title: crs?.title ?? (r.course_code as string),
          course_slot_type: slot,
          elective_basket_code: (r.elective_basket_code as string | null) ?? null,
          credits: Number(r.credits ?? 0),
          home_academic_unit_id: homeUid,
          offering_academic_unit_id: offUid,
          home_unit_label: hu ? `${hu.code}` : (prg?.code ?? 'Home Dept'),
          offering_unit_label: ou ? `${ou.code}` : 'Unassigned Dept',
        }
      })
    },
  })

  const createSpecMutation = useMutation({
    mutationFn: async () => {
      if (!programId) throw new Error('Select a program first.')
      const code = newSpecCode.trim().toUpperCase().replace(/\s+/g, '_')
      const name = newSpecName.trim()
      if (!code || !name) throw new Error('Specialization code and name are required.')
      const { error } = await supabase.from('program_specializations').insert({
        institution_id: institutionId,
        program_id: programId,
        code,
        name,
        is_active: true,
        created_by: session?.user.id ?? null,
        updated_by: session?.user.id ?? null,
      })
      if (error) throw error
      return `${code} — ${name}`
    },
    onSuccess: (summary) => {
      setErrorMsg(null)
      setNotice(`Added specialization: ${summary}.`)
      setNewSpecCode('')
      setNewSpecName('')
      queryClient.invalidateQueries({ queryKey: ['program_specializations', institutionId, programId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to create specialization'),
  })

  const saveSpecsMutation = useMutation({
    mutationFn: async () => {
      const entries = Object.entries(specDrafts)
      if (entries.length === 0) throw new Error('No specialization changes to save.')
      for (const [enrollmentId, draft] of entries) {
        const { error } = await supabase
          .from('student_enrollments')
          .update({
            program_specialization_id: draft.primary || null,
            secondary_specialization_id: draft.secondary || null,
            updated_by: session?.user.id ?? null,
          })
          .eq('id', enrollmentId)
          .eq('institution_id', institutionId)
        if (error) throw error
      }
      return entries.length
    },
    onSuccess: (count) => {
      setErrorMsg(null)
      setNotice(`Saved Primary / Dual Specialization mappings for ${count} student(s).`)
      setSpecDrafts({})
      queryClient.invalidateQueries({ queryKey: ['elective_cohort', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save specializations'),
  })

  const bulkMapElectiveMutation = useMutation({
    mutationFn: async () => {
      if (!programId) throw new Error('Select a program first.')
      if (!targetCourseId) throw new Error('Select a course to map.')
      if (selectedStudentIds.length === 0) throw new Error('Select at least one student.')

      const crs = courses.find((c) => c.id === targetCourseId)
      if (!crs) throw new Error('Selected course not found.')

      const homeUnitId = selectedProgram?.academic_unit_id ?? null
      const offeringUnitId = crs.academic_unit_id ?? null
      const periodId = matchedPeriodIds[0] ?? null
      const isAudit = slotType === 'AUDIT'
      const cohortByStudent = new Map(cohort.map((s) => [s.student_id, s]))

      const payload = selectedStudentIds.map((studentId) => {
        const stu = cohortByStudent.get(studentId)
        return {
          institution_id: institutionId,
          academic_year: academicYear,
          term,
          student_id: studentId,
          program_id: programId,
          academic_period_id: periodId,
          semester_number: semesterNumber,
          course_id: crs.id,
          course_code: crs.course_code,
          course_type: slotType,
          course_slot_type: slotType,
          elective_basket_code: basketCode.trim().toUpperCase() || null,
          program_specialization_id: stu?.program_specialization_id ?? null,
          home_academic_unit_id: homeUnitId,
          offering_academic_unit_id: offeringUnitId,
          credits: isAudit ? 0 : Number(crs.default_credits ?? 0),
          registration_source: 'DEPT_ELECTIVE_MAP',
          status: 'ACTIVE',
          created_by: session?.user.id ?? null,
          updated_by: session?.user.id ?? null,
        }
      })

      const { error } = await supabase
        .from('academic_course_registrations')
        .upsert(payload, { onConflict: 'institution_id,academic_year,term,student_id,course_id' })
      if (error) {
        if (error.message.includes('course_slot_type') || error.message.includes('offering_academic_unit_id')) {
          throw new Error(
            'Run supabase/migrations/0073_rbac_tiers_special_courses_and_elective_mapping.sql in Supabase SQL Editor first.'
          )
        }
        throw error
      }
      return { count: payload.length, courseCode: crs.course_code }
    },
    onSuccess: ({ count, courseCode }) => {
      setErrorMsg(null)
      setNotice(
        `Mapped ${count} student(s) to ${courseCode} (${COURSE_SLOT_MAP.get(slotType)?.shortLabel ?? slotType}) for AY ${academicYear} (${term}).`
      )
      setSelectedStudentIds([])
      queryClient.invalidateQueries({ queryKey: ['elective_scope_regs', institutionId, academicYear, term] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to map students to course'),
  })

  const removeRegMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('academic_course_registrations')
        .delete()
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: () => {
      setNotice('Course mapping removed.')
      queryClient.invalidateQueries({ queryKey: ['elective_scope_regs', institutionId, academicYear, term] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to remove mapping'),
  })

  const programOptions: OpenBookOption[] = useMemo(
    () =>
      programs.map((p) => ({
        value: p.id,
        label: `${p.code} — ${p.name}`,
        folder: p.program_level || 'Programs',
        badge: p.program_level,
      })),
    [programs]
  )

  const courseOptions = useMemo(() => buildCourseFolderOptions(courses), [courses])

  const filteredCohortForElective = useMemo(() => {
    const q = studentSearch.trim().toLowerCase()
    return cohort.filter((s) => {
      if (filterSpecId !== 'ALL') {
        if (s.program_specialization_id !== filterSpecId && s.secondary_specialization_id !== filterSpecId) {
          return false
        }
      }
      if (q && !`${s.usn} ${s.full_name} ${s.section_name}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [cohort, studentSearch, filterSpecId])

  const effectiveRosterUnits = useMemo(() => {
    if (scopedUnitId) return [scopedUnitId]
    if (rosterUnitId) return [rosterUnitId]
    return null
  }, [scopedUnitId, rosterUnitId])

  const filteredRoster = useMemo(() => {
    const byDept = filterRegistrationsByDeptView(electiveRegs, deptView, effectiveRosterUnits)
    return byDept.filter((r) => {
      if (rosterSlotFilter === 'ALL') return true
      if (rosterSlotFilter === 'SPECIAL') return isSpecialCourseSlot(r.course_slot_type)
      if (rosterSlotFilter === 'CROSS_DEPT') return isCrossDepartmentRegistration(r)
      return r.course_slot_type === rosterSlotFilter
    })
  }, [electiveRegs, deptView, effectiveRosterUnits, rosterSlotFilter])

  const exportRosterCsv = () => {
    const headers = [
      'USN',
      'Student_Name',
      'Home_Program',
      'Home_Dept',
      'Semester',
      'Course_Code',
      'Course_Title',
      'Offering_Dept',
      'Slot_Type',
      'Basket_Code',
      'Cross_Department',
      'Credits',
    ]
    const esc = (v: string | number | null | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const rows = filteredRoster.map((r) =>
      [
        r.usn,
        r.student_name,
        r.program_code,
        r.home_unit_label,
        r.semester_number,
        r.course_code,
        r.course_title,
        r.offering_unit_label,
        r.course_slot_type,
        r.elective_basket_code ?? '',
        isCrossDepartmentRegistration(r) ? 'YES' : 'NO',
        r.credits,
      ]
        .map(esc)
        .join(',')
    )
    const blob = new Blob(['\uFEFF' + [headers.join(','), ...rows].join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Electives_Special_Roster_${academicYear}_${term}_${deptView}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const specById = useMemo(() => new Map(specializations.map((s) => [s.id, s])), [specializations])

  const handleUploadSpecCsv = (file: File) => {
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (parsed) => {
        try {
          const rows = parseSpecializationCsvRecords(parsed.data)
          if (rows.length === 0) {
            throw new Error('No valid rows found. Required: usn, primary_specialization (optional: secondary_specialization).')
          }
          const cohortByUsn = new Map(cohort.map((s) => [s.usn.trim().toUpperCase(), s]))
          let updated = 0
          let unmatchedStu = 0
          let unmatchedSpec = 0

          for (const rec of rows) {
            const stu = cohortByUsn.get(rec.usn)
            if (!stu) {
              unmatchedStu += 1
              continue
            }
            const primaryId = resolveSpecializationId(rec.primary_spec, specializations)
            if (!primaryId) {
              unmatchedSpec += 1
              continue
            }
            const secondaryId = rec.secondary_spec
              ? resolveSpecializationId(rec.secondary_spec, specializations)
              : null
            const { error } = await supabase
              .from('student_enrollments')
              .update({
                program_specialization_id: primaryId,
                secondary_specialization_id: secondaryId && secondaryId !== primaryId ? secondaryId : null,
                updated_by: session?.user.id ?? null,
              })
              .eq('id', stu.enrollment_id)
              .eq('institution_id', institutionId)
            if (error) throw error
            updated += 1
          }
          setErrorMsg(null)
          setNotice(
            `Specialization CSV imported: updated ${updated} student(s) in ${selectedProgram?.code ?? 'Program'} Sem ${semesterNumber}` +
              (unmatchedStu ? ` · ${unmatchedStu} USN not in cohort` : '') +
              (unmatchedSpec ? ` · ${unmatchedSpec} unknown specialization` : '') +
              '.'
          )
          queryClient.invalidateQueries({ queryKey: ['elective_cohort', institutionId] })
          queryClient.invalidateQueries({ queryKey: ['front_office_students', institutionId] })
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Specialization CSV import failed')
        }
      },
    })
  }

  const handleUploadElectiveCsv = (file: File) => {
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (parsed) => {
        try {
          const rows = parseElectiveCsvRecords(parsed.data)
          if (rows.length === 0) {
            throw new Error(
              'No valid rows found. Use columns: usn, pe_course_code, oe_course_code (wide) OR usn, course_code, slot_type (tall).'
            )
          }
          const cohortByUsn = new Map(cohort.map((s) => [s.usn.trim().toUpperCase(), s]))
          const courseByCode = new Map(courses.map((c) => [c.course_code.replace(/\s+/g, '').toUpperCase(), c]))
          const homeUnitId = selectedProgram?.academic_unit_id ?? null
          const periodId = matchedPeriodIds[0] ?? null

          const payloadMap = new Map<string, Record<string, unknown>>()
          let skipped = 0

          for (const rec of rows) {
            const stu = cohortByUsn.get(rec.usn)
            const crs = courseByCode.get(rec.course_code)
            if (!stu || !crs) {
              skipped += 1
              continue
            }
            const resolvedSlot = rec.slot_type ?? slotType
            const isAudit = resolvedSlot === 'AUDIT'
            payloadMap.set(`${stu.student_id}::${crs.id}`, {
              institution_id: institutionId,
              academic_year: academicYear,
              term,
              student_id: stu.student_id,
              program_id: programId,
              academic_period_id: periodId,
              semester_number: semesterNumber,
              course_id: crs.id,
              course_code: crs.course_code,
              course_type: resolvedSlot,
              course_slot_type: resolvedSlot,
              elective_basket_code: rec.basket_code ?? (basketCode.trim().toUpperCase() || null),
              program_specialization_id: stu.program_specialization_id ?? null,
              home_academic_unit_id: homeUnitId,
              offering_academic_unit_id: crs.academic_unit_id ?? null,
              credits: isAudit ? 0 : Number(crs.default_credits ?? 0),
              registration_source: 'CSV_ELECTIVE',
              status: 'ACTIVE',
              created_by: session?.user.id ?? null,
              updated_by: session?.user.id ?? null,
            })
          }

          const uniqueRows = Array.from(payloadMap.values())
          if (uniqueRows.length === 0) {
            throw new Error(`No matching USNs/Courses found in ${selectedProgram?.code ?? 'Program'} Sem ${semesterNumber}.`)
          }
          for (let i = 0; i < uniqueRows.length; i += 400) {
            const { error } = await supabase
              .from('academic_course_registrations')
              .upsert(uniqueRows.slice(i, i + 400), {
                onConflict: 'institution_id,academic_year,term,student_id,course_id',
              })
            if (error) throw error
          }
          setErrorMsg(null)
          setNotice(
            `OE / PE Elective CSV imported: saved ${uniqueRows.length} course mapping(s)` +
              (skipped ? ` · ${skipped} unmatched row(s) skipped` : '') +
              '.'
          )
          queryClient.invalidateQueries({ queryKey: ['elective_scope_regs', institutionId, academicYear, term] })
          queryClient.invalidateQueries({ queryKey: ['term_academic_course_regs', institutionId] })
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'OE/PE CSV import failed')
        }
      },
    })
  }

  return (
    <div className="space-y-4 text-xs">
      {notice && (
        <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          {errorMsg}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap rounded-md border border-slate-300 bg-white p-0.5">
          {(
            [
              { id: 'SPECIALIZATIONS', label: '1. Student Specializations (Primary & Dual)', icon: Sparkles },
              { id: 'ELECTIVE_MAP', label: '2. Map PE / Cross-Dept OE / Special (Audit & Eq)', icon: Layers },
              { id: 'SCOPE_ROSTER', label: '3. Home Dept vs. Offering Dept Roster', icon: ArrowRightLeft },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-semibold transition',
                mode === id ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {canManage && mode === 'SPECIALIZATIONS' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={specCsvRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleUploadSpecCsv(f)
                e.target.value = ''
              }}
            />
            <button
              type="button"
              onClick={() => {
                const csv = buildSpecializationTemplateCsv(
                  cohort.slice(0, 2).map((s) => s.usn),
                  specializations.map((s) => s.code).filter((c) => c.toUpperCase() !== 'GENERAL')
                )
                const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
                const url = URL.createObjectURL(blob)
                const a = document.createElement('a')
                a.href = url
                a.download = `Specializations_${selectedProgram?.code ?? 'PG'}_Sem${semesterNumber}.csv`
                a.click()
                URL.revokeObjectURL(url)
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" /> Spec Template CSV
            </button>
            <button
              type="button"
              onClick={() => specCsvRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-md bg-violet-700 px-3 py-1.5 font-bold text-white hover:bg-violet-800"
            >
              <Upload className="h-3.5 w-3.5" /> Upload Specializations CSV
            </button>
          </div>
        )}

        {canManage && mode === 'ELECTIVE_MAP' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={electiveCsvRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleUploadElectiveCsv(f)
                e.target.value = ''
              }}
            />
            <button
              type="button"
              onClick={() => {
                const csv = buildElectiveTemplateCsv(cohort.slice(0, 2).map((s) => s.usn))
                const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
                const url = URL.createObjectURL(blob)
                const a = document.createElement('a')
                a.href = url
                a.download = `OE_PE_Electives_${selectedProgram?.code ?? 'DEPT'}_Sem${semesterNumber}.csv`
                a.click()
                URL.revokeObjectURL(url)
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" /> OE/PE Template CSV
            </button>
            <button
              type="button"
              onClick={() => electiveCsvRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-md bg-indigo-700 px-3 py-1.5 font-bold text-white hover:bg-indigo-800"
            >
              <Upload className="h-3.5 w-3.5" /> Upload OE / PE CSV
            </button>
          </div>
        )}
      </div>

      {mode !== 'SCOPE_ROSTER' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <div className="md:col-span-6">
            <label className="block font-semibold text-slate-700 mb-1">Program / Branch</label>
            <OpenBookSelect
              value={programId}
              onChange={(v) => {
                setProgramId(v)
                setSpecDrafts({})
                setSelectedStudentIds([])
              }}
              options={programOptions}
              allowClear={false}
              searchPlaceholder="Select program..."
            />
          </div>
          <div className="md:col-span-3">
            <label className="block font-semibold text-slate-700 mb-1">Running Semester ({term})</label>
            <OpenBookSelect
              value={String(semesterNumber)}
              onChange={(v) => {
                if (v) setSemesterNumber(Number(v))
                setSpecDrafts({})
                setSelectedStudentIds([])
              }}
              options={allowedSemesters.map((s) => ({
                value: String(s),
                label: `Semester ${s}`,
                folder: `${term} Semesters`,
              }))}
              allowClear={false}
            />
          </div>
          <div className="md:col-span-3 flex items-end">
            <div className="w-full rounded-md border border-indigo-200 bg-white px-3 py-1.5 text-[11px] text-slate-700">
              Active Students: <strong className="text-indigo-900">{cohort.length}</strong> · Specializations:{' '}
              <strong className="text-indigo-900">{specializations.length}</strong>
            </div>
          </div>
        </div>
      )}

      {mode === 'SPECIALIZATIONS' && (
        <div className="space-y-4">
          {canManage && (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-indigo-950">
                    Define Specializations / Tracks for {selectedProgram?.code ?? 'Program'}
                  </h3>
                  <p className="text-[11px] text-slate-600">
                    Add PG specializations (e.g., Finance, Marketing, HR, Business Analytics, AI/Cloud) or UG Major/Minor tracks dynamically per program.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={Object.keys(specDrafts).length === 0 || saveSpecsMutation.isPending}
                  onClick={() => saveSpecsMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saveSpecsMutation.isPending
                    ? 'Saving...'
                    : `Save Specialization Changes (${Object.keys(specDrafts).length})`}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
                <input
                  value={newSpecCode}
                  onChange={(e) => setNewSpecCode(e.target.value)}
                  placeholder="Code (e.g. FIN, MKT, BA)"
                  className="sm:col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono uppercase"
                />
                <input
                  value={newSpecName}
                  onChange={(e) => setNewSpecName(e.target.value)}
                  placeholder="Specialization Name (e.g. Financial Management)"
                  className="sm:col-span-3 rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <button
                  type="button"
                  disabled={createSpecMutation.isPending}
                  onClick={() => createSpecMutation.mutate()}
                  className="inline-flex items-center justify-center gap-1 rounded bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Track
                </button>
              </div>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto max-h-[420px]">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">USN</th>
                    <th className="px-3 py-2">Student Name</th>
                    <th className="px-3 py-2">Sec</th>
                    <th className="px-3 py-2">Primary Specialization</th>
                    <th className="px-3 py-2">Secondary / Dual Specialization</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingCohort ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">Loading students...</td></tr>
                  ) : cohort.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No active students found in this program &amp; semester.</td></tr>
                  ) : (
                    cohort.map((stu, idx) => {
                      const draft = specDrafts[stu.enrollment_id]
                      const primaryVal = draft ? draft.primary : (stu.program_specialization_id ?? '')
                      const secondaryVal = draft ? draft.secondary : (stu.secondary_specialization_id ?? '')
                      const isDirty = Boolean(draft)
                      return (
                        <tr key={stu.enrollment_id} className={isDirty ? 'bg-amber-50/50' : 'hover:bg-slate-50'}>
                          <td className="px-3 py-1.5 text-slate-400">{idx + 1}</td>
                          <td className="px-3 py-1.5 font-mono font-bold text-slate-900">{stu.usn}</td>
                          <td className="px-3 py-1.5 text-slate-800">{stu.full_name}</td>
                          <td className="px-3 py-1.5 font-mono text-slate-500">{stu.section_name}</td>
                          <td className="px-3 py-1.5 min-w-[200px]">
                            <OpenBookSelect
                              disabled={!canManage}
                              value={primaryVal}
                              onChange={(v) =>
                                setSpecDrafts((prev) => ({
                                  ...prev,
                                  [stu.enrollment_id]: { primary: v, secondary: secondaryVal },
                                }))
                              }
                              options={specializations.map((sp) => ({
                                value: sp.id,
                                label: `${sp.code} — ${sp.name}`,
                                folder: `${selectedProgram?.code ?? 'Program'} Specializations`,
                              }))}
                              placeholder="None / General"
                              searchPlaceholder="Pick specialization..."
                            />
                          </td>
                          <td className="px-3 py-1.5 min-w-[200px]">
                            <OpenBookSelect
                              disabled={!canManage}
                              value={secondaryVal}
                              onChange={(v) =>
                                setSpecDrafts((prev) => ({
                                  ...prev,
                                  [stu.enrollment_id]: { primary: primaryVal, secondary: v },
                                }))
                              }
                              options={specializations
                                .filter((sp) => sp.id !== primaryVal)
                                .map((sp) => ({
                                  value: sp.id,
                                  label: `${sp.code} — ${sp.name}`,
                                  folder: 'Dual / Minor Track',
                                }))}
                              placeholder="Optional Dual Track"
                              searchPlaceholder="Pick 2nd specialization..."
                            />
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

      {mode === 'ELECTIVE_MAP' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-indigo-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div>
                <h3 className="font-bold text-slate-900">
                  Bulk Map Students to Elective or Special Course (AY {academicYear} · {term})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Automatically captures both <strong>Home Department</strong> (from student&apos;s program) and{' '}
                  <strong>Offering Department</strong> (from the selected course) so cross-department OEs, Audit, and Equivalence courses appear on both departments&apos; desks.
                </p>
              </div>
              {canManage && (
                <button
                  type="button"
                  disabled={selectedStudentIds.length === 0 || !targetCourseId || bulkMapElectiveMutation.isPending}
                  onClick={() => bulkMapElectiveMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {bulkMapElectiveMutation.isPending
                    ? 'Mapping...'
                    : `Map ${selectedStudentIds.length} Selected Student(s)`}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-4">
                <label className="block font-semibold text-slate-700 mb-1">Course Slot Type *</label>
                <OpenBookSelect
                  value={slotType}
                  onChange={(v) => v && setSlotType(v as CourseSlotType)}
                  options={MAPPABLE_SLOTS.map((code) => {
                    const m = COURSE_SLOT_MAP.get(code)!
                    return {
                      value: m.code,
                      label: m.label,
                      folder: m.group,
                      badge: m.isSpecial ? 'SPECIAL' : 'ELECTIVE',
                    }
                  })}
                  allowClear={false}
                  searchPlaceholder="Select PE, OE, Audit, Equivalence..."
                />
              </div>
              <div className="md:col-span-5">
                <label className="block font-semibold text-slate-700 mb-1">
                  Target Course * (Any Offering Dept for Cross-Dept OE)
                </label>
                <OpenBookSelect
                  value={targetCourseId}
                  onChange={setTargetCourseId}
                  options={courseOptions}
                  priorityFolder={slotType === 'OE' ? null : (preferredDept ?? null)}
                  placeholder="Open department folder & select course..."
                  searchPlaceholder="Search course code, title, or offering dept..."
                />
              </div>
              <div className="md:col-span-3">
                <label className="block font-semibold text-slate-700 mb-1">Basket / Group Code (Optional)</label>
                <input
                  value={basketCode}
                  onChange={(e) => setBasketCode(e.target.value)}
                  placeholder="e.g. PE-1, OE-1, AUDIT-1"
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono uppercase"
                />
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Filter by USN, Name, or Sec..."
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs w-52"
                />
                {specializations.length > 0 && (
                  <OpenBookSelect
                    value={filterSpecId}
                    onChange={(v) => setFilterSpecId(v || 'ALL')}
                    options={[
                      { value: 'ALL', label: 'All Specializations', folder: 'Filter' },
                      ...specializations.map((sp) => ({
                        value: sp.id,
                        label: `${sp.code} — ${sp.name}`,
                        folder: 'Specializations',
                      })),
                    ]}
                    allowClear={false}
                    className="min-w-[190px]"
                  />
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedStudentIds(filteredCohortForElective.map((s) => s.student_id))}
                  className="rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-800 hover:bg-indigo-100"
                >
                  Select All Shown ({filteredCohortForElective.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedStudentIds([])}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-600 hover:bg-slate-100"
                >
                  Clear ({selectedStudentIds.length})
                </button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                  <tr>
                    <th className="px-3 py-2 w-10">Pick</th>
                    <th className="px-3 py-2">USN</th>
                    <th className="px-3 py-2">Student Name</th>
                    <th className="px-3 py-2">Sec</th>
                    <th className="px-3 py-2">Specialization(s)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCohortForElective.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No students match this filter.</td></tr>
                  ) : (
                    filteredCohortForElective.map((stu) => {
                      const checked = selectedStudentIds.includes(stu.student_id)
                      const pSpec = stu.program_specialization_id ? specById.get(stu.program_specialization_id) : null
                      const sSpec = stu.secondary_specialization_id ? specById.get(stu.secondary_specialization_id) : null
                      return (
                        <tr
                          key={stu.enrollment_id}
                          onClick={() =>
                            setSelectedStudentIds((prev) =>
                              prev.includes(stu.student_id)
                                ? prev.filter((id) => id !== stu.student_id)
                                : [...prev, stu.student_id]
                            )
                          }
                          className={cn('cursor-pointer', checked ? 'bg-indigo-50/60' : 'hover:bg-slate-50')}
                        >
                          <td className="px-3 py-1.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => undefined}
                              className="rounded border-slate-300 text-indigo-600"
                            />
                          </td>
                          <td className="px-3 py-1.5 font-mono font-bold text-slate-900">{stu.usn}</td>
                          <td className="px-3 py-1.5 text-slate-800">{stu.full_name}</td>
                          <td className="px-3 py-1.5 font-mono text-slate-500">{stu.section_name}</td>
                          <td className="px-3 py-1.5">
                            {pSpec ? (
                              <span className="rounded bg-fuchsia-50 border border-fuchsia-200 px-1.5 py-0.5 text-[10px] font-bold text-fuchsia-800">
                                {pSpec.code}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                            {sSpec && (
                              <span className="ml-1 rounded bg-purple-50 border border-purple-200 px-1.5 py-0.5 text-[10px] font-bold text-purple-800">
                                + {sSpec.code}
                              </span>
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
        </div>
      )}

      {mode === 'SCOPE_ROSTER' && (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Users className="h-4 w-4 text-indigo-600" />
              <span className="font-semibold text-slate-800">
                Elective &amp; Special Course Scope Roster ({filteredRoster.length})
              </span>

              <div className="inline-flex rounded border border-slate-300 bg-white p-0.5">
                {(
                  [
                    { id: 'HOME_DEPT', label: 'My Dept Students (Home)' },
                    { id: 'OFFERING_DEPT', label: 'Hosted Classes (Offering Dept)' },
                    ...(scopedUnitId ? [] : [{ id: 'ALL', label: 'Institution-Wide' }]),
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDeptView(tab.id as 'HOME_DEPT' | 'OFFERING_DEPT' | 'ALL')}
                    className={cn(
                      'rounded px-2.5 py-1 text-[11px] font-semibold transition',
                      deptView === tab.id ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {!scopedUnitId && deptView !== 'ALL' && (
                <OpenBookSelect
                  value={rosterUnitId}
                  onChange={setRosterUnitId}
                  options={units.map((u) => ({
                    value: u.id,
                    label: `${u.code} — ${u.name}`,
                    folder: 'Departments',
                  }))}
                  placeholder="Pick Department..."
                  className="min-w-[180px]"
                />
              )}

              <OpenBookSelect
                value={rosterSlotFilter}
                onChange={(v) => setRosterSlotFilter(v || 'ALL')}
                options={[
                  { value: 'ALL', label: 'All Electives & Special', folder: 'Filter' },
                  { value: 'CROSS_DEPT', label: 'Cross-Department Only (Home ≠ Offering)', folder: 'Filter' },
                  { value: 'SPECIAL', label: 'Special Courses Only (Audit & Equivalence)', folder: 'Filter' },
                  ...COURSE_SLOT_TYPES.filter((s) => MAPPABLE_SLOTS.includes(s.code)).map((s) => ({
                    value: s.code,
                    label: s.label,
                    folder: s.group,
                  })),
                ]}
                allowClear={false}
                className="min-w-[200px]"
              />
            </div>

            <button
              type="button"
              disabled={filteredRoster.length === 0}
              onClick={exportRosterCsv}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" /> Export Roster CSV
            </button>
          </div>

          <div className="overflow-x-auto max-h-[420px]">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/70 border-b border-slate-200 text-slate-600 sticky top-0">
                <tr>
                  <th className="px-3 py-2">Student &amp; Home Dept</th>
                  <th className="px-3 py-2">Course &amp; Offering Dept</th>
                  <th className="px-3 py-2">Classification</th>
                  <th className="px-3 py-2">Credits</th>
                  {canManage && <th className="px-3 py-2 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingRegs ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">Loading elective &amp; special course roster...</td></tr>
                ) : filteredRoster.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No elective, OE, audit, or equivalence mappings match this view yet.</td></tr>
                ) : (
                  filteredRoster.map((r) => {
                    const meta = COURSE_SLOT_MAP.get(r.course_slot_type)
                    const cross = isCrossDepartmentRegistration(r)
                    return (
                      <tr key={r.id} className={cross ? 'bg-violet-50/30 hover:bg-violet-50/60' : 'hover:bg-slate-50'}>
                        <td className="px-3 py-2">
                          <span className="font-mono font-bold text-slate-900">{r.usn}</span>
                          <span className="ml-1.5 text-slate-700">{r.student_name}</span>
                          <p className="text-[10px] text-slate-500">
                            Home: <strong>{r.home_unit_label}</strong> ({r.program_code} · Sem {r.semester_number})
                          </p>
                        </td>
                        <td className="px-3 py-2">
                          <span className="font-mono font-bold text-indigo-900">{r.course_code}</span>
                          <span className="ml-1.5 text-slate-700">{r.course_title}</span>
                          <p className="text-[10px] text-slate-500">
                            Offering Dept: <strong>{r.offering_unit_label}</strong>
                            {cross && (
                              <span className="ml-1.5 rounded bg-violet-100 px-1.5 py-0.5 text-[9px] font-bold text-violet-800">
                                CROSS-DEPT
                              </span>
                            )}
                          </p>
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={cn(
                              'rounded border px-2 py-0.5 text-[10px] font-bold',
                              meta?.badgeCls ?? 'bg-slate-100 text-slate-700 border-slate-200'
                            )}
                          >
                            {meta?.shortLabel ?? r.course_slot_type}
                          </span>
                          {r.elective_basket_code && (
                            <span className="ml-1 font-mono text-[10px] text-slate-500">
                              [{r.elective_basket_code}]
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono">{r.credits}</td>
                        {canManage && (
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`Remove ${r.course_code} mapping for ${r.usn}?`)) {
                                  removeRegMutation.mutate(r.id)
                                }
                              }}
                              className="p-1 text-slate-400 hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
