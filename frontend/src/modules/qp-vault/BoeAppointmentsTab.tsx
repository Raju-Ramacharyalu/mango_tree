import { getDefaultAcademicYear } from '@/utils/academicYear'
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Users,
  Plus,
  DownloadCloud,
  FileJson,
  Printer,
  CheckCircle2,
  AlertTriangle,
  RefreshCcw,
  CheckSquare,
  Trash2,
  FileText,
  Lock,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import {
  OpenBookSelect,
  buildStaffFolderOptions,
  type OpenBookOption,
} from '@/components/OpenBookSelect'
import {
  buildDefaultSchemeMatrix,
  filterAndBuildContextualCourseOptions,
  type CourseSchemeMapping,
  type GovernanceScopeFilter,
  type SchemeMatrixEntry,
} from '@/services/schemeContext'
import type { ExamCycle } from '@/types/exams'
import type { BoeNominationRow } from '@/types/qpVault'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderSignatureBlockHtml,
  renderWatermarkHtml,
  signPrivateAssets,
} from '@/modules/exams/printBranding'
import { cn } from '@/utils/cn'

interface CourseOption {
  id: string
  course_code: string
  title: string
  course_type: string
  academic_unit_id?: string | null
  unit_code?: string | null
  unit_name?: string | null
}

interface StaffOption {
  id: string
  employee_code: string
  full_name: string
  email: string | null
  phone?: string | null
  designation: string
  academic_unit_id?: string | null
  department_label: string | null
  branch_label: string | null
  unit_code?: string | null
  unit_name?: string | null
}

interface UnitOption {
  id: string
  code: string
  name: string
}

interface Props {
  institutionId: string
  institutionName: string
  academicYear?: string
  term?: 'ODD' | 'EVEN'
  cycle?: ExamCycle | null
  courses: CourseOption[]
  staff: StaffOption[]
  units?: UnitOption[]
  nominations: BoeNominationRow[]
  schemeMatrix?: SchemeMatrixEntry[]
  courseSchemeMappings?: Map<string, CourseSchemeMapping[]>
  governanceScope?: GovernanceScopeFilter | null
  lockedDepartmentName?: string | null
  lockedUnitId?: string | null
  preferredDept?: string | string[] | null
  canNominate: boolean
  canCoeApprove: boolean
}

type TrackerFilter = 'ALL' | 'PENDING_COE' | 'APPROVED' | 'ACCEPTED' | 'DECLINED' | 'SUBMITTED'

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ').trim()
  return `"${s.replace(/"/g, '""')}"`
}

function isCourseEligibleForSeeQp(c: CourseOption): boolean {
  const code = c.course_code.toUpperCase()
  const title = c.title.toUpperCase()
  const type = (c.course_type || '').toUpperCase().trim()

  if (/CAED|CED[A-Z0-9]*\d|COMPUTER[- ]?AIDED.*DRAWING|ENGINEERING DRAWING/.test(`${code} ${title}`)) {
    return true
  }
  if (
    [
      'NON CREDIT',
      'NON_CREDIT',
      'NC',
      'AUDIT',
      'PROJECT',
      'PRJ',
      'INTERNSHIP',
      'SEMINAR',
      'OMR',
      'ONLINE',
      'LAB',
      'LABORATORY',
      'PRACTICAL',
    ].includes(type)
  ) {
    return false
  }
  if (
    /\b(LAB|LABORATORY|PROJECT|MINI[- ]?PROJECT|INTERNSHIP|SEMINAR|SOFT SKILLS|CONSTITUTION|KANNADA|NSS|YOGA|PHYSICAL EDUCATION)\b/.test(
      title
    )
  ) {
    return false
  }
  if (/1B(SKS|ICO|KSK|KBK|ENG|PRJ|IDTL)|25MINT|L\d{2,3}$/.test(code)) {
    return false
  }
  return true
}

export function BoeAppointmentsTab({
  institutionId,
  institutionName,
  academicYear: propAcademicYear,
  term: propTerm,
  cycle = null,
  courses,
  staff,
  units = [],
  nominations,
  schemeMatrix: propSchemeMatrix,
  courseSchemeMappings,
  governanceScope,
  lockedDepartmentName = null,
  lockedUnitId = null,
  preferredDept,
  canNominate,
  canCoeApprove,
}: Props) {
  const queryClient = useQueryClient()
  const { session, activeAcademicYear, activeTerm } = useAppStore()

  const academicYear = propAcademicYear || activeAcademicYear || cycle?.academic_year || getDefaultAcademicYear()
  const term: 'ODD' | 'EVEN' = propTerm || activeTerm || 'ODD'

  const effectiveMatrix = useMemo(
    () => (propSchemeMatrix && propSchemeMatrix.length > 0 ? propSchemeMatrix : buildDefaultSchemeMatrix(academicYear, term)),
    [propSchemeMatrix, academicYear, term]
  )

  const emptyMap = useMemo(() => new Map<string, CourseSchemeMapping[]>(), [])
  const mappingsMap = courseSchemeMappings ?? emptyMap
  const isDeptScopedChair = Boolean(governanceScope && !governanceScope.isInstitutionWide && !canCoeApprove)

  const [schemeFilter, setSchemeFilter] = useState<'ACTIVE_CONTEXT' | 'ALL' | number>('ACTIVE_CONTEXT')
  const [courseId, setCourseId] = useState('')
  const [departmentName, setDepartmentName] = useState(lockedDepartmentName ?? '')
  const [selectedUnitId, setSelectedUnitId] = useState<string>(lockedUnitId ?? '')
  const [schemeYearOverride, setSchemeYearOverride] = useState<string>('')
  const [programLevelOverride, setProgramLevelOverride] = useState<string>('UG')
  const [facultyType, setFacultyType] = useState<'External' | 'Internal'>('External')
  const [selectedStaffId, setSelectedStaffId] = useState('')
  const [setterName, setSetterName] = useState('')
  const [designation, setDesignation] = useState('Professor')
  const [collegeName, setCollegeName] = useState('')
  const [collegeAddress, setCollegeAddress] = useState('')
  const [mobile, setMobile] = useState('')
  const [email, setEmail] = useState('')
  const [isCoeDirectOmr, setIsCoeDirectOmr] = useState(false)
  const [showAllCoursesOverride, setShowAllCoursesOverride] = useState(false)
  const [deptFilter, setDeptFilter] = useState('ALL')
  const [courseTableFilter, setCourseTableFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState<TrackerFilter>('ALL')
  const [isExporting, setIsExporting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (lockedDepartmentName) setDepartmentName(lockedDepartmentName)
    if (lockedUnitId) setSelectedUnitId(lockedUnitId)
  }, [lockedDepartmentName, lockedUnitId])

  const courseByCode = useMemo(() => {
    const map = new Map<string, CourseOption>()
    for (const c of courses) map.set(c.course_code, c)
    return map
  }, [courses])

  const eligibleBaseCourses = useMemo(() => {
    if (isCoeDirectOmr) {
      return courses.filter(
        (c) => c.course_type.toUpperCase() === 'OMR' || /1BKSK|1BKBK|1BENG|1BICO|OMR/i.test(c.course_code)
      )
    }
    if (showAllCoursesOverride) return courses
    return courses.filter(isCourseEligibleForSeeQp)
  }, [courses, isCoeDirectOmr, showAllCoursesOverride])

  const contextualCourses = useMemo(
    () =>
      filterAndBuildContextualCourseOptions({
        courses: eligibleBaseCourses,
        mappingsByCourseId: mappingsMap,
        matrix: effectiveMatrix,
        schemeFilter,
        scope: canCoeApprove ? null : governanceScope,
        groupWithSchemePrefix: schemeFilter === 'ALL',
      }),
    [eligibleBaseCourses, mappingsMap, effectiveMatrix, schemeFilter, canCoeApprove, governanceScope]
  )

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === courseId) ?? null,
    [courses, courseId]
  )
  const selectedCourseMeta = selectedCourse ? contextualCourses.metaByCourseId.get(selectedCourse.id) ?? null : null

  useEffect(() => {
    if (!selectedCourse) return
    if (selectedCourseMeta?.primaryScheme) {
      setSchemeYearOverride(String(selectedCourseMeta.primaryScheme))
    }
    if (selectedCourseMeta?.primaryProgramLevel) {
      setProgramLevelOverride(selectedCourseMeta.primaryProgramLevel)
    }
    if (!isDeptScopedChair && !isCoeDirectOmr) {
      if (selectedCourse.unit_name) setDepartmentName(selectedCourse.unit_name)
      else if (selectedCourse.unit_code) setDepartmentName(selectedCourse.unit_code)
      if (selectedCourse.academic_unit_id) setSelectedUnitId(selectedCourse.academic_unit_id)
    }
  }, [selectedCourse, selectedCourseMeta, isDeptScopedChair, isCoeDirectOmr])

  const schemeFilterOptions: OpenBookOption[] = useMemo(() => {
    const activeSchemes = Array.from(new Set(effectiveMatrix.map((m) => m.scheme_year))).sort((a, b) => b - a)
    return [
      {
        value: 'ACTIVE_CONTEXT',
        label: `Active AY ${academicYear} (${term}) Schemes (${activeSchemes.map((s) => `${s}S`).join(', ')})`,
        folder: 'Context Scope',
        badge: 'DEFAULT',
      },
      ...contextualCourses.availableSchemes.map((sy) => ({
        value: String(sy),
        label: `${sy} Scheme Only`,
        folder: 'Specific Scheme Year',
        badge: `${sy}S`,
      })),
      {
        value: 'ALL',
        label: 'All Schemes (Include Arrear / Legacy)',
        folder: 'Context Scope',
      },
    ]
  }, [effectiveMatrix, academicYear, term, contextualCourses.availableSchemes])

  const scopedStaff = useMemo(() => {
    if (!isDeptScopedChair || !governanceScope?.allowedUnitIds?.length) return staff
    const allowed = new Set(governanceScope.allowedUnitIds)
    const filtered = staff.filter((s) => s.academic_unit_id && allowed.has(s.academic_unit_id))
    return filtered.length > 0 ? filtered : staff
  }, [staff, isDeptScopedChair, governanceScope])

  const staffFolderOptions = useMemo(() => buildStaffFolderOptions(scopedStaff), [scopedStaff])

  const scopeFilteredNominations = useMemo(() => {
    if (!isDeptScopedChair || !governanceScope) return nominations
    const allowedCourseSet = new Set(contextualCourses.filteredCourses.map((c) => c.course_code))
    const allowedUnitSet = new Set(governanceScope.allowedUnitIds ?? [])
    const lockedDeptLower = (lockedDepartmentName ?? '').trim().toLowerCase()
    const prefSet = new Set(
      (Array.isArray(preferredDept) ? preferredDept : preferredDept ? [preferredDept] : []).map((p) =>
        p.trim().toLowerCase()
      )
    )
    return nominations.filter((n) => {
      if (n.academic_unit_id && allowedUnitSet.has(n.academic_unit_id)) return true
      if (n.course_code && allowedCourseSet.has(n.course_code)) return true
      const d = (n.department_name || '').trim().toLowerCase()
      if (lockedDeptLower && d === lockedDeptLower) return true
      if (d && prefSet.has(d)) return true
      return false
    })
  }, [nominations, isDeptScopedChair, governanceScope, contextualCourses.filteredCourses, lockedDepartmentName, preferredDept])

  const departments = useMemo(
    () => Array.from(new Set(scopeFilteredNominations.map((n) => n.department_name))).sort(),
    [scopeFilteredNominations]
  )

  const nominatedCourses = useMemo(
    () => Array.from(new Set(scopeFilteredNominations.map((n) => n.course_code))).sort(),
    [scopeFilteredNominations]
  )

  const deptScopedNoms = useMemo(
    () =>
      scopeFilteredNominations.filter(
        (n) =>
          (deptFilter === 'ALL' || n.department_name === deptFilter) &&
          (courseTableFilter === 'ALL' || n.course_code === courseTableFilter)
      ),
    [scopeFilteredNominations, deptFilter, courseTableFilter]
  )

  const trackerStats = useMemo(() => {
    let pendingCoe = 0
    let approved = 0
    let accepted = 0
    let declined = 0
    let submitted = 0
    for (const n of deptScopedNoms) {
      const resp = n.faculty_response_status ?? 'PENDING'
      const isSub = Boolean(n.paper_submitted || n.is_received)
      if (!n.is_selected) pendingCoe += 1
      else approved += 1
      if (resp === 'ACCEPTED') accepted += 1
      if (resp === 'DECLINED') declined += 1
      if (isSub) submitted += 1
    }
    return { total: deptScopedNoms.length, pendingCoe, approved, accepted, declined, submitted }
  }, [deptScopedNoms])

  const filteredNoms = useMemo(() => {
    return deptScopedNoms.filter((n) => {
      const resp = n.faculty_response_status ?? 'PENDING'
      const isSub = Boolean(n.paper_submitted || n.is_received)
      if (statusFilter === 'PENDING_COE') return !n.is_selected
      if (statusFilter === 'APPROVED') return n.is_selected
      if (statusFilter === 'ACCEPTED') return resp === 'ACCEPTED'
      if (statusFilter === 'DECLINED') return resp === 'DECLINED'
      if (statusFilter === 'SUBMITTED') return isSub
      return true
    })
  }, [deptScopedNoms, statusFilter])

  const panelCourseCode =
    courseTableFilter !== 'ALL' ? courseTableFilter : selectedCourse?.course_code || nominatedCourses[0] || ''

  const panelNomsForCourse = useMemo(
    () => scopeFilteredNominations.filter((n) => n.course_code === panelCourseCode),
    [scopeFilteredNominations, panelCourseCode]
  )

  const handlePickInternalStaff = (sid: string) => {
    setSelectedStaffId(sid)
    const found = scopedStaff.find((s) => s.id === sid)
    if (found) {
      setSetterName(found.full_name)
      setDesignation(found.designation || 'Assistant Professor')
      setEmail(found.email || '')
      setMobile(found.phone || '')
      setCollegeName(institutionName)
      if (!isDeptScopedChair && !departmentName) {
        setDepartmentName(found.unit_name || found.department_label || found.branch_label || 'General')
      }
    }
  }

  const invalidateNominations = () => {
    queryClient.invalidateQueries({ queryKey: ['boe_nominations', institutionId] })
  }

  const addNominationMutation = useMutation({
    mutationFn: async () => {
      const crs = courses.find((c) => c.id === courseId)
      if (!crs) throw new Error('Select a course first.')
      if (!setterName.trim() || !email.trim()) {
        throw new Error('Nominee Name and Email are required.')
      }
      const st = selectedStaffId ? scopedStaff.find((s) => s.id === selectedStaffId) : null
      const resolvedDept = isCoeDirectOmr
        ? 'COE Internal'
        : (lockedDepartmentName && isDeptScopedChair ? lockedDepartmentName : departmentName.trim()) ||
          crs.unit_name ||
          crs.unit_code ||
          'General'
      const resolvedUnitId =
        (isDeptScopedChair && lockedUnitId) || selectedUnitId || crs.academic_unit_id || st?.academic_unit_id || null
      const parsedScheme = Number(schemeYearOverride) || selectedCourseMeta?.primaryScheme || null

      const { error } = await supabase.from('boe_nominations').insert({
        institution_id: institutionId,
        exam_cycle_id: cycle?.id ?? null,
        academic_year: academicYear,
        term,
        scheme_year: parsedScheme,
        program_level: programLevelOverride || selectedCourseMeta?.primaryProgramLevel || 'UG',
        semester_number: selectedCourseMeta?.primarySemester ?? null,
        course_id: crs.id,
        course_code: crs.course_code,
        academic_unit_id: resolvedUnitId,
        department_name: resolvedDept,
        faculty_type: isCoeDirectOmr ? 'Internal' : facultyType,
        staff_profile_id: st?.id ?? null,
        faculty_code: st?.employee_code ?? null,
        setter_name: setterName.trim(),
        designation: designation.trim() || 'Professor',
        college_name: facultyType === 'Internal' || isCoeDirectOmr ? resolvedDept : collegeName.trim(),
        college_address: collegeAddress.trim(),
        mobile: mobile.trim(),
        email: email.trim().toLowerCase(),
        nomination_status: 'SUBMITTED',
        faculty_response_status: 'PENDING',
        is_selected: isCoeDirectOmr && canCoeApprove,
        created_by: session?.user.id ?? null,
        updated_by: session?.user.id ?? null,
      })
      if (error) {
        if (error.message.includes('academic_year') || error.message.includes('scheme_year')) {
          throw new Error(
            'Run supabase/migrations/0072_scheme_context_and_ay_boe_panels.sql in Supabase SQL Editor to enable AY + Scheme Year BOE Panels.'
          )
        }
        throw error
      }
      return `${crs.course_code} (${facultyType}) — ${setterName.trim()}`
    },
    onSuccess: (summary) => {
      setErrorMsg(null)
      setNotice(`Added to AY ${academicYear} (${term}) BOE Panel: ${summary}.`)
      setSetterName('')
      setEmail('')
      setMobile('')
      setCollegeName('')
      setCollegeAddress('')
      setSelectedStaffId('')
      invalidateNominations()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Nomination failed'),
  })

  const toggleApprovalMutation = useMutation({
    mutationFn: async ({ id, nextSelected }: { id: string; nextSelected: boolean }) => {
      const { error } = await supabase
        .from('boe_nominations')
        .update({ is_selected: nextSelected, updated_by: session?.user.id ?? null })
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: invalidateNominations,
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Approval toggle failed'),
  })

  const deleteNominationMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('boe_nominations')
        .delete()
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: () => {
      setNotice('Nomination removed.')
      invalidateNominations()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Delete failed'),
  })

  const resetExportMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('boe_nominations')
        .update({ is_exported: false, updated_by: session?.user.id ?? null })
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: invalidateNominations,
  })

  const handleExportMailMergeCsv = async () => {
    const pending = scopeFilteredNominations.filter(
      (n) => n.is_selected && !n.is_exported && (n.faculty_response_status ?? 'PENDING') !== 'DECLINED'
    )
    if (pending.length === 0) {
      setErrorMsg('No newly approved non-declined setters waiting for Mail Merge export.')
      return
    }
    if (!window.confirm(`Generate 15-day secure links and export Mail Merge CSV for ${pending.length} setters?`)) {
      return
    }

    setIsExporting(true)
    setErrorMsg(null)
    try {
      const header =
        'Ref_No,Date,Setter_Name,Designation,Department,College_Name,Address,Mobile,Email,Faculty_Type,ODD_EVEN,AY,Dept_AMC,Exam_Type,Program,Semester,Course_Code,Course_Name,Last_date,Duration,Max_Marks,Access_Link'
      const rows: string[] = [header]
      const todayStr = new Date().toLocaleDateString('en-IN')
      const dueStr = new Date(Date.now() + 7 * 86400_000).toLocaleDateString('en-IN')
      const exportedIds: string[] = []

      for (const nom of pending) {
        let token = nom.access_token
        const expired = !nom.token_expires_at || new Date(nom.token_expires_at) <= new Date()
        if (!token || expired) {
          token = crypto.randomUUID()
          const exp = new Date(Date.now() + 15 * 86400_000).toISOString()
          const { error } = await supabase
            .from('boe_nominations')
            .update({ access_token: token, token_expires_at: exp, updated_by: session?.user.id ?? null })
            .eq('id', nom.id)
          if (error) throw error
        }

        const link = `${window.location.origin}/setter-drafter?token=${token}`
        const crs = courseByCode.get(nom.course_code)
        const ay = nom.academic_year || academicYear
        const nomTerm = nom.term || term
        const examType = cycle?.cycle_type ?? 'REGULAR'
        const refNo = `${institutionName.slice(0, 3).toUpperCase()}/COE/${ay}/${nom.course_code}`

        rows.push(
          [
            refNo,
            todayStr,
            nom.setter_name,
            nom.designation,
            nom.department_name,
            nom.college_name || institutionName,
            nom.college_address,
            nom.mobile,
            nom.email,
            nom.faculty_type,
            nomTerm,
            ay,
            nom.department_name,
            examType,
            nom.program_level || 'UG',
            nom.semester_number ? String(nom.semester_number) : '',
            nom.course_code,
            crs?.title ?? nom.course_code,
            dueStr,
            '3',
            '100',
            link,
          ]
            .map(escapeCsvCell)
            .join(',')
        )
        exportedIds.push(nom.id)
      }

      if (exportedIds.length > 0) {
        await supabase
          .from('boe_nominations')
          .update({ is_exported: true, updated_by: session?.user.id ?? null })
          .in('id', exportedIds)
      }

      const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `Setter_Mail_Merge_${academicYear}_${term}.csv`
      a.click()
      URL.revokeObjectURL(url)

      setNotice(`Exported Mail Merge CSV with 15-day secure links for ${exportedIds.length} setters.`)
      invalidateNominations()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Mail Merge export failed')
    } finally {
      setIsExporting(false)
    }
  }

  const handleExportBlueprintJson = () => {
    const approved = scopeFilteredNominations.filter(
      (n) => n.is_selected && (n.faculty_response_status ?? 'PENDING') !== 'DECLINED'
    )
    const blueprint = {
      context: {
        academic_year: academicYear,
        term,
        cycle_code: cycle?.code ?? null,
      },
      approved_qps: approved.map((n) => {
        const crs = courseByCode.get(n.course_code)
        const format =
          crs?.course_type === 'OMR'
            ? 'OMR'
            : n.department_name.toUpperCase().includes('MBA') || n.department_name.toUpperCase().includes('MANAGEMENT')
              ? 'MBA'
              : 'STANDARD'
        return {
          course_code: n.course_code,
          course_title: crs?.title ?? n.course_code,
          scheme_year: n.scheme_year ?? null,
          program_level: n.program_level ?? 'UG',
          format,
          setter_name: n.setter_name,
          setter_email: n.email,
          department: n.department_name,
          faculty_response_status: n.faculty_response_status ?? 'PENDING',
        }
      }),
    }
    const blob = new Blob([JSON.stringify(blueprint, null, 2)], { type: 'application/json;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `BOE_Blueprint_${academicYear}_${term}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const printBoePanelPdf = async (targetCourseCode: string) => {
    const rows = scopeFilteredNominations.filter((n) => n.course_code === targetCourseCode)
    if (rows.length === 0) {
      setErrorMsg(`No nominees found for ${targetCourseCode} to print BOE Panel.`)
      return
    }
    const branding = await fetchInstitutionBranding(institutionId, institutionName)
    const sigMap = await signPrivateAssets([branding.coe_signature_path])
    const coeSigUrl = branding.coe_signature_path ? (sigMap.get(branding.coe_signature_path) ?? null) : null

    const crs = courseByCode.get(targetCourseCode)
    const sample = rows[0]
    const extRows = rows.filter((r) => r.faculty_type === 'External')
    const intRows = rows.filter((r) => r.faculty_type === 'Internal')
    const schemeLabel = sample.scheme_year ? `${sample.scheme_year}` : (schemeYearOverride || '—')
    const progLabel = sample.program_level || programLevelOverride || 'UG'
    const deptLabel = sample.department_name || departmentName || 'Department'

    const renderTableRows = (list: BoeNominationRow[], isExternal: boolean) => {
      if (list.length === 0) {
        return `<tr><td colspan="5" style="text-align:center;color:#64748b;padding:10px">No ${isExternal ? 'external' : 'internal'} nominees added yet.</td></tr>`
      }
      return list
        .map(
          (r) => `<tr>
            <td>${escapeHtml(r.setter_name)}</td>
            <td>${escapeHtml(r.designation)}</td>
            <td>${escapeHtml(isExternal ? r.college_name || '—' : r.department_name || r.college_name || '—')}</td>
            <td>${escapeHtml(r.mobile || '—')}</td>
            <td>${escapeHtml(r.email)}</td>
          </tr>`
        )
        .join('')
    }

    openBrandedPrintWindow({
      title: `BOE_Panel_${targetCourseCode}_${academicYear}_${term}`,
      landscape: false,
      branding,
      watermarkMode: 'per-page',
      bodyHtml: `<section class="page">
        ${renderWatermarkHtml(branding, 'per-page')}
        <div class="doc-body" style="padding:12px">
          ${renderBrandedHeaderHtml(branding, 'BOARD OF EXAMINERS (BOE) PANEL')}
          <div style="margin:10px 0 14px;padding:8px 10px;border:1px solid #cbd5e1;background:#f8fafc;font-size:11px;line-height:1.6">
            <div><strong>Department:</strong> ${escapeHtml(deptLabel)} &nbsp;&nbsp;|&nbsp;&nbsp; <strong>Academic Year:</strong> ${escapeHtml(academicYear)} (${escapeHtml(term)})</div>
            <div><strong>Course:</strong> ${escapeHtml(targetCourseCode)} — ${escapeHtml(crs?.title ?? targetCourseCode)} &nbsp;&nbsp;|&nbsp;&nbsp; <strong>Scheme:</strong> ${escapeHtml(schemeLabel)} &nbsp;|&nbsp; <strong>Program:</strong> ${escapeHtml(progLabel)}</div>
          </div>

          <h3 style="font-size:11.5px;font-weight:700;letter-spacing:0.4px;margin:14px 0 6px;color:#0f172a;text-transform:uppercase">External Nominees (${extRows.length})</h3>
          <table style="margin-bottom:16px">
            <thead>
              <tr>
                <th style="width:22%">Name</th>
                <th style="width:18%">Designation</th>
                <th style="width:25%">College / Organization</th>
                <th style="width:14%">Mobile</th>
                <th style="width:21%">Email</th>
              </tr>
            </thead>
            <tbody>${renderTableRows(extRows, true)}</tbody>
          </table>

          <h3 style="font-size:11.5px;font-weight:700;letter-spacing:0.4px;margin:14px 0 6px;color:#0f172a;text-transform:uppercase">Internal Nominees (${intRows.length})</h3>
          <table>
            <thead>
              <tr>
                <th style="width:22%">Name</th>
                <th style="width:18%">Designation</th>
                <th style="width:25%">Department</th>
                <th style="width:14%">Mobile</th>
                <th style="width:21%">Email</th>
              </tr>
            </thead>
            <tbody>${renderTableRows(intRows, false)}</tbody>
          </table>

          <div class="signatures" style="margin-top:52px">
            <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Signature of BOE Chairperson</span></div>
            ${renderSignatureBlockHtml('Signature of COE', canCoeApprove ? coeSigUrl : null)}
          </div>
        </div>
      </section>`,
    })
  }

  const printAppointmentOrder = async (nom: BoeNominationRow) => {
    const branding = await fetchInstitutionBranding(institutionId, institutionName)
    const sigMap = await signPrivateAssets([branding.coe_signature_path])
    const coeSigUrl = branding.coe_signature_path ? (sigMap.get(branding.coe_signature_path) ?? null) : null
    const crs = courseByCode.get(nom.course_code)
    const link = nom.access_token ? `${window.location.origin}/setter-drafter?token=${nom.access_token}` : null

    openBrandedPrintWindow({
      title: `Appointment_Order_${nom.course_code}_${nom.setter_name}`,
      landscape: false,
      branding,
      watermarkMode: 'per-page',
      bodyHtml: `<section class="page">
        ${renderWatermarkHtml(branding, 'per-page')}
        <div class="doc-body" style="padding:10px">
          ${renderBrandedHeaderHtml(branding, 'OFFICIAL QUESTION PAPER SETTER APPOINTMENT ORDER')}
          <p style="text-align:right;font-weight:600">Date: ${new Date().toLocaleDateString('en-IN')}</p>
          <p><strong>To,</strong><br/>
            <strong>${escapeHtml(nom.setter_name)}</strong><br/>
            ${escapeHtml(nom.designation)}<br/>
            ${escapeHtml(nom.college_name || institutionName)}<br/>
            ${nom.college_address ? `${escapeHtml(nom.college_address)}<br/>` : ''}
            Email: ${escapeHtml(nom.email)}
          </p>
          <p style="margin-top:16px"><strong>Subject:</strong> Appointment as Question Paper Setter for <strong>${escapeHtml(nom.course_code)} — ${escapeHtml(crs?.title ?? '')}</strong> (AY ${escapeHtml(nom.academic_year || academicYear)} · ${escapeHtml(nom.term || term)}${nom.scheme_year ? ` · ${nom.scheme_year} Scheme` : ''})</p>
          <p style="line-height:1.6">Dear Professor,<br/><br/>
          By the direction of the Controller of Examinations, you are hereby appointed as the Question Paper Setter for the above-mentioned course in the Department of <strong>${escapeHtml(nom.department_name)}</strong>.<br/><br/>
          Kindly prepare the Question Paper and Scheme of Evaluation adhering to the autonomous syllabus and CO–Bloom's distribution, and treat this appointment as strictly confidential.</p>
          ${link ? `<p style="background:#f8fafc;border:1px solid #cbd5e1;padding:8px;font-size:10px"><strong>Encrypted Online Submission Link (Valid 15 Days):</strong><br/><span style="font-family:monospace">${escapeHtml(link)}</span></p>` : ''}
          <div class="signatures" style="margin-top:40px">
            <div class="sig-col"></div>
            ${renderSignatureBlockHtml('Controller of Examinations', coeSigUrl)}
          </div>
        </div>
      </section>`,
    })
  }

  const unitOptions: OpenBookOption[] = useMemo(
    () =>
      units.map((u) => ({
        value: u.id,
        label: `${u.code} — ${u.name}`,
        folder: 'Departments',
        searchText: `${u.code} ${u.name}`.toLowerCase(),
      })),
    [units]
  )

  return (
    <div className="space-y-5">
      {notice && (
        <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          {errorMsg}
        </div>
      )}

      {canNominate && (
        <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Plus className="h-4 w-4 text-indigo-600" />
                {canCoeApprove
                  ? `BOE Panel & Setter Appointments — AY ${academicYear} (${term})`
                  : `Department BOE Panel Nominations — AY ${academicYear} (${term})`}
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {isDeptScopedChair
                  ? `Scoped strictly to your assigned department (${lockedDepartmentName || 'Assigned BOE Board'}) · AY-based panel (no legacy cycle needed).`
                  : 'AY-scoped BOE Panel: nominate External & Internal examiners per running Scheme Year course and export the signed BOE Panel PDF.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              {!isCoeDirectOmr && (
                <label className="inline-flex items-center gap-1.5 text-slate-600">
                  <input
                    type="checkbox"
                    checked={showAllCoursesOverride}
                    onChange={(e) => setShowAllCoursesOverride(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Include Lab/Non-SEE ({courses.length})
                </label>
              )}
              {canCoeApprove && (
                <label className="inline-flex items-center gap-1.5 font-medium text-purple-800">
                  <input
                    type="checkbox"
                    checked={isCoeDirectOmr}
                    onChange={(e) => {
                      setIsCoeDirectOmr(e.target.checked)
                      if (e.target.checked) setFacultyType('Internal')
                    }}
                    className="rounded border-purple-400 text-purple-600"
                  />
                  <CheckSquare className="h-3.5 w-3.5" />
                  Direct COE OMR (Auto-Approve)
                </label>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
            <div className="md:col-span-4">
              <label className="block font-medium text-slate-700 mb-1">1. Scheme Year Context</label>
              <OpenBookSelect
                value={String(schemeFilter)}
                onChange={(v) => {
                  if (!v || v === 'ACTIVE_CONTEXT') setSchemeFilter('ACTIVE_CONTEXT')
                  else if (v === 'ALL') setSchemeFilter('ALL')
                  else setSchemeFilter(Number(v))
                }}
                options={schemeFilterOptions}
                priorityFolder="Context Scope"
                allowClear={false}
                searchPlaceholder="Filter scheme year..."
              />
            </div>

            <div className="md:col-span-5">
              <label className="block font-medium text-slate-700 mb-1">
                2. Running Course *{' '}
                <span className="font-normal text-slate-400">
                  ({contextualCourses.filteredCourses.length} in context)
                </span>
              </label>
              <OpenBookSelect
                value={courseId}
                onChange={setCourseId}
                options={contextualCourses.options}
                priorityFolder={preferredDept || departmentName || null}
                placeholder="Open department folder & select course..."
                searchPlaceholder="Search course code, title, scheme, or sem..."
                emptyText="No courses match this Scheme Year & Dept scope. Switch Scheme Context to 'All Schemes' if needed."
              />
            </div>

            <div className="md:col-span-3">
              <label className="block font-medium text-slate-700 mb-1">
                3. Department {isDeptScopedChair && <Lock className="inline h-3 w-3 text-indigo-600 ml-0.5" />}
              </label>
              {isDeptScopedChair ? (
                <input
                  type="text"
                  disabled
                  value={lockedDepartmentName || departmentName || 'Assigned Department'}
                  className="w-full rounded-md border border-indigo-200 bg-indigo-50/50 px-2.5 py-1.5 font-semibold text-indigo-950"
                />
              ) : units.length > 0 && !isCoeDirectOmr ? (
                <OpenBookSelect
                  value={selectedUnitId}
                  onChange={(uid) => {
                    setSelectedUnitId(uid)
                    const u = units.find((x) => x.id === uid)
                    if (u) setDepartmentName(u.name)
                  }}
                  options={unitOptions}
                  placeholder={departmentName || 'Select department...'}
                  searchPlaceholder="Search department..."
                />
              ) : (
                <input
                  type="text"
                  disabled={isCoeDirectOmr}
                  placeholder="e.g. Electronics & Communication"
                  value={isCoeDirectOmr ? 'COE Internal' : departmentName}
                  onChange={(e) => setDepartmentName(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                />
              )}
            </div>
          </div>

          {selectedCourse && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-indigo-200 bg-indigo-50/40 px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-bold text-indigo-950">{selectedCourse.course_code}</span>
                <span className="text-slate-700">{selectedCourse.title}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                  Scheme:
                  <input
                    type="number"
                    min={10}
                    max={99}
                    value={schemeYearOverride}
                    onChange={(e) => setSchemeYearOverride(e.target.value)}
                    placeholder="26"
                    className="w-14 rounded border border-indigo-300 bg-white px-1.5 py-0.5 font-mono text-center font-bold text-indigo-900"
                  />
                </label>
                <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                  Program:
                  <input
                    type="text"
                    value={programLevelOverride}
                    onChange={(e) => setProgramLevelOverride(e.target.value.toUpperCase())}
                    className="w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-center uppercase"
                  />
                </label>
                {selectedCourseMeta?.primarySemester && (
                  <span className="rounded bg-white border border-slate-200 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                    Sem {selectedCourseMeta.primarySemester}
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="pt-1 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-md border border-slate-300 bg-slate-50 p-0.5">
                <button
                  type="button"
                  disabled={isCoeDirectOmr}
                  onClick={() => setFacultyType('External')}
                  className={cn(
                    'rounded px-3 py-1 font-semibold transition',
                    facultyType === 'External' ? 'bg-rose-600 text-white' : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  External Nominee
                </button>
                <button
                  type="button"
                  onClick={() => setFacultyType('Internal')}
                  className={cn(
                    'rounded px-3 py-1 font-semibold transition',
                    facultyType === 'Internal' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  Internal Nominee
                </button>
              </div>
              <span className="text-[11px] text-slate-500">
                {facultyType === 'External'
                  ? 'Enter Name, Designation, College/Organization, Mobile & Email.'
                  : 'Pick an Internal Faculty member to auto-fill Name, Designation, Dept, Mobile & Email.'}
              </span>
            </div>

            {facultyType === 'Internal' && (
              <div className="max-w-lg">
                <label className="block font-medium text-emerald-800 mb-1">
                  Pick Internal Faculty (Auto-Fill)
                </label>
                <OpenBookSelect
                  value={selectedStaffId}
                  onChange={handlePickInternalStaff}
                  options={staffFolderOptions}
                  priorityFolder={preferredDept || departmentName || null}
                  placeholder="-- Open department folder & pick internal faculty --"
                  searchPlaceholder="Search faculty name, code, or department..."
                />
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Name *</label>
                <input
                  type="text"
                  value={setterName}
                  onChange={(e) => setSetterName(e.target.value)}
                  placeholder="Dr. Ananya Rao"
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Designation</label>
                <input
                  type="text"
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  placeholder="Professor"
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  {facultyType === 'External' ? 'College / Organization' : 'Department'}
                </label>
                <input
                  type="text"
                  value={facultyType === 'External' ? collegeName : departmentName}
                  onChange={(e) =>
                    facultyType === 'External'
                      ? setCollegeName(e.target.value)
                      : !isDeptScopedChair && setDepartmentName(e.target.value)
                  }
                  disabled={facultyType === 'Internal' && isDeptScopedChair}
                  placeholder={facultyType === 'External' ? 'RVCE / BMSCE / VTU' : 'ECE'}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Mobile</label>
                <input
                  type="text"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="98XXXXXXXX"
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Email *</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="examiner@college.edu"
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            </div>

            {facultyType === 'External' ? (
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex-1 min-w-[240px]">
                  <label className="block font-medium text-slate-600 mb-1">
                    College Address (Optional — printed on COE Appointment Orders)
                  </label>
                  <input
                    type="text"
                    value={collegeAddress}
                    onChange={(e) => setCollegeAddress(e.target.value)}
                    placeholder="City / Postal Address (optional)"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <button
                  type="button"
                  disabled={addNominationMutation.isPending}
                  onClick={() => addNominationMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {addNominationMutation.isPending ? 'Saving...' : 'Add External Nominee'}
                </button>
              </div>
            ) : (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={addNominationMutation.isPending}
                  onClick={() => addNominationMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {addNominationMutation.isPending ? 'Saving...' : 'Add Internal Nominee'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5 text-xs">
        {(
          [
            { id: 'ALL', label: 'Total Nominated', val: trackerStats.total, cls: 'border-slate-200 bg-white text-slate-900' },
            { id: 'PENDING_COE', label: 'Awaiting COE', val: trackerStats.pendingCoe, cls: 'border-amber-200 bg-amber-50/60 text-amber-900' },
            { id: 'APPROVED', label: 'COE Approved', val: trackerStats.approved, cls: 'border-indigo-200 bg-indigo-50/60 text-indigo-900' },
            { id: 'ACCEPTED', label: 'Faculty Accepted', val: trackerStats.accepted, cls: 'border-sky-200 bg-sky-50/60 text-sky-900' },
            { id: 'DECLINED', label: 'Declined (Replace)', val: trackerStats.declined, cls: 'border-red-200 bg-red-50/70 text-red-800' },
            { id: 'SUBMITTED', label: 'Paper Submitted', val: trackerStats.submitted, cls: 'border-emerald-200 bg-emerald-50/60 text-emerald-900' },
          ] as const
        ).map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={() => setStatusFilter(card.id)}
            className={cn(
              'text-left rounded-lg border p-2.5 transition',
              card.cls,
              statusFilter === card.id && 'ring-2 ring-indigo-500'
            )}
          >
            <p className="text-[10px] font-bold uppercase opacity-75">{card.label}</p>
            <p className="text-lg font-extrabold mt-0.5">{card.val}</p>
          </button>
        ))}
      </div>

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Users className="h-4 w-4 text-indigo-600" />
            <span className="font-semibold text-slate-800">
              AY {academicYear} ({term}) BOE Panel ({filteredNoms.length})
            </span>

            {!isDeptScopedChair && (
              <OpenBookSelect
                value={deptFilter}
                onChange={(v) => setDeptFilter(v || 'ALL')}
                options={[
                  { value: 'ALL', label: 'All Departments', folder: 'Departments' },
                  ...departments.map((d) => ({ value: d, label: d, folder: 'Departments' })),
                ]}
                allowClear={false}
                className="min-w-[180px]"
                searchPlaceholder="Filter department..."
              />
            )}

            <OpenBookSelect
              value={courseTableFilter}
              onChange={(v) => setCourseTableFilter(v || 'ALL')}
              options={[
                { value: 'ALL', label: 'All Courses', folder: 'Courses' },
                ...nominatedCourses.map((code) => ({
                  value: code,
                  label: `${code}${courseByCode.get(code)?.title ? ` — ${courseByCode.get(code)?.title}` : ''}`,
                  folder: 'Courses',
                })),
              ]}
              allowClear={false}
              className="min-w-[200px]"
              searchPlaceholder="Filter course..."
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {panelCourseCode && panelNomsForCourse.length > 0 && (
              <button
                type="button"
                onClick={() => void printBoePanelPdf(panelCourseCode)}
                className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-100"
              >
                <FileText className="h-3.5 w-3.5" />
                Print BOE Panel PDF ({panelCourseCode})
              </button>
            )}

            {canCoeApprove && (
              <>
                <button
                  type="button"
                  onClick={handleExportBlueprintJson}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  <FileJson className="h-3.5 w-3.5" />
                  Blueprint JSON
                </button>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={handleExportMailMergeCsv}
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <DownloadCloud className="h-3.5 w-3.5" />
                  {isExporting ? 'Generating Links...' : 'Export New Appointments (CSV)'}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/70 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-3 py-2.5">Course · Scheme · Dept</th>
                <th className="px-3 py-2.5">Nominee</th>
                <th className="px-3 py-2.5">Category / Affiliation</th>
                <th className="px-3 py-2.5">Pipeline Status</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredNoms.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    No BOE nominees added for AY {academicYear} ({term}) under this filter yet.
                  </td>
                </tr>
              ) : (
                filteredNoms.map((n) => {
                  const resp = n.faculty_response_status ?? 'PENDING'
                  const isSub = Boolean(n.paper_submitted || n.is_received)
                  const canDeleteRow = canCoeApprove || (!n.is_selected && !isSub) || resp === 'DECLINED'
                  return (
                    <tr
                      key={n.id}
                      className={
                        resp === 'DECLINED'
                          ? 'bg-red-50/40'
                          : isSub
                            ? 'bg-emerald-50/40'
                            : n.is_selected
                              ? 'bg-indigo-50/20'
                              : ''
                      }
                    >
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-indigo-900">{n.course_code}</span>
                          {n.scheme_year && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-700">
                              {n.scheme_year}S{n.program_level ? ` · ${n.program_level}` : ''}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500">{n.department_name}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-slate-900">
                          {n.setter_name}{' '}
                          <span className="font-normal text-slate-500">({n.designation})</span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {n.email}
                          {n.mobile ? ` · ${n.mobile}` : ''}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={cn(
                            'rounded px-1.5 py-0.5 text-[10px] font-bold uppercase',
                            n.faculty_type === 'External'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                          )}
                        >
                          {n.faculty_type}
                        </span>
                        <p className="text-[11px] text-slate-500 truncate max-w-[180px] mt-0.5">
                          {n.college_name || institutionName}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1 items-center">
                          <span
                            className={cn(
                              'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                              n.is_selected ? 'bg-indigo-100 text-indigo-800' : 'bg-amber-100 text-amber-800'
                            )}
                          >
                            {n.is_selected ? 'COE Approved' : 'Pending COE'}
                          </span>
                          {resp === 'ACCEPTED' && (
                            <span className="rounded-full bg-sky-100 text-sky-800 px-2 py-0.5 text-[10px] font-bold">
                              Accepted
                            </span>
                          )}
                          {resp === 'DECLINED' && (
                            <span className="rounded-full bg-red-100 text-red-800 px-2 py-0.5 text-[10px] font-bold">
                              Declined
                            </span>
                          )}
                          {isSub && (
                            <span className="rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[10px] font-bold">
                              {n.paper_submitted ? 'Submitted in Vault' : 'Received'}
                            </span>
                          )}
                        </div>
                        {resp === 'DECLINED' && n.faculty_decline_reason && (
                          <p
                            className="text-[10px] text-red-700 mt-0.5 max-w-[220px] truncate"
                            title={n.faculty_decline_reason}
                          >
                            Reason: {n.faculty_decline_reason}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                          <button
                            type="button"
                            onClick={() => void printBoePanelPdf(n.course_code)}
                            className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2 py-1 text-[11px] font-medium text-indigo-900 hover:bg-indigo-100"
                          >
                            <FileText className="h-3 w-3" />
                            Panel PDF
                          </button>
                          {canCoeApprove && (
                            <button
                              type="button"
                              onClick={() => void printAppointmentOrder(n)}
                              className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                            >
                              <Printer className="h-3 w-3" />
                              Order PDF
                            </button>
                          )}
                          {canCoeApprove && (
                            <button
                              type="button"
                              onClick={() =>
                                toggleApprovalMutation.mutate({ id: n.id, nextSelected: !n.is_selected })
                              }
                              className={
                                n.is_selected
                                  ? 'rounded border border-red-300 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700'
                                  : 'rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700'
                              }
                            >
                              {n.is_selected ? 'Revoke' : 'Approve'}
                            </button>
                          )}
                          {canCoeApprove && n.is_selected && n.is_exported && (
                            <button
                              type="button"
                              onClick={() => resetExportMutation.mutate(n.id)}
                              className="inline-flex items-center gap-0.5 text-[10px] text-slate-500 underline hover:text-slate-800"
                              title="Re-include in next Mail Merge CSV export"
                            >
                              <RefreshCcw className="h-2.5 w-2.5" /> Reset
                            </button>
                          )}
                          {canNominate && canDeleteRow && (
                            <button
                              type="button"
                              title="Remove nomination"
                              onClick={() => {
                                if (window.confirm(`Remove nomination of ${n.setter_name} for ${n.course_code}?`)) {
                                  deleteNominationMutation.mutate(n.id)
                                }
                              }}
                              className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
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
  )
}
