import { getDefaultAcademicYear } from '@/utils/academicYear'
import { useMemo, useState } from 'react'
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
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { OpenBookSelect, buildCourseFolderOptions, buildStaffFolderOptions } from '@/components/OpenBookSelect'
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
  unit_code?: string | null
  unit_name?: string | null
}

interface StaffOption {
  id: string
  employee_code: string
  full_name: string
  email: string | null
  designation: string
  department_label: string | null
  branch_label: string | null
}

interface Props {
  institutionId: string
  institutionName: string
  cycle: ExamCycle | null
  courses: CourseOption[]
  staff: StaffOption[]
  nominations: BoeNominationRow[]
  preferredDept?: string | string[] | null
  canNominate: boolean
  canCoeApprove: boolean
}

type TrackerFilter = 'ALL' | 'PENDING_COE' | 'APPROVED' | 'ACCEPTED' | 'DECLINED' | 'SUBMITTED'

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ').trim()
  return `"${s.replace(/"/g, '""')}"`
}

/**
 * Matches amc-bos-boe-portal QP-setting course eligibility rule:
 * Excludes Non-Credit, Project, Internship, Seminar, OMR, Online, and Lab courses,
 * EXCEPT Mechanical / Engineering Drawing CAED subjects (which require descriptive QP setting).
 */
function isCourseEligibleForSeeQp(c: CourseOption): boolean {
  const code = c.course_code.toUpperCase()
  const title = c.title.toUpperCase()
  const type = (c.course_type || '').toUpperCase().trim()

  // Explicit Mechanical / Engineering Drawing CAED exception
  if (/CAED|CED[A-Z0-9]*\d|COMPUTER[- ]?AIDED.*DRAWING|ENGINEERING DRAWING/.test(`${code} ${title}`)) {
    return true
  }

  // Exclude Non-Credit, Project, Internship, Seminar, OMR, Online, and Lab categories
  if (['NON CREDIT', 'NON_CREDIT', 'NC', 'AUDIT', 'PROJECT', 'PRJ', 'INTERNSHIP', 'SEMINAR', 'OMR', 'ONLINE', 'LAB', 'LABORATORY', 'PRACTICAL'].includes(type)) {
    return false
  }
  if (/\b(LAB|LABORATORY|PROJECT|MINI[- ]?PROJECT|INTERNSHIP|SEMINAR|SOFT SKILLS|CONSTITUTION|KANNADA|NSS|YOGA|PHYSICAL EDUCATION)\b/.test(title)) {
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
  cycle,
  courses,
  staff,
  nominations,
  preferredDept,
  canNominate,
  canCoeApprove,
}: Props) {
  const queryClient = useQueryClient()
  const { session } = useAppStore()

  const [courseId, setCourseId] = useState('')
  const [departmentName, setDepartmentName] = useState('')
  const [facultyType, setFacultyType] = useState<'Internal' | 'External'>('External')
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
  const [statusFilter, setStatusFilter] = useState<TrackerFilter>('ALL')
  const [isExporting, setIsExporting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const courseByCode = useMemo(() => {
    const map = new Map<string, CourseOption>()
    for (const c of courses) map.set(c.course_code, c)
    return map
  }, [courses])

  const eligibleCourses = useMemo(() => {
    if (isCoeDirectOmr) {
      return courses.filter(
        (c) => c.course_type.toUpperCase() === 'OMR' || /1BKSK|1BKBK|1BENG|1BICO|OMR/i.test(c.course_code)
      )
    }
    if (showAllCoursesOverride) return courses
    return courses.filter(isCourseEligibleForSeeQp)
  }, [courses, isCoeDirectOmr, showAllCoursesOverride])

  const eligibleCourseFolderOptions = useMemo(() => buildCourseFolderOptions(eligibleCourses), [eligibleCourses])
  const staffFolderOptions = useMemo(() => buildStaffFolderOptions(staff), [staff])

  const departments = useMemo(
    () => Array.from(new Set(nominations.map((n) => n.department_name))).sort(),
    [nominations]
  )

  const deptScopedNoms = useMemo(
    () => nominations.filter((n) => deptFilter === 'ALL' || n.department_name === deptFilter),
    [nominations, deptFilter]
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

  const handlePickInternalStaff = (sid: string) => {
    setSelectedStaffId(sid)
    const found = staff.find((s) => s.id === sid)
    if (found) {
      setSetterName(found.full_name)
      setDesignation(found.designation || 'Assistant Professor')
      setEmail(found.email || '')
      setCollegeName(institutionName)
      if (!departmentName) {
        setDepartmentName(found.department_label || found.branch_label || 'General')
      }
    }
  }

  const addNominationMutation = useMutation({
    mutationFn: async () => {
      if (!cycle) throw new Error('Select an active Exam Cycle first.')
      const crs = courses.find((c) => c.id === courseId)
      if (!crs) throw new Error('Select a course.')
      if (!setterName.trim() || !email.trim()) {
        throw new Error('Setter Name and Email are required.')
      }
      const st = selectedStaffId ? staff.find((s) => s.id === selectedStaffId) : null

      const { error } = await supabase.from('boe_nominations').insert({
        institution_id: institutionId,
        exam_cycle_id: cycle.id,
        course_id: crs.id,
        course_code: crs.course_code,
        department_name: isCoeDirectOmr ? 'COE Internal' : departmentName.trim() || 'General',
        faculty_type: isCoeDirectOmr ? 'Internal' : facultyType,
        staff_profile_id: st?.id ?? null,
        faculty_code: st?.employee_code ?? null,
        setter_name: setterName.trim(),
        designation: designation.trim() || 'Professor',
        college_name: facultyType === 'Internal' || isCoeDirectOmr ? institutionName : collegeName.trim(),
        college_address: collegeAddress.trim(),
        mobile: mobile.trim(),
        email: email.trim().toLowerCase(),
        nomination_status: 'SUBMITTED',
        faculty_response_status: 'PENDING',
        is_selected: isCoeDirectOmr && canCoeApprove,
        created_by: session?.user.id ?? null,
        updated_by: session?.user.id ?? null,
      })
      if (error) throw error
      return `${crs.course_code} — ${setterName.trim()}`
    },
    onSuccess: (summary) => {
      setErrorMsg(null)
      setNotice(`Nomination submitted: ${summary}.`)
      setSetterName('')
      setEmail('')
      setMobile('')
      setSelectedStaffId('')
      queryClient.invalidateQueries({ queryKey: ['boe_nominations', institutionId, cycle?.id] })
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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['boe_nominations', institutionId, cycle?.id] })
    },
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
      queryClient.invalidateQueries({ queryKey: ['boe_nominations', institutionId, cycle?.id] })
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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['boe_nominations', institutionId, cycle?.id] })
    },
  })

  const handleExportMailMergeCsv = async () => {
    const pending = nominations.filter(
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
        const ay = cycle?.academic_year ?? getDefaultAcademicYear()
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
            'ODD',
            ay,
            nom.department_name,
            examType,
            'UG/PG',
            '',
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
      a.download = `Setter_Mail_Merge_${cycle?.code ?? 'Cycle'}.csv`
      a.click()
      URL.revokeObjectURL(url)

      setNotice(`Exported Mail Merge CSV with 15-day secure links for ${exportedIds.length} setters.`)
      queryClient.invalidateQueries({ queryKey: ['boe_nominations', institutionId, cycle?.id] })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Mail Merge export failed')
    } finally {
      setIsExporting(false)
    }
  }

  const handleExportBlueprintJson = () => {
    if (!cycle) return
    const approved = nominations.filter(
      (n) => n.is_selected && (n.faculty_response_status ?? 'PENDING') !== 'DECLINED'
    )
    const blueprint = {
      cycle: {
        id: cycle.id,
        code: cycle.code,
        academic_year: cycle.academic_year,
        cycle_type: cycle.cycle_type,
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
    a.download = `BOE_Blueprint_${cycle.code}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  // Official HOD / BOE Chair Nomination Letter PDF (NO confidential COE link exposed!)
  const printHodNominationLetter = async (nom: BoeNominationRow) => {
    const branding = await fetchInstitutionBranding(institutionId, institutionName)
    const crs = courseByCode.get(nom.course_code)

    openBrandedPrintWindow({
      title: `BOE_Nomination_${nom.course_code}_${nom.setter_name}`,
      landscape: false,
      branding,
      watermarkMode: 'per-page',
      bodyHtml: `<section class="page">
        ${renderWatermarkHtml(branding, 'per-page')}
        <div class="doc-body" style="padding:12px">
          ${renderBrandedHeaderHtml(
            branding,
            'BOARD OF EXAMINERS (BOE) — QUESTION PAPER SETTER NOMINATION',
            `Department of ${nom.department_name} · Cycle: ${cycle?.code ?? ''} (${cycle?.academic_year ?? ''})`
          )}
          <p style="text-align:right;font-weight:600">Date: ${new Date().toLocaleDateString('en-IN')}</p>
          <p style="margin-top:8px"><strong>To,</strong><br/>The Controller of Examinations (COE),<br/>${escapeHtml(institutionName)}</p>
          <p style="margin-top:14px"><strong>Subject:</strong> BOE Panel Nomination of Question Paper Setter for <strong>${escapeHtml(nom.course_code)} — ${escapeHtml(crs?.title ?? nom.course_code)}</strong>.</p>
          <p style="line-height:1.6">Respected Sir / Madam,<br/>
          The Board of Examiners (BOE) of the Department of <strong>${escapeHtml(nom.department_name)}</strong> hereby nominates the following subject expert for consideration and confidential appointment by the Controller of Examinations:</p>
          <table style="margin-top:10px">
            <tbody>
              <tr><th style="width:170px">Course Code &amp; Title</th><td><strong>${escapeHtml(nom.course_code)}</strong> — ${escapeHtml(crs?.title ?? nom.course_code)}</td></tr>
              <tr><th>Nominee Name</th><td><strong>${escapeHtml(nom.setter_name)}</strong> (${escapeHtml(nom.designation)})</td></tr>
              <tr><th>Category</th><td>${escapeHtml(nom.faculty_type)} Examiner</td></tr>
              <tr><th>Institution / Affiliation</th><td>${escapeHtml(nom.college_name || institutionName)}${nom.college_address ? `, ${escapeHtml(nom.college_address)}` : ''}</td></tr>
              <tr><th>Contact Details</th><td>Email: ${escapeHtml(nom.email)}${nom.mobile ? ` · Mobile: ${escapeHtml(nom.mobile)}` : ''}</td></tr>
            </tbody>
          </table>
          <p style="font-size:10px;color:#475569;margin-top:12px">
            <em>Note: Final setter selection, appointment order issuance, and confidential question paper dispatch remain strictly under the Controller of Examinations (COE).</em>
          </p>
          <div class="signatures" style="margin-top:46px">
            <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>BOE Chairperson</span></div>
            <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Head of Department (HOD)</span></div>
          </div>
        </div>
      </section>`,
    })
  }

  // Official COE Appointment Order PDF (COE Office only — includes COE signature + encrypted link)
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
          <p style="margin-top:16px"><strong>Subject:</strong> Appointment as Question Paper Setter for <strong>${escapeHtml(nom.course_code)} — ${escapeHtml(crs?.title ?? '')}</strong> (${escapeHtml(cycle?.code ?? '')})</p>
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
        <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Plus className="h-4 w-4 text-indigo-600" />
              {canCoeApprove
                ? 'Nominate BOE Question Paper Setter / COE Internal OMR Assignment'
                : 'Nominate BOE Question Paper Setter (HOD / BOE Chair)'}
            </h2>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {!isCoeDirectOmr && (
                <label className="inline-flex items-center gap-1.5 text-slate-600">
                  <input
                    type="checkbox"
                    checked={showAllCoursesOverride}
                    onChange={(e) => setShowAllCoursesOverride(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Show All Courses ({courses.length})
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
                  Direct COE Internal OMR Assignment (Auto-Approve)
                </label>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            <div className="md:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">
                Eligible SEE Course *{' '}
                <span className="font-normal text-slate-400">
                  ({eligibleCourses.length} shown · excludes Non-Credit/Project/Lab/OMR, keeps CAED)
                </span>
              </label>
              <OpenBookSelect
                value={courseId}
                onChange={setCourseId}
                options={eligibleCourseFolderOptions}
                priorityFolder={preferredDept || departmentName || null}
                placeholder="Open department folder & select eligible course..."
                searchPlaceholder="Search course code, title, sem, or dept..."
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Setter Type</label>
              <select
                disabled={isCoeDirectOmr}
                value={facultyType}
                onChange={(e) => setFacultyType(e.target.value as 'Internal' | 'External')}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              >
                <option value="External">External Examiner</option>
                <option value="Internal">Internal Faculty</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Department</label>
              <input
                type="text"
                disabled={isCoeDirectOmr}
                placeholder="e.g. Computer Science"
                value={isCoeDirectOmr ? 'COE Internal' : departmentName}
                onChange={(e) => setDepartmentName(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              />
            </div>

            {facultyType === 'Internal' && (
              <div className="md:col-span-2">
                <label className="block font-medium text-emerald-800 mb-1">Pick Internal Faculty (Auto-Fill)</label>
                <OpenBookSelect
                  value={selectedStaffId}
                  onChange={handlePickInternalStaff}
                  options={staffFolderOptions}
                  priorityFolder={preferredDept || departmentName || null}
                  placeholder="-- Open department folder & pick internal faculty --"
                  searchPlaceholder="Search faculty name, ID, or department..."
                />
              </div>
            )}

            <div>
              <label className="block font-medium text-slate-700 mb-1">Setter Full Name *</label>
              <input
                type="text"
                value={setterName}
                onChange={(e) => setSetterName(e.target.value)}
                placeholder="Dr. Ananya Rao"
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Email *</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="setter@university.edu"
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Designation</label>
              <input
                type="text"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Mobile</label>
              <input
                type="text"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            {facultyType === 'External' && (
              <>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">External College</label>
                  <input
                    type="text"
                    value={collegeName}
                    onChange={(e) => setCollegeName(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">College Address</label>
                  <input
                    type="text"
                    value={collegeAddress}
                    onChange={(e) => setCollegeAddress(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
              </>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={addNominationMutation.isPending || !cycle}
              onClick={() => addNominationMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              {addNominationMutation.isPending ? 'Saving...' : 'Submit Setter Nomination'}
            </button>
          </div>
        </div>
      )}

      {/* Setter Status Tracker KPI Strip */}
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

      {/* Setter Status Tracker & Appointments Table */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            <Users className="h-4 w-4 text-indigo-600" />
            <span className="font-semibold text-slate-800">
              Setter Status Tracker ({filteredNoms.length} shown)
            </span>
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
            >
              <option value="ALL">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          {canCoeApprove && (
            <div className="flex flex-wrap items-center gap-2">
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
                {isExporting ? 'Generating Links...' : 'Export New Appointments (Mail Merge CSV)'}
              </button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/70 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-3 py-2.5">Course &amp; Dept</th>
                <th className="px-3 py-2.5">Nominee</th>
                <th className="px-3 py-2.5">Type / College</th>
                <th className="px-3 py-2.5">Pipeline Status</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredNoms.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    No BOE setter nominations match this filter.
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
                        <span className="font-mono font-bold text-indigo-900">{n.course_code}</span>
                        <p className="text-[11px] text-slate-500">{n.department_name}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-slate-900">{n.setter_name}</p>
                        <p className="text-[11px] text-slate-500">{n.email}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={cn(
                            'font-semibold',
                            n.faculty_type === 'External' ? 'text-rose-700' : 'text-indigo-700'
                          )}
                        >
                          {n.faculty_type}
                        </span>
                        <p className="text-[11px] text-slate-500 truncate max-w-[170px]">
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
                          <p className="text-[10px] text-red-700 mt-0.5 max-w-[220px] truncate" title={n.faculty_decline_reason}>
                            Reason: {n.faculty_decline_reason}
                          </p>
                        )}
                        {canCoeApprove && n.is_selected && !isSub && resp !== 'DECLINED' && (
                          <p className="text-[10px] text-slate-500 mt-0.5">
                            {n.is_exported ? '✓ Link Exported' : '★ Ready for Mail Merge'}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                          {!canCoeApprove && (
                            <button
                              type="button"
                              onClick={() => printHodNominationLetter(n)}
                              className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2 py-1 text-[11px] font-medium text-indigo-900 hover:bg-indigo-100"
                            >
                              <FileText className="h-3 w-3" />
                              Nomination PDF
                            </button>
                          )}
                          {canCoeApprove && (
                            <button
                              type="button"
                              onClick={() => printAppointmentOrder(n)}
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
