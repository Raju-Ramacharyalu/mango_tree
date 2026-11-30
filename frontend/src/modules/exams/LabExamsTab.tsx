import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Cpu,
  CalendarClock,
  ClipboardCheck,
  Plus,
  Trash2,
  Printer,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Save,
  Lock,
  Send,
  Users,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import type { ExamCycle } from '@/types/exams'
import { OpenBookSelect, buildCourseFolderOptions, buildStaffFolderOptions } from '@/components/OpenBookSelect'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderWatermarkHtml,
} from './printBranding'
import { cn } from '@/utils/cn'

type LabSubTab = 'batches' | 'marks' | 'infra'
type LabType = 'COMPUTER' | 'ELECTRONICS' | 'CAD' | 'WORKSHOP' | 'PHYSICS' | 'CHEMISTRY' | 'CIVIL' | 'OTHER'

interface LabFacilityRow {
  id: string
  academic_unit_id: string | null
  lab_code: string
  lab_name: string
  lab_type: LabType
  block_name: string | null
  floor_label: string | null
  room_number: string | null
  total_stations: number
  working_stations: number
  exam_usable_capacity: number
  software_equipment_tags: string | null
  incharge_staff_id: string | null
  is_active: boolean
  remarks: string | null
}

interface LabBatchRow {
  id: string
  exam_cycle_id: string
  course_id: string
  course_code: string
  lab_facility_id: string
  batch_code: string
  batch_number: number
  exam_date: string
  session_code: 'FN' | 'AN' | 'CUSTOM'
  start_time: string
  end_time: string
  internal_examiner_id: string | null
  internal_examiner_name: string | null
  external_examiner_name: string | null
  external_examiner_college: string | null
  external_examiner_mobile: string | null
  lab_attender_name: string | null
  max_batch_size: number
  student_count: number
  status: 'DRAFT' | 'PUBLISHED' | 'MARKS_ENTERED' | 'LOCKED'
}

interface LabBatchStudentRow {
  id: string
  batch_id: string
  student_id: string
  usn: string
  student_name: string
  program_code: string
  section_name: string | null
  registration_category: string
  station_number: number
  attendance_status: 'PRESENT' | 'ABSENT' | 'MALPRACTICE'
  writeup_marks: number | null
  execution_marks: number | null
  viva_marks: number | null
  total_see_marks: number | null
}

interface Props {
  institutionId: string
  institutionName: string
  cycle: ExamCycle | null
  canManage: boolean
  canSyncResults: boolean
}

function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null
  return Array.isArray(val) ? (val[0] ?? null) : val
}

function extractErr(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return String((err as { message: string }).message)
  }
  return fallback
}

function isPracticalCourse(c: { course_code: string; title: string; course_type?: string | null }): boolean {
  const t = String(c.course_type ?? '').toUpperCase()
  if (['LAB', 'LABORATORY', 'PRACTICAL', 'INTEGRATED', 'IPCC', 'PROJECT'].includes(t)) return true
  if (/(LAB|LABORATORY|PRACTICAL|WORKSHOP|CAED|DESIGN LAB)/i.test(c.title)) return true
  if (/L\d{2,3}$|CED/i.test(c.course_code)) return true
  return false
}

export function LabExamsTab({ institutionId, institutionName, cycle, canManage, canSyncResults }: Props) {
  const queryClient = useQueryClient()
  const { session } = useAppStore()

  const [subTab, setSubTab] = useState<LabSubTab>('batches')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Lab Facility Form
  const [labCode, setLabCode] = useState('')
  const [labName, setLabName] = useState('')
  const [labType, setLabType] = useState<LabType>('COMPUTER')
  const [labUnitId, setLabUnitId] = useState('')
  const [labBlock, setLabBlock] = useState('')
  const [labRoom, setLabRoom] = useState('')
  const [totalStations, setTotalStations] = useState('36')
  const [workingStations, setWorkingStations] = useState('34')
  const [examCap, setExamCap] = useState('25')
  const [labTags, setLabTags] = useState('')
  const [labInchargeId, setLabInchargeId] = useState('')

  // Auto-Batching Form
  const [showAllCourses, setShowAllCourses] = useState(false)
  const [genCourseId, setGenCourseId] = useState('')
  const [genLabId, setGenLabId] = useState('')
  const [genStartDate, setGenStartDate] = useState(() => cycle?.exam_starts_on || new Date().toISOString().slice(0, 10))
  const [genSessionsMode, setGenSessionsMode] = useState<'BOTH' | 'FN' | 'AN'>('BOTH')
  const [genBatchSize, setGenBatchSize] = useState('20')
  const [genSkipSunday, setGenSkipSunday] = useState(true)
  const [genSeparateArrear, setGenSeparateArrear] = useState(true)

  // Examiner Edit Inline State
  const [editingBatchId, setEditingBatchId] = useState<string | null>(null)
  const [exInternalId, setExInternalId] = useState('')
  const [exExternalName, setExExternalName] = useState('')
  const [exExternalCollege, setExExternalCollege] = useState('')
  const [exExternalMobile, setExExternalMobile] = useState('')
  const [exAttender, setExAttender] = useState('')

  // Marks Entry State
  const [selectedMarksBatchId, setSelectedMarksBatchId] = useState('')
  const [marksDraft, setMarksDraft] = useState<
    Record<string, { attendance: 'PRESENT' | 'ABSENT' | 'MALPRACTICE'; w: string; e: string; v: string }>
  >({})

  // Queries
  const { data: units = [] } = useQuery<Array<{ id: string; code: string; name: string }>>({
    queryKey: ['lab_units', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('academic_units')
        .select('id, code, name')
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .order('code')
      if (error) throw error
      return (data ?? []) as Array<{ id: string; code: string; name: string }>
    },
  })

  const { data: staff = [] } = useQuery<
    Array<{
      id: string
      employee_code: string
      full_name: string
      designation: string
      department_label: string | null
      branch_label: string | null
      unit_code: string | null
      unit_name: string | null
    }>
  >({
    queryKey: ['lab_staff', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('staff_profiles')
        .select('id, employee_code, full_name, designation, department_label, branch_label, academic_units(code, name)')
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .eq('is_active', true)
        .order('full_name')
      if (error) throw error
      return (data ?? []).map((s) => {
        const u = unwrap(s.academic_units as { code: string; name: string } | { code: string; name: string }[] | null)
        return {
          id: s.id as string,
          employee_code: s.employee_code as string,
          full_name: s.full_name as string,
          designation: s.designation as string,
          department_label: (s.department_label as string | null) ?? null,
          branch_label: (s.branch_label as string | null) ?? null,
          unit_code: u?.code ?? null,
          unit_name: u?.name ?? null,
        }
      })
    },
  })

  const { data: courses = [] } = useQuery<
    Array<{
      id: string
      course_code: string
      title: string
      default_credits: number
      course_type: string
      unit_code: string | null
      unit_name: string | null
    }>
  >({
    queryKey: ['lab_courses', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('course_catalog')
        .select('id, course_code, title, default_credits, course_categories(code), academic_units(code, name)')
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .eq('is_active', true)
        .order('course_code')
      if (error) throw error
      return (data ?? []).map((c) => {
        const cat = unwrap(c.course_categories as { code: string } | { code: string }[] | null)
        const u = unwrap(c.academic_units as { code: string; name: string } | { code: string; name: string }[] | null)
        return {
          id: c.id as string,
          course_code: c.course_code as string,
          title: c.title as string,
          default_credits: Number(c.default_credits ?? 0),
          course_type: cat?.code ?? 'THEORY',
          unit_code: u?.code ?? null,
          unit_name: u?.name ?? null,
        }
      })
    },
  })

  const { data: labs = [], isLoading: loadingLabs } = useQuery<LabFacilityRow[]>({
    queryKey: ['lab_facilities', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('lab_facilities')
        .select('*')
        .eq('institution_id', institutionId)
        .order('lab_code')
      if (error) throw error
      return (data ?? []) as LabFacilityRow[]
    },
  })

  const { data: batches = [], isLoading: loadingBatches } = useQuery<LabBatchRow[]>({
    queryKey: ['lab_exam_batches', institutionId, cycle?.id],
    enabled: Boolean(cycle?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('lab_exam_batches')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('exam_cycle_id', cycle!.id)
        .order('exam_date', { ascending: true })
        .order('session_code', { ascending: true })
        .order('batch_code', { ascending: true })
      if (error) throw error
      return (data ?? []) as LabBatchRow[]
    },
  })

  const { data: batchStudents = [], isLoading: loadingBatchStudents } = useQuery<LabBatchStudentRow[]>({
    queryKey: ['lab_exam_batch_students', selectedMarksBatchId],
    enabled: Boolean(selectedMarksBatchId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('lab_exam_batch_students')
        .select('*')
        .eq('batch_id', selectedMarksBatchId)
        .order('station_number', { ascending: true })
      if (error) throw error
      const rows = (data ?? []) as LabBatchStudentRow[]
      const nextDraft: Record<string, { attendance: 'PRESENT' | 'ABSENT' | 'MALPRACTICE'; w: string; e: string; v: string }> = {}
      for (const r of rows) {
        nextDraft[r.id] = {
          attendance: r.attendance_status,
          w: r.writeup_marks != null ? String(r.writeup_marks) : '',
          e: r.execution_marks != null ? String(r.execution_marks) : '',
          v: r.viva_marks != null ? String(r.viva_marks) : '',
        }
      }
      setMarksDraft(nextDraft)
      return rows
    },
  })

  const labById = useMemo(() => new Map(labs.map((l) => [l.id, l])), [labs])
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units])
  const staffById = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff])
  const courseByCode = useMemo(() => new Map(courses.map((c) => [c.course_code, c])), [courses])

  const courseOptions = useMemo(() => {
    const filtered = showAllCourses ? courses : courses.filter(isPracticalCourse)
    return buildCourseFolderOptions(filtered.length > 0 ? filtered : courses)
  }, [courses, showAllCourses])

  const staffOptions = useMemo(() => buildStaffFolderOptions(staff), [staff])

  // Mutations
  const addLabMutation = useMutation({
    mutationFn: async () => {
      const code = labCode.trim().toUpperCase()
      const name = labName.trim()
      if (!code || !name) throw new Error('Lab Code and Lab Name are required.')
      const tot = Math.max(1, Number(totalStations) || 30)
      const wrk = Math.max(0, Math.min(tot, Number(workingStations) || tot))
      const cap = Math.max(1, Math.min(Math.max(1, wrk), Number(examCap) || wrk))

      const { error } = await supabase.from('lab_facilities').upsert(
        {
          institution_id: institutionId,
          academic_unit_id: labUnitId || null,
          lab_code: code,
          lab_name: name,
          lab_type: labType,
          block_name: labBlock.trim() || null,
          room_number: labRoom.trim() || null,
          total_stations: tot,
          working_stations: wrk,
          exam_usable_capacity: cap,
          software_equipment_tags: labTags.trim() || null,
          incharge_staff_id: labInchargeId || null,
          is_active: true,
          created_by: session?.user.id ?? null,
          updated_by: session?.user.id ?? null,
        },
        { onConflict: 'institution_id,lab_code' }
      )
      if (error) throw error
      return code
    },
    onSuccess: (code) => {
      setErrorMsg(null)
      setNotice(`Saved lab facility ${code}.`)
      setLabCode('')
      setLabName('')
      setLabTags('')
      queryClient.invalidateQueries({ queryKey: ['lab_facilities', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to save lab facility')),
  })

  const deleteLabMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('lab_facilities').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      setNotice('Lab facility removed.')
      queryClient.invalidateQueries({ queryKey: ['lab_facilities', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Cannot delete lab (may be linked to existing batches)')),
  })

  const autoGenerateBatchesMutation = useMutation({
    mutationFn: async () => {
      if (!cycle) throw new Error('Select an active Exam Cycle first.')
      if (!genCourseId || !genLabId || !genStartDate) {
        throw new Error('Select a Course, Lab Facility, and Start Date.')
      }
      const sessionsArr = genSessionsMode === 'BOTH' ? ['FN', 'AN'] : [genSessionsMode]
      const { data, error } = await supabase.rpc('auto_generate_lab_exam_batches', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle.id,
        p_course_id: genCourseId,
        p_lab_facility_id: genLabId,
        p_start_date: genStartDate,
        p_sessions_per_day: sessionsArr,
        p_batch_size: Math.max(1, Number(genBatchSize) || 20),
        p_skip_sunday: genSkipSunday,
        p_separate_arrear_batch: genSeparateArrear,
        p_replace_drafts: true,
      })
      if (error) throw error
      return data as {
        batches_created: number
        students_assigned: number
        collisions_avoided: number
        effective_batch_size?: number
        lab_code?: string
        message?: string
      }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      if (res.batches_created === 0) {
        setNotice(res.message || 'No unassigned eligible students found for this course in this cycle.')
      } else {
        setNotice(
          `Generated ${res.batches_created} batch(es) in ${res.lab_code} for ${res.students_assigned} student(s) (max ${res.effective_batch_size}/batch` +
            (res.collisions_avoided > 0 ? ` · ${res.collisions_avoided} slot collision(s) auto-avoided` : '') +
            ').'
        )
      }
      queryClient.invalidateQueries({ queryKey: ['lab_exam_batches', institutionId, cycle?.id] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Batch auto-generation failed')),
  })

  const saveExaminersMutation = useMutation({
    mutationFn: async () => {
      if (!editingBatchId) return
      const internalStaff = exInternalId ? staffById.get(exInternalId) : null
      const { error } = await supabase
        .from('lab_exam_batches')
        .update({
          internal_examiner_id: internalStaff?.id ?? null,
          internal_examiner_name: internalStaff?.full_name ?? null,
          external_examiner_name: exExternalName.trim() || null,
          external_examiner_college: exExternalCollege.trim() || null,
          external_examiner_mobile: exExternalMobile.trim() || null,
          lab_attender_name: exAttender.trim() || null,
          updated_by: session?.user.id ?? null,
        })
        .eq('id', editingBatchId)
      if (error) throw error
    },
    onSuccess: () => {
      setEditingBatchId(null)
      setNotice('Updated Internal & External examiner details for batch.')
      queryClient.invalidateQueries({ queryKey: ['lab_exam_batches', institutionId, cycle?.id] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to update examiners')),
  })

  const publishBatchMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: LabBatchRow['status'] }) => {
      const { error } = await supabase
        .from('lab_exam_batches')
        .update({ status, updated_by: session?.user.id ?? null })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['lab_exam_batches', institutionId, cycle?.id] })
    },
  })

  const deleteBatchMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('lab_exam_batches').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      setNotice('Batch deleted.')
      queryClient.invalidateQueries({ queryKey: ['lab_exam_batches', institutionId, cycle?.id] })
    },
  })

  const saveMarksMutation = useMutation({
    mutationFn: async () => {
      if (!selectedMarksBatchId || batchStudents.length === 0) return
      const updates = batchStudents.map((r) => {
        const d = marksDraft[r.id] ?? { attendance: r.attendance_status, w: '', e: '', v: '' }
        const w = d.attendance === 'PRESENT' ? Math.min(10, Math.max(0, parseFloat(d.w) || 0)) : 0
        const e = d.attendance === 'PRESENT' ? Math.min(30, Math.max(0, parseFloat(d.e) || 0)) : 0
        const v = d.attendance === 'PRESENT' ? Math.min(10, Math.max(0, parseFloat(d.v) || 0)) : 0
        const tot = d.attendance === 'PRESENT' ? Number((w + e + v).toFixed(2)) : 0
        return {
          id: r.id,
          institution_id: institutionId,
          exam_cycle_id: cycle!.id,
          batch_id: selectedMarksBatchId,
          student_id: r.student_id,
          usn: r.usn,
          student_name: r.student_name,
          program_code: r.program_code,
          section_name: r.section_name,
          registration_category: r.registration_category,
          station_number: r.station_number,
          attendance_status: d.attendance,
          writeup_marks: d.attendance === 'PRESENT' && d.w !== '' ? w : null,
          execution_marks: d.attendance === 'PRESENT' && d.e !== '' ? e : null,
          viva_marks: d.attendance === 'PRESENT' && d.v !== '' ? v : null,
          total_see_marks: d.attendance === 'PRESENT' ? tot : 0,
          updated_by: session?.user.id ?? null,
        }
      })
      const { error } = await supabase.from('lab_exam_batch_students').upsert(updates, { onConflict: 'id' })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Practical SEE marks saved for batch.')
      queryClient.invalidateQueries({ queryKey: ['lab_exam_batch_students', selectedMarksBatchId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to save practical marks')),
  })

  const syncResultsMutation = useMutation({
    mutationFn: async (lockBatch: boolean) => {
      if (!selectedMarksBatchId) throw new Error('Select a batch first.')
      await saveMarksMutation.mutateAsync()
      const { data, error } = await supabase.rpc('sync_lab_batch_marks_to_results', {
        p_institution_id: institutionId,
        p_batch_id: selectedMarksBatchId,
        p_lock_batch: lockBatch,
      })
      if (error) throw error
      return data as { batch_code: string; results_updated: number; status: string }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Synced ${res.results_updated} practical result(s) for ${res.batch_code} to Marks & Results (${res.status}).`)
      queryClient.invalidateQueries({ queryKey: ['lab_exam_batches', institutionId, cycle?.id] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to sync marks to results')),
  })

  // Official Branded Batch Sheet / Signed Practical Marks PDF
  const printBatchPdf = async (batch: LabBatchRow, withMarks: boolean) => {
    const { data, error } = await supabase
      .from('lab_exam_batch_students')
      .select('*')
      .eq('batch_id', batch.id)
      .order('station_number', { ascending: true })
    if (error) {
      setErrorMsg(error.message)
      return
    }
    const list = (data ?? []) as LabBatchStudentRow[]
    const lab = labById.get(batch.lab_facility_id)
    const crs = courseByCode.get(batch.course_code)
    const branding = await fetchInstitutionBranding(institutionId, institutionName)

    const thead = withMarks
      ? `<tr>
          <th style="width:36px;text-align:center">Stn</th>
          <th style="width:105px">USN</th>
          <th>Student Name</th>
          <th style="width:52px;text-align:center">Br/Sec</th>
          <th style="width:54px;text-align:center">Write-up (10)</th>
          <th style="width:58px;text-align:center">Exec. (30)</th>
          <th style="width:50px;text-align:center">Viva (10)</th>
          <th style="width:58px;text-align:center">Total (50)</th>
        </tr>`
      : `<tr>
          <th style="width:42px;text-align:center">Station</th>
          <th style="width:110px">USN</th>
          <th>Student Name</th>
          <th style="width:72px;text-align:center">Branch/Sec</th>
          <th style="width:68px;text-align:center">Category</th>
          <th style="width:115px;text-align:center">Candidate Signature</th>
        </tr>`

    const tbody = list
      .map((s) =>
        withMarks
          ? `<tr>
              <td style="text-align:center;font-weight:700">${s.station_number}</td>
              <td style="font-family:monospace;font-weight:700">${escapeHtml(s.usn)}</td>
              <td>${escapeHtml(s.student_name)}</td>
              <td style="text-align:center">${escapeHtml(s.program_code)}${s.section_name ? `/${escapeHtml(s.section_name)}` : ''}</td>
              <td style="text-align:center">${s.attendance_status === 'PRESENT' ? (s.writeup_marks ?? '-') : s.attendance_status.slice(0, 2)}</td>
              <td style="text-align:center">${s.attendance_status === 'PRESENT' ? (s.execution_marks ?? '-') : '-'}</td>
              <td style="text-align:center">${s.attendance_status === 'PRESENT' ? (s.viva_marks ?? '-') : '-'}</td>
              <td style="text-align:center;font-weight:700">${s.attendance_status === 'PRESENT' ? (s.total_see_marks ?? '0') : s.attendance_status}</td>
            </tr>`
          : `<tr>
              <td style="text-align:center;font-weight:700">S-${String(s.station_number).padStart(2, '0')}</td>
              <td style="font-family:monospace;font-weight:700">${escapeHtml(s.usn)}</td>
              <td>${escapeHtml(s.student_name)}</td>
              <td style="text-align:center">${escapeHtml(s.program_code)}${s.section_name ? ` · ${escapeHtml(s.section_name)}` : ''}</td>
              <td style="text-align:center">${escapeHtml(s.registration_category)}</td>
              <td></td>
            </tr>`
      )
      .join('')

    openBrandedPrintWindow({
      title: `${batch.batch_code}_${withMarks ? 'Practical_Marks_Sheet' : 'Batch_Attendance_Sheet'}`,
      landscape: false,
      branding,
      watermarkMode: 'fixed',
      bodyHtml: `
        ${renderWatermarkHtml(branding, 'per-page')}
        ${renderBrandedHeaderHtml(
          branding,
          withMarks ? 'PRACTICAL EXAMINATION — AWARD LIST (SEE)' : 'PRACTICAL EXAMINATION — BATCH ALLOTMENT & ATTENDANCE SHEET',
          `${cycle?.code ?? ''} · ${batch.course_code} — ${crs?.title ?? ''}`
        )}
        <div class="meta">
          <span><strong>Batch:</strong> ${escapeHtml(batch.batch_code)} (${list.length} Candidates)</span>
          <span><strong>Lab:</strong> ${escapeHtml(lab?.lab_code ?? '')} — ${escapeHtml(lab?.lab_name ?? '')}</span>
          <span><strong>Date &amp; Slot:</strong> ${escapeHtml(batch.exam_date)} · ${escapeHtml(batch.session_code)} (${batch.start_time.slice(0, 5)}–${batch.end_time.slice(0, 5)})</span>
        </div>
        <div class="meta" style="margin-top:4px">
          <span><strong>Internal Examiner:</strong> ${escapeHtml(batch.internal_examiner_name || 'TBA')}</span>
          <span><strong>External Examiner:</strong> ${escapeHtml(batch.external_examiner_name || 'TBA')}${batch.external_examiner_college ? ` (${escapeHtml(batch.external_examiner_college)})` : ''}</span>
        </div>
        <table><thead>${thead}</thead><tbody>${tbody}</tbody></table>
        <div class="signatures" style="margin-top:42px">
          <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Internal Examiner<br/><small>${escapeHtml(batch.internal_examiner_name || '')}</small></span></div>
          <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>External Examiner<br/><small>${escapeHtml(batch.external_examiner_name || '')}</small></span></div>
          <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Head of Department / COE</span></div>
        </div>
      `,
    })
  }

  const selectedMarksBatch = batches.find((b) => b.id === selectedMarksBatchId) ?? null
  const isMarksLocked = selectedMarksBatch?.status === 'LOCKED'

  return (
    <div className="space-y-4">
      {/* Top Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Lab Infrastructure &amp; Practical Exam Batching {cycle ? `— ${cycle.code}` : ''}
          </h2>
          <p className="text-xs text-slate-500">
            Configure working lab stations with spare fault buffers, auto-generate collision-free practical batches, pair
            Internal &amp; External examiners, and sync SEE practical marks.
          </p>
        </div>

        <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-xs">
          {(
            [
              { id: 'batches', label: `Practical Batches (${batches.length})`, icon: CalendarClock },
              { id: 'marks', label: 'Conduction Marks & Sync', icon: ClipboardCheck },
              { id: 'infra', label: `Lab Infrastructure (${labs.length})`, icon: Cpu },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSubTab(id)
                setNotice(null)
                setErrorMsg(null)
              }}
              className={cn(
                'inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-semibold transition',
                subTab === id ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> {notice}
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" /> {errorMsg}
        </div>
      )}

      {/* ===================================================================
          SUB-TAB 1: LAB INFRASTRUCTURE MASTER
          =================================================================== */}
      {subTab === 'infra' && (
        <div className="space-y-4">
          {canManage && (
            <div className="rounded-lg border border-indigo-200 bg-white p-4 space-y-3 text-xs">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Plus className="h-4 w-4 text-indigo-600" /> Add / Update Laboratory Facility
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Lab Code *</label>
                  <input
                    placeholder="e.g. CS-LAB-01"
                    value={labCode}
                    onChange={(e) => setLabCode(e.target.value.toUpperCase())}
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono uppercase"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Lab Name *</label>
                  <input
                    placeholder="e.g. Data Structures & Algorithms Lab"
                    value={labName}
                    onChange={(e) => setLabName(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Lab Type</label>
                  <select
                    value={labType}
                    onChange={(e) => setLabType(e.target.value as LabType)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    {(['COMPUTER', 'ELECTRONICS', 'CAD', 'WORKSHOP', 'PHYSICS', 'CHEMISTRY', 'CIVIL', 'OTHER'] as const).map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Department</label>
                  <select
                    value={labUnitId}
                    onChange={(e) => setLabUnitId(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="">General / Common</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>{u.code} — {u.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Block / Room</label>
                  <div className="flex gap-1">
                    <input
                      placeholder="Block"
                      value={labBlock}
                      onChange={(e) => setLabBlock(e.target.value)}
                      className="w-1/2 rounded border border-slate-300 px-2 py-1.5"
                    />
                    <input
                      placeholder="Room"
                      value={labRoom}
                      onChange={(e) => setLabRoom(e.target.value)}
                      className="w-1/2 rounded border border-slate-300 px-2 py-1.5"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Total Stations</label>
                  <input
                    type="number"
                    min={1}
                    value={totalStations}
                    onChange={(e) => setTotalStations(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Working Stations</label>
                  <input
                    type="number"
                    min={0}
                    value={workingStations}
                    onChange={(e) => setWorkingStations(e.target.value)}
                    className="w-full rounded border border-emerald-300 bg-emerald-50/30 px-2 py-1.5 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Exam Usable Cap *</label>
                  <input
                    type="number"
                    min={1}
                    value={examCap}
                    onChange={(e) => setExamCap(e.target.value)}
                    className="w-full rounded border border-indigo-300 bg-indigo-50/30 px-2 py-1.5 font-bold"
                    title="Leave 3–6 spare working stations for mid-exam PC/hardware faults"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Software / Equipment Tags</label>
                  <input
                    placeholder="e.g. Python, Keil uVision, AutoCAD, CROs"
                    value={labTags}
                    onChange={(e) => setLabTags(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Lab In-Charge</label>
                  <OpenBookSelect
                    value={labInchargeId}
                    onChange={setLabInchargeId}
                    options={staffOptions}
                    placeholder="Optional staff..."
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={addLabMutation.isPending}
                  onClick={() => addLabMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Save className="h-3.5 w-3.5" /> Save Lab Facility
                </button>
              </div>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Lab Code &amp; Name</th>
                  <th className="px-4 py-2.5">Dept / Type</th>
                  <th className="px-4 py-2.5 text-center">Stations (Working / Total)</th>
                  <th className="px-4 py-2.5 text-center">Exam Cap &amp; Spare Buffer</th>
                  <th className="px-4 py-2.5">Software / In-Charge</th>
                  {canManage && <th className="px-4 py-2.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingLabs ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">Loading labs...</td></tr>
                ) : labs.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No laboratory facilities added yet. Add your first lab above.</td></tr>
                ) : (
                  labs.map((l) => {
                    const spare = Math.max(0, l.working_stations - l.exam_usable_capacity)
                    const unit = l.academic_unit_id ? unitById.get(l.academic_unit_id) : null
                    const incharge = l.incharge_staff_id ? staffById.get(l.incharge_staff_id) : null
                    return (
                      <tr key={l.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5">
                          <span className="font-mono font-bold text-indigo-900">{l.lab_code}</span>
                          <p className="text-slate-700 font-medium">{l.lab_name}</p>
                          {(l.block_name || l.room_number) && (
                            <p className="text-[10px] text-slate-500">{[l.block_name, l.room_number].filter(Boolean).join(' · ')}</p>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">{l.lab_type}</span>
                          <p className="text-[11px] text-slate-500 mt-0.5">{unit?.code ?? 'Common'}</p>
                        </td>
                        <td className="px-4 py-2.5 text-center font-mono">
                          <strong className="text-emerald-700">{l.working_stations}</strong> / {l.total_stations}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <span className="rounded bg-indigo-50 px-2 py-0.5 font-mono font-bold text-indigo-900">
                            Max {l.exam_usable_capacity}
                          </span>
                          <p className={cn('text-[10px] mt-0.5', spare >= 2 ? 'text-emerald-700' : 'text-amber-700')}>
                            {spare} spare station{spare === 1 ? '' : 's'}
                          </p>
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">
                          <p className="truncate max-w-[200px]">{l.software_equipment_tags || '—'}</p>
                          {incharge && <p className="text-[10px] text-slate-500">In-Charge: {incharge.full_name}</p>}
                        </td>
                        {canManage && (
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`Delete lab ${l.lab_code}?`)) deleteLabMutation.mutate(l.id)
                              }}
                              className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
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

      {/* ===================================================================
          SUB-TAB 2: COLLISION-FREE PRACTICAL AUTO-BATCHING & EXAMINER PAIRING
          =================================================================== */}
      {subTab === 'batches' && (
        !cycle ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
            Select an Exam Cycle to generate and manage practical exam batches.
          </div>
        ) : (
          <div className="space-y-4">
            {canManage && (
              <div className="rounded-lg border border-indigo-200 bg-white p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4 text-indigo-600" />
                    Auto-Generate Zero-Collision Practical Batches ({cycle.code})
                  </h3>
                  <label className="inline-flex items-center gap-1.5 text-slate-600">
                    <input
                      type="checkbox"
                      checked={showAllCourses}
                      onChange={(e) => setShowAllCourses(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    Show All Courses ({courses.length})
                  </label>
                </div>

                {labs.length === 0 ? (
                  <p className="text-amber-900 bg-amber-50 border border-amber-200 rounded p-2.5">
                    Add at least one physical laboratory under the <strong>Lab Infrastructure</strong> sub-tab first so
                    usable station capacity can be enforced.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5 items-end">
                      <div className="md:col-span-2">
                        <label className="block font-semibold text-slate-700 mb-1">Practical / Lab Course *</label>
                        <OpenBookSelect
                          value={genCourseId}
                          onChange={setGenCourseId}
                          options={courseOptions}
                          placeholder="Open folder & pick lab course..."
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block font-semibold text-slate-700 mb-1">Target Lab Facility *</label>
                        <select
                          value={genLabId}
                          onChange={(e) => {
                            const id = e.target.value
                            setGenLabId(id)
                            const l = labById.get(id)
                            if (l) setGenBatchSize(String(Math.min(20, l.exam_usable_capacity)))
                          }}
                          className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                        >
                          <option value="">Select lab...</option>
                          {labs.filter((l) => l.is_active).map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.lab_code} — {l.lab_name} (Cap {l.exam_usable_capacity})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Start Date *</label>
                        <input
                          type="date"
                          value={genStartDate}
                          onChange={(e) => setGenStartDate(e.target.value)}
                          className="w-full rounded border border-slate-300 px-2 py-1.5"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Batch Size</label>
                        <input
                          type="number"
                          min={1}
                          max={genLabId ? (labById.get(genLabId)?.exam_usable_capacity ?? 60) : 60}
                          value={genBatchSize}
                          onChange={(e) => setGenBatchSize(e.target.value)}
                          className="w-full rounded border border-slate-300 px-2 py-1.5 font-bold"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex flex-wrap items-center gap-4">
                        <select
                          value={genSessionsMode}
                          onChange={(e) => setGenSessionsMode(e.target.value as 'BOTH' | 'FN' | 'AN')}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1"
                        >
                          <option value="BOTH">2 Batches / Day (FN + AN)</option>
                          <option value="FN">FN Only (09:00–12:00)</option>
                          <option value="AN">AN Only (13:30–16:30)</option>
                        </select>
                        <label className="inline-flex items-center gap-1.5 text-slate-700">
                          <input
                            type="checkbox"
                            checked={genSkipSunday}
                            onChange={(e) => setGenSkipSunday(e.target.checked)}
                            className="rounded border-slate-300 text-indigo-600"
                          />
                          Skip Sundays
                        </label>
                        <label className="inline-flex items-center gap-1.5 text-slate-700">
                          <input
                            type="checkbox"
                            checked={genSeparateArrear}
                            onChange={(e) => setGenSeparateArrear(e.target.checked)}
                            className="rounded border-slate-300 text-indigo-600"
                          />
                          Separate Arrear Batch
                        </label>
                      </div>

                      <button
                        type="button"
                        disabled={autoGenerateBatchesMutation.isPending}
                        onClick={() => autoGenerateBatchesMutation.mutate()}
                        className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {autoGenerateBatchesMutation.isPending ? 'Checking Collisions & Batching...' : 'Auto-Generate Batches'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Inline Examiner Pairing Drawer */}
            {editingBatchId && (
              <div className="rounded-lg border border-amber-300 bg-amber-50/50 p-4 space-y-3 text-xs">
                <h4 className="font-bold text-amber-950">
                  Assign Internal &amp; External Examiners — {batches.find((b) => b.id === editingBatchId)?.batch_code}
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Internal Examiner</label>
                    <OpenBookSelect value={exInternalId} onChange={setExInternalId} options={staffOptions} placeholder="Pick faculty..." />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">External Examiner Name</label>
                    <input
                      value={exExternalName}
                      onChange={(e) => setExExternalName(e.target.value)}
                      placeholder="Dr. Rajesh Kumar"
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">External College</label>
                    <input
                      value={exExternalCollege}
                      onChange={(e) => setExExternalCollege(e.target.value)}
                      placeholder="BMSCE / RVCE"
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">External Mobile</label>
                    <input
                      value={exExternalMobile}
                      onChange={(e) => setExExternalMobile(e.target.value)}
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Lab Attender</label>
                    <input
                      value={exAttender}
                      onChange={(e) => setExAttender(e.target.value)}
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingBatchId(null)}
                    className="rounded border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={saveExaminersMutation.isPending}
                    onClick={() => saveExaminersMutation.mutate()}
                    className="rounded bg-indigo-600 px-3.5 py-1 font-semibold text-white hover:bg-indigo-700"
                  >
                    Save Examiners
                  </button>
                </div>
              </div>
            )}

            {/* Generated Practical Batches Table */}
            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2.5">Batch &amp; Course</th>
                      <th className="px-3 py-2.5">Lab &amp; Slot</th>
                      <th className="px-3 py-2.5 text-center">Students</th>
                      <th className="px-3 py-2.5">Internal / External Examiners</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loadingBatches ? (
                      <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">Loading batches...</td></tr>
                    ) : batches.length === 0 ? (
                      <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No practical batches scheduled for {cycle.code} yet.</td></tr>
                    ) : (
                      batches.map((b) => {
                        const lab = labById.get(b.lab_facility_id)
                        return (
                          <tr key={b.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2.5">
                              <span className="font-mono font-bold text-indigo-900">{b.batch_code}</span>
                              <p className="text-[11px] text-slate-500">{courseByCode.get(b.course_code)?.title ?? b.course_code}</p>
                            </td>
                            <td className="px-3 py-2.5">
                              <p className="font-semibold text-slate-900">{lab?.lab_code ?? 'Lab'} · {b.exam_date}</p>
                              <p className="text-[11px] text-slate-500">{b.session_code} ({b.start_time.slice(0, 5)}–{b.end_time.slice(0, 5)})</p>
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono font-bold text-slate-900">
                              {b.student_count} / {b.max_batch_size}
                            </td>
                            <td className="px-3 py-2.5">
                              <p className="text-slate-800">Int: <strong>{b.internal_examiner_name || 'Unassigned'}</strong></p>
                              <p className="text-[11px] text-slate-500">Ext: {b.external_examiner_name || 'TBA'}{b.external_examiner_college ? ` (${b.external_examiner_college})` : ''}</p>
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className={cn(
                                  'rounded-full px-2 py-0.5 text-[10px] font-bold',
                                  b.status === 'LOCKED'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : b.status === 'MARKS_ENTERED'
                                      ? 'bg-sky-100 text-sky-800'
                                      : b.status === 'PUBLISHED'
                                        ? 'bg-indigo-100 text-indigo-800'
                                        : 'bg-amber-100 text-amber-800'
                                )}
                              >
                                {b.status}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <div className="inline-flex items-center gap-1 flex-wrap justify-end">
                                <button
                                  type="button"
                                  onClick={() => printBatchPdf(b, false)}
                                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  <Printer className="h-3 w-3" /> Batch PDF
                                </button>
                                {canManage && b.status !== 'LOCKED' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingBatchId(b.id)
                                      setExInternalId(b.internal_examiner_id ?? '')
                                      setExExternalName(b.external_examiner_name ?? '')
                                      setExExternalCollege(b.external_examiner_college ?? '')
                                      setExExternalMobile(b.external_examiner_mobile ?? '')
                                      setExAttender(b.lab_attender_name ?? '')
                                    }}
                                    className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800"
                                  >
                                    <Users className="h-3 w-3" /> Examiners
                                  </button>
                                )}
                                {canManage && b.status === 'DRAFT' && (
                                  <button
                                    type="button"
                                    onClick={() => publishBatchMutation.mutate({ id: b.id, status: 'PUBLISHED' })}
                                    className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                  >
                                    Publish
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedMarksBatchId(b.id)
                                    setSubTab('marks')
                                  }}
                                  className="rounded bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                                >
                                  Marks
                                </button>
                                {canManage && b.status === 'DRAFT' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (window.confirm(`Delete draft batch ${b.batch_code}?`)) deleteBatchMutation.mutate(b.id)
                                    }}
                                    className="p-1 text-slate-400 hover:text-red-600"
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
      )}

      {/* ===================================================================
          SUB-TAB 3: CONDUCTION MARKS (WRITE-UP 10 + EXECUTION 30 + VIVA 10 = 50)
          =================================================================== */}
      {subTab === 'marks' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 flex-1 min-w-[240px]">
              <label className="font-semibold text-slate-700 shrink-0">Select Practical Batch:</label>
              <select
                value={selectedMarksBatchId}
                onChange={(e) => setSelectedMarksBatchId(e.target.value)}
                className="flex-1 max-w-md rounded border border-indigo-300 bg-white px-2.5 py-1.5 font-semibold"
              >
                <option value="">-- Choose a batch to enter practical SEE marks --</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batch_code} · {b.exam_date} ({b.session_code}) · {b.student_count} students [{b.status}]
                  </option>
                ))}
              </select>
            </div>
            {selectedMarksBatch && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => printBatchPdf(selectedMarksBatch, true)}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" /> Print Signed Marks Sheet
                </button>
                {canManage && !isMarksLocked && (
                  <button
                    type="button"
                    disabled={saveMarksMutation.isPending}
                    onClick={() => saveMarksMutation.mutate()}
                    className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-900 hover:bg-indigo-100"
                  >
                    <Save className="h-3.5 w-3.5" /> Save Draft
                  </button>
                )}
                {canSyncResults && !isMarksLocked && (
                  <button
                    type="button"
                    disabled={syncResultsMutation.isPending}
                    onClick={() => {
                      if (window.confirm(`Push practical SEE marks for ${selectedMarksBatch.batch_code} into exam_course_results and lock this batch?`)) {
                        syncResultsMutation.mutate(true)
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3.5 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
                  >
                    <Send className="h-3.5 w-3.5" /> Sync to Results &amp; Lock
                  </button>
                )}
              </div>
            )}
          </div>

          {selectedMarksBatch && (
            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              {isMarksLocked && (
                <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-2 text-xs font-semibold text-emerald-900 flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5" /> Batch is LOCKED and synced to Marks &amp; Results.
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Stn</th>
                      <th className="px-3 py-2">USN &amp; Student</th>
                      <th className="px-3 py-2">Attendance</th>
                      <th className="px-3 py-2 w-24 text-center">Write-up (10)</th>
                      <th className="px-3 py-2 w-24 text-center">Execution (30)</th>
                      <th className="px-3 py-2 w-24 text-center">Viva (10)</th>
                      <th className="px-3 py-2 w-24 text-center">Total (50)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loadingBatchStudents ? (
                      <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">Loading candidates...</td></tr>
                    ) : batchStudents.map((s) => {
                      const d = marksDraft[s.id] ?? { attendance: s.attendance_status, w: '', e: '', v: '' }
                      const tot =
                        d.attendance === 'PRESENT'
                          ? (parseFloat(d.w) || 0) + (parseFloat(d.e) || 0) + (parseFloat(d.v) || 0)
                          : 0
                      return (
                        <tr key={s.id} className={d.attendance !== 'PRESENT' ? 'bg-red-50/40' : ''}>
                          <td className="px-3 py-2 font-mono font-bold text-slate-600">S-{String(s.station_number).padStart(2, '0')}</td>
                          <td className="px-3 py-2">
                            <span className="font-mono font-bold text-slate-900">{s.usn}</span>
                            <p className="text-[11px] text-slate-600">{s.student_name}</p>
                          </td>
                          <td className="px-3 py-2">
                            <select
                              disabled={isMarksLocked || !canManage}
                              value={d.attendance}
                              onChange={(e) =>
                                setMarksDraft((prev) => ({
                                  ...prev,
                                  [s.id]: { ...d, attendance: e.target.value as 'PRESENT' | 'ABSENT' | 'MALPRACTICE' },
                                }))
                              }
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold"
                            >
                              <option value="PRESENT">PRESENT</option>
                              <option value="ABSENT">ABSENT</option>
                              <option value="MALPRACTICE">MALPRACTICE</option>
                            </select>
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="number"
                              min={0}
                              max={10}
                              step={0.5}
                              disabled={isMarksLocked || !canManage || d.attendance !== 'PRESENT'}
                              value={d.w}
                              onChange={(e) => setMarksDraft((prev) => ({ ...prev, [s.id]: { ...d, w: e.target.value } }))}
                              className="w-full rounded border border-slate-300 px-2 py-1 text-center font-semibold disabled:bg-slate-100"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="number"
                              min={0}
                              max={30}
                              step={0.5}
                              disabled={isMarksLocked || !canManage || d.attendance !== 'PRESENT'}
                              value={d.e}
                              onChange={(e) => setMarksDraft((prev) => ({ ...prev, [s.id]: { ...d, e: e.target.value } }))}
                              className="w-full rounded border border-slate-300 px-2 py-1 text-center font-semibold disabled:bg-slate-100"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="number"
                              min={0}
                              max={10}
                              step={0.5}
                              disabled={isMarksLocked || !canManage || d.attendance !== 'PRESENT'}
                              value={d.v}
                              onChange={(e) => setMarksDraft((prev) => ({ ...prev, [s.id]: { ...d, v: e.target.value } }))}
                              className="w-full rounded border border-slate-300 px-2 py-1 text-center font-semibold disabled:bg-slate-100"
                            />
                          </td>
                          <td className="px-3 py-2 text-center font-extrabold text-indigo-950">
                            {d.attendance === 'PRESENT' ? tot : d.attendance.slice(0, 2)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
