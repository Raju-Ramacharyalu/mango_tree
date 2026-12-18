import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Papa from 'papaparse'
import {
  AlertTriangle,
  BookMarked,
  BookOpen,
  CalendarCheck2,
  CheckCircle2,
  ChevronLeft,
  FileText,
  ListChecks,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { useInstitutionPolicy } from '@/services/institutionPolicy'
import type {
  FacultyProfileSummary,
  FacultySectionAllocationItem,
  FacultySyllabusItem,
  SectionRosterResponse,
} from '@/types/facultyPortal'
import { FacultyCieMarksPanel } from './FacultyCieMarksPanel'
import { cn } from '@/utils/cn'
import {
  buildAttendanceRegisterCsv,
  computeCumulativeRegister,
  countAttendanceStatuses,
  extractErr,
  NEXT_STATUS,
  parseLessonCsvRows,
  type AddLessonPayload,
  type AttendanceRecordRow,
  type AttendanceSessionRow,
  type AttStatus,
  type BookTab,
  type LessonPlanRow,
  type RosterStudent,
  type SessionType,
} from './course-book/types'
import { CourseBookAttendanceTab } from './course-book/CourseBookAttendanceTab'
import { CourseBookLessonPlanTab } from './course-book/CourseBookLessonPlanTab'
import { CourseBookSyllabusTab } from './course-book/CourseBookSyllabusTab'

interface Props {
  institutionId: string
  institutionName: string
  activeCycleId: string | null
  faculty: FacultyProfileSummary
  allocations: FacultySectionAllocationItem[]
  syllabi: FacultySyllabusItem[]
  initialAllocation?: FacultySectionAllocationItem | null
  onBack: () => void
}

export function FacultyCourseBookPanel({
  institutionId,
  institutionName,
  activeCycleId,
  faculty,
  allocations,
  syllabi,
  initialAllocation = null,
  onBack,
}: Props) {
  const queryClient = useQueryClient()
  const { session } = useAppStore()
  const { data: instPolicy } = useInstitutionPolicy(institutionId)
  const minAttPct = instPolicy?.min_attendance_pct ?? 85
  const condAttPct = instPolicy?.condonation_attendance_pct ?? 75

  const [selectedClass, setSelectedClass] = useState<FacultySectionAllocationItem | null>(
    initialAllocation ?? (allocations.length === 1 ? allocations[0] : null)
  )
  const [tab, setTab] = useState<BookTab>('attendance')
  const [attView, setAttView] = useState<'TAKE' | 'REGISTER'>('TAKE')

  const [editingSessionId, setEditingSessionId] = useState<string | null>(null)
  const [sessionDate, setSessionDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [periodLabel, setPeriodLabel] = useState('Hour 1')
  const [hoursCount, setHoursCount] = useState('1')
  const [sessionType, setSessionType] = useState<SessionType>('THEORY')
  const [linkedLessonId, setLinkedLessonId] = useState('')
  const [topicCovered, setTopicCovered] = useState('')
  const [markLessonCompleted, setMarkLessonCompleted] = useState(true)
  const [rosterSearch, setRosterSearch] = useState('')
  const [statusMap, setStatusMap] = useState<Record<string, AttStatus>>({})

  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (initialAllocation) setSelectedClass(initialAllocation)
  }, [initialAllocation])

  const selectClassCleanly = (cls: FacultySectionAllocationItem | null) => {
    setSelectedClass(cls)
    setTab('attendance')
    setAttView('TAKE')
    setEditingSessionId(null)
    setLinkedLessonId('')
    setTopicCovered('')
    setRosterSearch('')
    setStatusMap({})
    setNotice(null)
    setErrorMsg(null)
  }

  const { data: roster = [], isLoading: loadingRoster } = useQuery<RosterStudent[]>({
    queryKey: ['course_book_roster', institutionId, selectedClass?.id],
    enabled: Boolean(selectedClass?.id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_faculty_section_roster', {
        p_institution_id: institutionId,
        p_allocation_id: selectedClass!.id,
      })
      if (error) throw error
      const res = data as SectionRosterResponse
      return (res.students ?? []).map((s) => ({
        student_id: s.student_id,
        usn: s.usn,
        full_name: s.full_name,
        home_program_code: s.home_program_code ?? null,
        course_slot_type: s.course_slot_type ?? null,
      }))
    },
  })

  useEffect(() => {
    if (editingSessionId || roster.length === 0) return
    setStatusMap((prev) => {
      const next: Record<string, AttStatus> = {}
      for (const s of roster) next[s.student_id] = prev[s.student_id] ?? 'PRESENT'
      return next
    })
  }, [roster, editingSessionId])

  const { data: lessonPlans = [], isLoading: loadingPlans } = useQuery<LessonPlanRow[]>({
    queryKey: ['course_lesson_plans', institutionId, selectedClass?.id],
    enabled: Boolean(selectedClass?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('course_lesson_plans')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('allocation_id', selectedClass!.id)
        .order('module_number', { ascending: true })
        .order('session_number', { ascending: true })
      if (error) throw error
      return (data ?? []) as LessonPlanRow[]
    },
  })

  const { data: sessions = [], isLoading: loadingSessions } = useQuery<AttendanceSessionRow[]>({
    queryKey: ['attendance_sessions', institutionId, selectedClass?.id],
    enabled: Boolean(selectedClass?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('attendance_sessions')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('allocation_id', selectedClass!.id)
        .order('session_date', { ascending: false })
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as AttendanceSessionRow[]
    },
  })

  const sessionIdsKey = useMemo(() => sessions.map((s) => s.id).join(','), [sessions])

  const { data: allRecords = [] } = useQuery<AttendanceRecordRow[]>({
    queryKey: ['attendance_records_for_alloc', institutionId, selectedClass?.id, sessionIdsKey],
    enabled: Boolean(selectedClass?.id && sessions.length > 0),
    queryFn: async () => {
      const ids = sessions.map((s) => s.id)
      const collected: AttendanceRecordRow[] = []
      for (let i = 0; i < ids.length; i += 50) {
        const { data, error } = await supabase
          .from('attendance_records')
          .select('session_id, student_id, usn, status')
          .eq('institution_id', institutionId)
          .in('session_id', ids.slice(i, i + 50))
        if (error) throw error
        collected.push(...((data ?? []) as AttendanceRecordRow[]))
      }
      return collected
    },
  })

  const matchedSyllabus = useMemo(() => {
    if (!selectedClass) return null
    return syllabi.find((s) => s.course_id === selectedClass.course_id) ?? null
  }, [syllabi, selectedClass])

  const cumulativeRegister = useMemo(
    () => computeCumulativeRegister(roster, sessions, allRecords, minAttPct, condAttPct),
    [roster, sessions, allRecords, minAttPct, condAttPct]
  )

  const saveAttendanceMutation = useMutation({
    mutationFn: async () => {
      if (!selectedClass) throw new Error('Select a class first.')
      if (roster.length === 0) throw new Error('No students found in this section roster.')
      const records = roster.map((s) => ({
        student_id: s.student_id,
        usn: s.usn,
        status: statusMap[s.student_id] ?? 'PRESENT',
      }))
      const { data, error } = await supabase.rpc('save_class_attendance_session', {
        p_institution_id: institutionId,
        p_allocation_id: selectedClass.id,
        p_session_date: sessionDate,
        p_period_label: periodLabel,
        p_hours_count: Number(hoursCount) || 1,
        p_session_type: sessionType,
        p_topic_covered: topicCovered.trim() || null,
        p_records: records,
        p_lesson_plan_id: linkedLessonId || null,
        p_mark_lesson_completed: Boolean(linkedLessonId && markLessonCompleted),
        p_session_id: editingSessionId || null,
      })
      if (error) throw error
      return data as { session_id: string; total_students: number; present_count: number; absent_count: number }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(
        `${editingSessionId ? 'Updated' : 'Saved'} attendance (${sessionDate} · ${periodLabel}): ${res.present_count} Present / ${res.absent_count} Absent out of ${res.total_students}.`
      )
      setEditingSessionId(null)
      setLinkedLessonId('')
      setTopicCovered('')
      const resetMap: Record<string, AttStatus> = {}
      for (const s of roster) resetMap[s.student_id] = 'PRESENT'
      setStatusMap(resetMap)
      queryClient.invalidateQueries({ queryKey: ['attendance_sessions', institutionId, selectedClass?.id] })
      queryClient.invalidateQueries({ queryKey: ['course_lesson_plans', institutionId, selectedClass?.id] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to save attendance')),
  })

  const deleteSessionMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      const { error } = await supabase.from('attendance_sessions').delete().eq('id', sessionId)
      if (error) throw error
    },
    onSuccess: () => {
      setNotice('Attendance session deleted.')
      queryClient.invalidateQueries({ queryKey: ['attendance_sessions', institutionId, selectedClass?.id] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to delete session')),
  })

  const addLessonMutation = useMutation({
    mutationFn: async ({ payload, onDone }: { payload: AddLessonPayload; onDone: () => void }) => {
      if (!selectedClass) throw new Error('Select a class first.')
      if (!payload.topicTitle) throw new Error('Enter a topic title.')
      const { error } = await supabase.from('course_lesson_plans').insert({
        institution_id: institutionId,
        allocation_id: selectedClass.id,
        course_id: selectedClass.course_id,
        module_number: payload.moduleNumber,
        session_number: payload.sessionNumber,
        topic_title: payload.topicTitle,
        co_code: payload.coCode || null,
        planned_date: payload.plannedDate || null,
        planned_hours: payload.plannedHours,
        delivery_mode: payload.deliveryMode,
        created_by: session?.user.id ?? null,
        updated_by: session?.user.id ?? null,
      })
      if (error) throw error
      return onDone
    },
    onSuccess: (onDone) => {
      setErrorMsg(null)
      onDone()
      setNotice('Added topic to Lesson Planner.')
      queryClient.invalidateQueries({ queryKey: ['course_lesson_plans', institutionId, selectedClass?.id] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to add lesson topic')),
  })

  const toggleLessonDoneMutation = useMutation({
    mutationFn: async (row: LessonPlanRow) => {
      const nextDone = !row.is_completed
      const { error } = await supabase
        .from('course_lesson_plans')
        .update({
          is_completed: nextDone,
          actual_date: nextDone ? new Date().toISOString().slice(0, 10) : null,
          delivered_hours: nextDone ? (row.delivered_hours ?? row.planned_hours) : null,
          updated_by: session?.user.id ?? null,
        })
        .eq('id', row.id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['course_lesson_plans', institutionId, selectedClass?.id] })
    },
  })

  const deleteLessonMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('course_lesson_plans').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['course_lesson_plans', institutionId, selectedClass?.id] })
    },
  })

  const seedFromSyllabusMutation = useMutation({
    mutationFn: async () => {
      if (!selectedClass || !matchedSyllabus) throw new Error('No BOS syllabus modules found for this course.')
      const mods = (matchedSyllabus.modules_json ?? []).filter((m) => m.title?.trim() || m.content?.trim())
      if (mods.length === 0) throw new Error('BOS syllabus has no populated modules yet.')
      let seq = lessonPlans.length + 1
      const rows = mods.map((m) => ({
        institution_id: institutionId,
        allocation_id: selectedClass.id,
        course_id: selectedClass.course_id,
        module_number: m.module_number,
        session_number: seq++,
        topic_title: m.title?.trim() || `Module ${m.module_number} Overview`,
        co_code: `CO${Math.min(5, m.module_number)}`,
        planned_hours: 2,
        delivery_mode: 'LECTURE',
        created_by: session?.user.id ?? null,
        updated_by: session?.user.id ?? null,
      }))
      const { error } = await supabase.from('course_lesson_plans').insert(rows)
      if (error) throw error
      return rows.length
    },
    onSuccess: (cnt) => {
      setErrorMsg(null)
      setNotice(`Seeded ${cnt} module topic(s) from BOS Syllabus into Lesson Planner.`)
      queryClient.invalidateQueries({ queryKey: ['course_lesson_plans', institutionId, selectedClass?.id] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to seed from syllabus')),
  })

  const handleLessonCsvUpload = (file: File) => {
    if (!selectedClass) return
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (parsed) => {
        try {
          const rows = parseLessonCsvRows(parsed.data, lessonPlans.length + 1, {
            institutionId,
            allocationId: selectedClass.id,
            courseId: selectedClass.course_id,
            userId: session?.user.id ?? null,
          })
          if (rows.length === 0) {
            throw new Error(
              'No valid topic rows found. Expected column: topic (optional: module, session, co, date, hours, mode).'
            )
          }
          const { error } = await supabase.from('course_lesson_plans').insert(rows)
          if (error) throw error
          setErrorMsg(null)
          setNotice(`Imported ${rows.length} lesson plan sessions from CSV.`)
          queryClient.invalidateQueries({ queryKey: ['course_lesson_plans', institutionId, selectedClass.id] })
        } catch (err) {
          setErrorMsg(extractErr(err, 'CSV import failed'))
        }
      },
    })
  }

  const handleLoadSessionForEdit = (sess: AttendanceSessionRow) => {
    setEditingSessionId(sess.id)
    setSessionDate(sess.session_date)
    setPeriodLabel(sess.period_label)
    setHoursCount(String(sess.hours_count))
    setSessionType(sess.session_type)
    setLinkedLessonId(sess.lesson_plan_id ?? '')
    setTopicCovered(sess.topic_covered ?? '')
    const map: Record<string, AttStatus> = {}
    for (const s of roster) map[s.student_id] = 'PRESENT'
    for (const r of allRecords) {
      if (r.session_id === sess.id) map[r.student_id] = r.status
    }
    setStatusMap(map)
    setAttView('TAKE')
    setNotice(`Editing attendance session: ${sess.session_date} · ${sess.period_label}.`)
  }

  const exportAttendanceRegisterCsv = () => {
    if (!selectedClass) return
    const csvBody = buildAttendanceRegisterCsv(cumulativeRegister)
    const blob = new Blob([csvBody], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Attendance_Register_${selectedClass.course_code}_Sec${selectedClass.section_name}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!selectedClass) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Faculty Course Book</h2>
            <p className="text-xs text-slate-500">
              Choose an assigned class to manage 1-Tap Attendance, Lesson Planner, BOS CIE Marks, and Syllabus.
            </p>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ChevronLeft className="h-4 w-4" /> Back to Portal
          </button>
        </div>

        {allocations.length === 0 ? (
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-6 text-center text-xs text-blue-900 space-y-1">
            <BookOpen className="h-7 w-7 text-blue-500 mx-auto" />
            <p className="font-bold">No Classroom Sections Allocated Yet</p>
            <p>
              Ask your HOD / Dean to assign your courses &amp; sections under{' '}
              <strong>Department Desk (HOD) → Section &amp; Faculty Allocations</strong>.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {allocations.map((cls) => (
              <button
                key={cls.id}
                type="button"
                onClick={() => selectClassCleanly(cls)}
                className="text-left rounded-2xl border border-slate-200 bg-white p-4 hover:border-indigo-400 hover:shadow-sm transition space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-extrabold text-indigo-900">{cls.course_code}</span>
                  <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold text-indigo-800">
                    {cls.program_code} · Sem {cls.semester_number} · Sec {cls.section_name}
                  </span>
                </div>
                <p className="text-xs font-semibold text-slate-800 line-clamp-2">{cls.course_title}</p>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                  <span>
                    {cls.academic_year} ({cls.term})
                  </span>
                  <span className="font-bold text-indigo-600">Open Course Book →</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  const liveCounts = countAttendanceStatuses(roster, statusMap)
  const visibleRoster = roster.filter((s) => {
    const q = rosterSearch.trim().toLowerCase()
    if (!q) return true
    return s.usn.toLowerCase().includes(q) || s.full_name.toLowerCase().includes(q)
  })
  const completedPlans = lessonPlans.filter((l) => l.is_completed).length
  const syllabusPct = lessonPlans.length > 0 ? Math.round((completedPlans / lessonPlans.length) * 100) : 0
  const shortageCount = cumulativeRegister.filter((r) => r.tier === 'SHORTAGE').length
  const condonationCount = cumulativeRegister.filter((r) => r.tier === 'CONDONATION').length

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => (allocations.length > 1 ? selectClassCleanly(null) : onBack())}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 shrink-0"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> {allocations.length > 1 ? 'My Classes' : 'Portal'}
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-sm font-extrabold text-indigo-950">{selectedClass.course_code}</span>
                <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-bold text-indigo-900">
                  {selectedClass.program_code} · Sem {selectedClass.semester_number} · Sec {selectedClass.section_name}
                </span>
                <span className="text-[11px] text-slate-500">
                  {roster.length} Students · {sessions.length} Classes Logged · {syllabusPct}% Syllabus
                </span>
              </div>
              <p className="text-xs text-slate-600 truncate mt-0.5">{selectedClass.course_title}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onBack}
            className="text-xs font-semibold text-indigo-600 hover:underline shrink-0"
          >
            Home
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-2 border-t border-slate-100 text-xs">
          {(
            [
              { id: 'attendance', label: `Attendance (${sessions.length})`, icon: CalendarCheck2 },
              { id: 'lesson-plan', label: `Lesson Plan (${completedPlans}/${lessonPlans.length})`, icon: ListChecks },
              { id: 'cie', label: 'CIE / IA Marks', icon: FileText },
              { id: 'syllabus', label: 'BOS Syllabus', icon: BookMarked },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id)
                setNotice(null)
                setErrorMsg(null)
              }}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 rounded-xl py-2 px-2.5 font-bold transition',
                tab === id ? 'bg-indigo-600 text-white shadow-xs' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{label}</span>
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

      {tab === 'attendance' && (
        <CourseBookAttendanceTab
          sectionName={selectedClass.section_name}
          attView={attView}
          onAttViewChange={setAttView}
          minAttPct={minAttPct}
          condAttPct={condAttPct}
          shortageCount={shortageCount}
          condonationCount={condonationCount}
          cumulativeRegister={cumulativeRegister}
          onExportRegisterCsv={exportAttendanceRegisterCsv}
          editingSessionId={editingSessionId}
          onCancelEdit={() => {
            setEditingSessionId(null)
            setNotice(null)
          }}
          sessionDate={sessionDate}
          onSessionDateChange={setSessionDate}
          periodLabel={periodLabel}
          onPeriodLabelChange={setPeriodLabel}
          hoursCount={hoursCount}
          onHoursCountChange={setHoursCount}
          sessionType={sessionType}
          onSessionTypeChange={setSessionType}
          lessonPlans={lessonPlans}
          linkedLessonId={linkedLessonId}
          onSelectLinkedLesson={(id) => {
            setLinkedLessonId(id)
            const lp = lessonPlans.find((l) => l.id === id)
            if (lp) setTopicCovered(`M${lp.module_number}: ${lp.topic_title}`)
          }}
          topicCovered={topicCovered}
          onTopicCoveredChange={setTopicCovered}
          markLessonCompleted={markLessonCompleted}
          onMarkLessonCompletedChange={setMarkLessonCompleted}
          roster={roster}
          visibleRoster={visibleRoster}
          loadingRoster={loadingRoster}
          rosterSearch={rosterSearch}
          onRosterSearchChange={setRosterSearch}
          statusMap={statusMap}
          onToggleStudentStatus={(studentId) =>
            setStatusMap((prev) => ({
              ...prev,
              [studentId]: NEXT_STATUS[prev[studentId] ?? 'PRESENT'],
            }))
          }
          onMarkAll={(status) => {
            const next: Record<string, AttStatus> = {}
            for (const s of roster) next[s.student_id] = status
            setStatusMap(next)
          }}
          liveCounts={liveCounts}
          isSavingAttendance={saveAttendanceMutation.isPending}
          onSaveAttendance={() => saveAttendanceMutation.mutate()}
          sessions={sessions}
          loadingSessions={loadingSessions}
          onEditSession={handleLoadSessionForEdit}
          onDeleteSession={(sessionId) => deleteSessionMutation.mutate(sessionId)}
        />
      )}

      {tab === 'lesson-plan' && (
        <CourseBookLessonPlanTab
          lessonPlans={lessonPlans}
          loadingPlans={loadingPlans}
          completedPlans={completedPlans}
          syllabusPct={syllabusPct}
          hasSyllabus={Boolean(matchedSyllabus)}
          isSeedingFromSyllabus={seedFromSyllabusMutation.isPending}
          isAddingLesson={addLessonMutation.isPending}
          onSeedFromSyllabus={() => seedFromSyllabusMutation.mutate()}
          onUploadCsv={handleLessonCsvUpload}
          onAddLesson={(payload, onDone) => addLessonMutation.mutate({ payload, onDone })}
          onToggleDone={(row) => toggleLessonDoneMutation.mutate(row)}
          onDeleteLesson={(id) => deleteLessonMutation.mutate(id)}
        />
      )}

      {tab === 'cie' && (
        <FacultyCieMarksPanel
          institutionId={institutionId}
          institutionName={institutionName}
          activeCycleId={activeCycleId}
          faculty={faculty}
          allocations={[selectedClass]}
          initialAllocation={selectedClass}
          onBack={() => setTab('attendance')}
        />
      )}

      {tab === 'syllabus' && (
        <CourseBookSyllabusTab courseCode={selectedClass.course_code} syllabus={matchedSyllabus} />
      )}
    </div>
  )
}
