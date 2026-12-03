import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CalendarClock, CheckCircle2, ClipboardCheck, Cpu } from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import type { ExamCycle } from '@/types/exams'
import { buildCourseFolderOptions, buildStaffFolderOptions } from '@/components/OpenBookSelect'
import { cn } from '@/utils/cn'
import {
  buildMarksDraftMap,
  computeLabStudentMarks,
  extractErr,
  isPracticalCourse,
  unwrap,
  type AutoGenerateBatchesPayload,
  type LabBatchRow,
  type LabBatchStudentRow,
  type LabCourseOption,
  type LabFacilityRow,
  type LabMarksDraftEntry,
  type LabStaffOption,
  type LabSubTab,
  type LabUnitOption,
  type SaveExaminersPayload,
  type SaveLabFacilityPayload,
} from './lab-exams/types'
import { printLabBatchSheetPdf } from './lab-exams/labBatchPrint'
import { LabInfrastructurePanel } from './lab-exams/LabInfrastructurePanel'
import { LabBatchesPanel } from './lab-exams/LabBatchesPanel'
import { LabMarksPanel } from './lab-exams/LabMarksPanel'

interface Props {
  institutionId: string
  institutionName: string
  cycle: ExamCycle | null
  canManage: boolean
  canSyncResults: boolean
}

export function LabExamsTab({ institutionId, institutionName, cycle, canManage, canSyncResults }: Props) {
  const queryClient = useQueryClient()
  const { session } = useAppStore()

  const [subTab, setSubTab] = useState<LabSubTab>('batches')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [showAllCourses, setShowAllCourses] = useState(false)
  const [selectedMarksBatchId, setSelectedMarksBatchId] = useState('')
  const [marksDraft, setMarksDraft] = useState<Record<string, LabMarksDraftEntry>>({})

  const { data: units = [] } = useQuery<LabUnitOption[]>({
    queryKey: ['lab_units', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('academic_units')
        .select('id, code, name')
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .order('code')
      if (error) throw error
      return (data ?? []) as LabUnitOption[]
    },
  })

  const { data: staff = [] } = useQuery<LabStaffOption[]>({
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

  const { data: courses = [] } = useQuery<LabCourseOption[]>({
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
      return (data ?? []) as LabBatchStudentRow[]
    },
  })

  useEffect(() => {
    setMarksDraft(buildMarksDraftMap(batchStudents))
  }, [selectedMarksBatchId, batchStudents])

  const labById = useMemo(() => new Map(labs.map((l) => [l.id, l])), [labs])
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units])
  const staffById = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff])
  const courseByCode = useMemo(() => new Map(courses.map((c) => [c.course_code, c])), [courses])

  const courseOptions = useMemo(() => {
    const filtered = showAllCourses ? courses : courses.filter(isPracticalCourse)
    return buildCourseFolderOptions(filtered.length > 0 ? filtered : courses)
  }, [courses, showAllCourses])

  const staffOptions = useMemo(() => buildStaffFolderOptions(staff), [staff])

  const addLabMutation = useMutation({
    mutationFn: async ({ payload, onDone }: { payload: SaveLabFacilityPayload; onDone: () => void }) => {
      const code = payload.labCode.trim().toUpperCase()
      const name = payload.labName.trim()
      if (!code || !name) throw new Error('Lab Code and Lab Name are required.')
      const tot = Math.max(1, Number(payload.totalStations) || 30)
      const wrk = Math.max(0, Math.min(tot, Number(payload.workingStations) || tot))
      const cap = Math.max(1, Math.min(Math.max(1, wrk), Number(payload.examCap) || wrk))

      const { error } = await supabase.from('lab_facilities').upsert(
        {
          institution_id: institutionId,
          academic_unit_id: payload.labUnitId || null,
          lab_code: code,
          lab_name: name,
          lab_type: payload.labType,
          block_name: payload.labBlock.trim() || null,
          room_number: payload.labRoom.trim() || null,
          total_stations: tot,
          working_stations: wrk,
          exam_usable_capacity: cap,
          software_equipment_tags: payload.labTags.trim() || null,
          incharge_staff_id: payload.labInchargeId || null,
          is_active: true,
          created_by: session?.user.id ?? null,
          updated_by: session?.user.id ?? null,
        },
        { onConflict: 'institution_id,lab_code' }
      )
      if (error) throw error
      return { code, onDone }
    },
    onSuccess: ({ code, onDone }) => {
      setErrorMsg(null)
      onDone()
      setNotice(`Saved lab facility ${code}.`)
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
    mutationFn: async (payload: AutoGenerateBatchesPayload) => {
      if (!cycle) throw new Error('Select an active Exam Cycle first.')
      if (!payload.courseId || !payload.labId || !payload.startDate) {
        throw new Error('Select a Course, Lab Facility, and Start Date.')
      }
      const sessionsArr = payload.sessionsMode === 'BOTH' ? ['FN', 'AN'] : [payload.sessionsMode]
      const { data, error } = await supabase.rpc('auto_generate_lab_exam_batches', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle.id,
        p_course_id: payload.courseId,
        p_lab_facility_id: payload.labId,
        p_start_date: payload.startDate,
        p_sessions_per_day: sessionsArr,
        p_batch_size: Math.max(1, Number(payload.batchSize) || 20),
        p_skip_sunday: payload.skipSunday,
        p_separate_arrear_batch: payload.separateArrear,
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
    mutationFn: async ({ payload, onDone }: { payload: SaveExaminersPayload; onDone: () => void }) => {
      const internalStaff = payload.internalExaminerId ? staffById.get(payload.internalExaminerId) : null
      const { error } = await supabase
        .from('lab_exam_batches')
        .update({
          internal_examiner_id: internalStaff?.id ?? null,
          internal_examiner_name: internalStaff?.full_name ?? null,
          external_examiner_name: payload.externalExaminerName.trim() || null,
          external_examiner_college: payload.externalExaminerCollege.trim() || null,
          external_examiner_mobile: payload.externalExaminerMobile.trim() || null,
          lab_attender_name: payload.labAttenderName.trim() || null,
          updated_by: session?.user.id ?? null,
        })
        .eq('id', payload.batchId)
      if (error) throw error
      return onDone
    },
    onSuccess: (onDone) => {
      onDone()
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
        const computed = computeLabStudentMarks(d)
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
          writeup_marks: computed.writeup_marks,
          execution_marks: computed.execution_marks,
          viva_marks: computed.viva_marks,
          total_see_marks: computed.total_see_marks,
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
      setNotice(
        `Synced ${res.results_updated} practical result(s) for ${res.batch_code} to Marks & Results (${res.status}).`
      )
      queryClient.invalidateQueries({ queryKey: ['lab_exam_batches', institutionId, cycle?.id] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to sync marks to results')),
  })

  const handlePrintBatch = async (batch: LabBatchRow, withMarks: boolean) => {
    try {
      await printLabBatchSheetPdf({
        institutionId,
        institutionName,
        cycle,
        batch,
        withMarks,
        lab: labById.get(batch.lab_facility_id),
        course: courseByCode.get(batch.course_code),
      })
    } catch (err) {
      setErrorMsg(extractErr(err, 'Failed to print lab batch sheet'))
    }
  }

  const selectedMarksBatch = batches.find((b) => b.id === selectedMarksBatchId) ?? null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Lab Infrastructure &amp; Practical Exam Batching {cycle ? `— ${cycle.code}` : ''}
          </h2>
          <p className="text-xs text-slate-500">
            Configure working lab stations with spare fault buffers, auto-generate collision-free practical batches,
            pair Internal &amp; External examiners, and sync SEE practical marks.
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

      {subTab === 'infra' && (
        <LabInfrastructurePanel
          canManage={canManage}
          labs={labs}
          loadingLabs={loadingLabs}
          units={units}
          unitById={unitById}
          staffById={staffById}
          staffOptions={staffOptions}
          isSavingLab={addLabMutation.isPending}
          onSaveLab={(payload, onDone) => addLabMutation.mutate({ payload, onDone })}
          onDeleteLab={(id) => deleteLabMutation.mutate(id)}
        />
      )}

      {subTab === 'batches' && (
        <LabBatchesPanel
          cycle={cycle}
          canManage={canManage}
          labs={labs}
          labById={labById}
          coursesCount={courses.length}
          courseByCode={courseByCode}
          courseOptions={courseOptions}
          staffOptions={staffOptions}
          showAllCourses={showAllCourses}
          onShowAllCoursesChange={setShowAllCourses}
          batches={batches}
          loadingBatches={loadingBatches}
          isGenerating={autoGenerateBatchesMutation.isPending}
          isSavingExaminers={saveExaminersMutation.isPending}
          onAutoGenerate={(payload) => autoGenerateBatchesMutation.mutate(payload)}
          onSaveExaminers={(payload, onDone) => saveExaminersMutation.mutate({ payload, onDone })}
          onPublishBatch={(id) => publishBatchMutation.mutate({ id, status: 'PUBLISHED' })}
          onDeleteBatch={(id) => deleteBatchMutation.mutate(id)}
          onPrintBatch={(b) => handlePrintBatch(b, false)}
          onOpenMarks={(batchId) => {
            setSelectedMarksBatchId(batchId)
            setSubTab('marks')
          }}
        />
      )}

      {subTab === 'marks' && (
        <LabMarksPanel
          batches={batches}
          selectedMarksBatchId={selectedMarksBatchId}
          onSelectMarksBatchId={setSelectedMarksBatchId}
          selectedMarksBatch={selectedMarksBatch}
          batchStudents={batchStudents}
          loadingBatchStudents={loadingBatchStudents}
          marksDraft={marksDraft}
          onUpdateDraftRow={(rowId, next) => setMarksDraft((prev) => ({ ...prev, [rowId]: next }))}
          canManage={canManage}
          canSyncResults={canSyncResults}
          isSavingMarks={saveMarksMutation.isPending}
          isSyncingResults={syncResultsMutation.isPending}
          onPrintMarksSheet={(b) => handlePrintBatch(b, true)}
          onSaveDraft={() => saveMarksMutation.mutate()}
          onSyncAndLock={() => syncResultsMutation.mutate(true)}
        />
      )}
    </div>
  )
}
