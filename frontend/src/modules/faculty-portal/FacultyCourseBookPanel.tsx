import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Papa from 'papaparse'
import {
  BookOpen,
  CalendarCheck2,
  ListChecks,
  FileText,
  BookMarked,
  ChevronLeft,
  Plus,
  Trash2,
  Upload,
  Download,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Search,
  Edit2,
  Clock,
  Users,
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

type BookTab = 'attendance' | 'lesson-plan' | 'cie' | 'syllabus'
type AttStatus = 'PRESENT' | 'ABSENT' | 'CONDONED' | 'MEDICAL_DUTY'
type DeliveryMode = 'LECTURE' | 'LAB' | 'TUTORIAL' | 'SEMINAR' | 'ACTIVITY'
type SessionType = 'THEORY' | 'LAB' | 'TUTORIAL' | 'EXTRA'

interface LessonPlanRow {
  id: string
  allocation_id: string
  course_id: string
  module_number: number
  session_number: number
  topic_title: string
  co_code: string | null
  planned_date: string | null
  planned_hours: number
  is_completed: boolean
  actual_date: string | null
  delivered_hours: number | null
  delivery_mode: DeliveryMode
  remarks: string | null
}

interface AttendanceSessionRow {
  id: string
  session_date: string
  period_label: string
  hours_count: number
  session_type: SessionType
  lesson_plan_id: string | null
  topic_covered: string | null
  total_students: number
  present_count: number
  absent_count: number
  created_at: string
}

interface AttendanceRecordRow {
  session_id: string
  student_id: string
  usn: string
  status: AttStatus
}

interface RosterStudent {
  student_id: string
  usn: string
  full_name: string
}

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

const NEXT_STATUS: Record<AttStatus, AttStatus> = {
  PRESENT: 'ABSENT',
  ABSENT: 'CONDONED',
  CONDONED: 'MEDICAL_DUTY',
  MEDICAL_DUTY: 'PRESENT',
}

const STATUS_STYLE: Record<AttStatus, { label: string; short: string; cls: string }> = {
  PRESENT: { label: 'Present', short: 'P', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  ABSENT: { label: 'Absent', short: 'A', cls: 'bg-red-100 text-red-800 border-red-300' },
  CONDONED: { label: 'Condoned', short: 'C', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  MEDICAL_DUTY: { label: 'Med/Duty', short: 'M', cls: 'bg-sky-100 text-sky-900 border-sky-300' },
}

function extractErr(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return String((err as { message: string }).message)
  }
  return fallback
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
  const csvRef = useRef<HTMLInputElement | null>(null)

  const [selectedClass, setSelectedClass] = useState<FacultySectionAllocationItem | null>(
    initialAllocation ?? (allocations.length === 1 ? allocations[0] : null)
  )
  const [tab, setTab] = useState<BookTab>('attendance')
  const [attView, setAttView] = useState<'TAKE' | 'REGISTER'>('TAKE')

  // Take Attendance form state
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

  // Lesson Plan add form state
  const [lpModule, setLpModule] = useState('1')
  const [lpSessionNo, setLpSessionNo] = useState('1')
  const [lpTopic, setLpTopic] = useState('')
  const [lpCo, setLpCo] = useState('CO1')
  const [lpDate, setLpDate] = useState('')
  const [lpHours, setLpHours] = useState('1')
  const [lpMode, setLpMode] = useState<DeliveryMode>('LECTURE')

  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (initialAllocation) setSelectedClass(initialAllocation)
  }, [initialAllocation])

  // 1. Fetch class student roster via canonical RPC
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
      }))
    },
  })

  // Initialize default PRESENT status for every student when roster loads (unless editing a session)
  useEffect(() => {
    if (editingSessionId || roster.length === 0) return
    setStatusMap((prev) => {
      const next: Record<string, AttStatus> = {}
      for (const s of roster) next[s.student_id] = prev[s.student_id] ?? 'PRESENT'
      return next
    })
  }, [roster, editingSessionId])

  // 2. Fetch Lesson Plans for selected allocation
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

  // 3. Fetch Conducted Attendance Sessions + All Records for cumulative register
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

  // Cumulative Attendance % per Student across all conducted sessions
  const cumulativeRegister = useMemo(() => {
    const hoursBySession = new Map(sessions.map((s) => [s.id, Number(s.hours_count || 1)]))
    const statsByStu = new Map<string, { attended: number; conducted: number; absentCount: number }>()
    for (const s of roster) statsByStu.set(s.student_id, { attended: 0, conducted: 0, absentCount: 0 })

    for (const rec of allRecords) {
      const hrs = hoursBySession.get(rec.session_id) ?? 1
      const cur = statsByStu.get(rec.student_id) ?? { attended: 0, conducted: 0, absentCount: 0 }
      cur.conducted += hrs
      if (rec.status === 'ABSENT') cur.absentCount += 1
      else cur.attended += hrs
      statsByStu.set(rec.student_id, cur)
    }

    return roster.map((s) => {
      const st = statsByStu.get(s.student_id) ?? { attended: 0, conducted: 0, absentCount: 0 }
      const pct = st.conducted > 0 ? Number(((st.attended / st.conducted) * 100).toFixed(1)) : 100
      const tier = st.conducted === 0 || pct >= minAttPct ? 'SAFE' : pct >= condAttPct ? 'CONDONATION' : 'SHORTAGE'
      return { ...s, ...st, pct, tier }
    })
  }, [roster, sessions, allRecords, minAttPct, condAttPct])

  // Attendance session save mutation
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

  // Lesson Plan mutations
  const addLessonMutation = useMutation({
    mutationFn: async () => {
      if (!selectedClass) throw new Error('Select a class first.')
      if (!lpTopic.trim()) throw new Error('Enter a topic title.')
      const { error } = await supabase.from('course_lesson_plans').insert({
        institution_id: institutionId,
        allocation_id: selectedClass.id,
        course_id: selectedClass.course_id,
        module_number: Math.max(1, Math.min(10, Number(lpModule) || 1)),
        session_number: Math.max(1, Number(lpSessionNo) || lessonPlans.length + 1),
        topic_title: lpTopic.trim(),
        co_code: lpCo.trim().toUpperCase() || null,
        planned_date: lpDate || null,
        planned_hours: Number(lpHours) || 1,
        delivery_mode: lpMode,
        created_by: session?.user.id ?? null,
        updated_by: session?.user.id ?? null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setLpTopic('')
      setLpSessionNo(String(lessonPlans.length + 2))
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
          let seq = lessonPlans.length + 1
          const rows = parsed.data
            .map((raw) => {
              const n: Record<string, string> = {}
              for (const [k, v] of Object.entries(raw)) n[k.trim().toLowerCase()] = String(v ?? '').trim()
              const topic = n.topic || n.topic_title || n.title || ''
              if (!topic) return null
              const modeRaw = (n.mode || n.delivery_mode || 'LECTURE').toUpperCase()
              const mode: DeliveryMode = ['LECTURE', 'LAB', 'TUTORIAL', 'SEMINAR', 'ACTIVITY'].includes(modeRaw)
                ? (modeRaw as DeliveryMode)
                : 'LECTURE'
              return {
                institution_id: institutionId,
                allocation_id: selectedClass.id,
                course_id: selectedClass.course_id,
                module_number: Math.max(1, Math.min(10, Number(n.module || n.module_number || 1) || 1)),
                session_number: Number(n.session || n.session_number) || seq++,
                topic_title: topic,
                co_code: (n.co || n.co_code || '').toUpperCase() || null,
                planned_date: n.date || n.planned_date || null,
                planned_hours: Number(n.hours || n.planned_hours || 1) || 1,
                delivery_mode: mode,
                created_by: session?.user.id ?? null,
                updated_by: session?.user.id ?? null,
              }
            })
            .filter((x): x is NonNullable<typeof x> => x !== null)
          if (rows.length === 0) throw new Error('No valid topic rows found. Expected column: topic (optional: module, session, co, date, hours, mode).')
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
    const lines = [
      'USN,Student_Name,Attended_Hours,Conducted_Hours,Attendance_Pct,Absent_Sessions,Eligibility_Status',
      ...cumulativeRegister.map(
        (r) =>
          `"${r.usn}","${r.full_name.replace(/"/g, '""')}",${r.attended},${r.conducted},${r.pct},${r.absentCount},"${r.tier}"`
      ),
    ]
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Attendance_Register_${selectedClass.course_code}_Sec${selectedClass.section_name}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  // Class Selector View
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
                onClick={() => {
                  setSelectedClass(cls)
                  setTab('attendance')
                  setNotice(null)
                  setErrorMsg(null)
                }}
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
                  <span>{cls.academic_year} ({cls.term})</span>
                  <span className="font-bold text-indigo-600">Open Course Book →</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  const liveCounts = roster.reduce(
    (acc, s) => {
      const st = statusMap[s.student_id] ?? 'PRESENT'
      if (st === 'ABSENT') acc.absent += 1
      else if (st === 'PRESENT') acc.present += 1
      else acc.condoned += 1
      return acc
    },
    { present: 0, absent: 0, condoned: 0 }
  )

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
      {/* Top Course Book Header */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => (allocations.length > 1 ? setSelectedClass(null) : onBack())}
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

        {/* 4 Course Book Tabs */}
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
                tab === id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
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

      {/* ===================================================================
          TAB 1: 1-TAP CLASS ATTENDANCE + CUMULATIVE SHORTAGE REGISTER
          =================================================================== */}
      {tab === 'attendance' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setAttView('TAKE')}
                className={cn(
                  'rounded-md px-3 py-1.5 font-bold transition',
                  attView === 'TAKE' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
                )}
              >
                {editingSessionId ? 'Editing Session' : '1-Tap Take Attendance'}
              </button>
              <button
                type="button"
                onClick={() => setAttView('REGISTER')}
                className={cn(
                  'rounded-md px-3 py-1.5 font-bold transition',
                  attView === 'REGISTER' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
                )}
              >
                Register &amp; Shortage ({shortageCount} &lt;{condAttPct}%)
              </button>
            </div>

            {attView === 'REGISTER' && cumulativeRegister.length > 0 && (
              <button
                type="button"
                onClick={exportAttendanceRegisterCsv}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> Export Register / Shortage CSV
              </button>
            )}
          </div>

          {attView === 'TAKE' ? (
            <div className="space-y-3">
              {/* Session Metadata Card */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
                <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Date</label>
                    <input
                      type="date"
                      value={sessionDate}
                      onChange={(e) => setSessionDate(e.target.value)}
                      className="w-full rounded border border-slate-300 px-2 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Period / Slot</label>
                    <select
                      value={periodLabel}
                      onChange={(e) => setPeriodLabel(e.target.value)}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                    >
                      {['Hour 1', 'Hour 2', 'Hour 3', 'Hour 4', 'Hour 5', 'Hour 6', 'Hour 7', 'Lab Slot A', 'Lab Slot B', 'Extra Class'].map(
                        (p) => (
                          <option key={p} value={p}>{p}</option>
                        )
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Hours</label>
                    <select
                      value={hoursCount}
                      onChange={(e) => setHoursCount(e.target.value)}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                    >
                      <option value="1">1 Hour</option>
                      <option value="2">2 Hours</option>
                      <option value="3">3 Hours (Lab)</option>
                      <option value="4">4 Hours</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Class Type</label>
                    <select
                      value={sessionType}
                      onChange={(e) => setSessionType(e.target.value as SessionType)}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                    >
                      <option value="THEORY">Theory</option>
                      <option value="LAB">Laboratory</option>
                      <option value="TUTORIAL">Tutorial</option>
                      <option value="EXTRA">Extra Class</option>
                    </select>
                  </div>
                  <div className="col-span-2 md:col-span-1">
                    <label className="block font-semibold text-slate-700 mb-1">Lesson Plan Topic</label>
                    <select
                      value={linkedLessonId}
                      onChange={(e) => {
                        const id = e.target.value
                        setLinkedLessonId(id)
                        const lp = lessonPlans.find((l) => l.id === id)
                        if (lp) setTopicCovered(`M${lp.module_number}: ${lp.topic_title}`)
                      }}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                    >
                      <option value="">-- Optional link --</option>
                      {lessonPlans.map((lp) => (
                        <option key={lp.id} value={lp.id}>
                          {lp.is_completed ? '✓ ' : ''}M{lp.module_number}·S{lp.session_number}: {lp.topic_title.slice(0, 32)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="text"
                    placeholder="Topic taught in this class (shown to students in their Live Attendance log)..."
                    value={topicCovered}
                    onChange={(e) => setTopicCovered(e.target.value)}
                    className="flex-1 min-w-[220px] rounded border border-slate-300 px-2.5 py-1.5"
                  />
                  {linkedLessonId && (
                    <label className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
                      <input
                        type="checkbox"
                        checked={markLessonCompleted}
                        onChange={(e) => setMarkLessonCompleted(e.target.checked)}
                        className="rounded border-emerald-400 text-emerald-600"
                      />
                      Mark topic completed
                    </label>
                  )}
                </div>
              </div>

              {/* 1-Tap Roster Toolbar */}
              <div className="rounded-xl border border-slate-200 bg-white p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 font-extrabold">
                    Present: {liveCounts.present}
                  </span>
                  <span className="rounded-full bg-red-100 text-red-800 px-2.5 py-0.5 font-extrabold">
                    Absent: {liveCounts.absent}
                  </span>
                  {liveCounts.condoned > 0 && (
                    <span className="rounded-full bg-amber-100 text-amber-900 px-2.5 py-0.5 font-extrabold">
                      Condoned/Med: {liveCounts.condoned}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2 top-2" />
                    <input
                      type="text"
                      placeholder="Filter USN/name..."
                      value={rosterSearch}
                      onChange={(e) => setRosterSearch(e.target.value)}
                      className="rounded border border-slate-300 pl-7 pr-2 py-1 text-xs w-40"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next: Record<string, AttStatus> = {}
                      for (const s of roster) next[s.student_id] = 'PRESENT'
                      setStatusMap(next)
                    }}
                    className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    All Present
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next: Record<string, AttStatus> = {}
                      for (const s of roster) next[s.student_id] = 'ABSENT'
                      setStatusMap(next)
                    }}
                    className="rounded border border-red-300 bg-red-50 px-2.5 py-1 font-semibold text-red-700 hover:bg-red-100"
                  >
                    All Absent
                  </button>
                </div>
              </div>

              {/* 1-Tap Student Cards Grid */}
              {loadingRoster ? (
                <div className="py-8 text-center text-xs text-slate-500">Loading section student roster...</div>
              ) : roster.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500 space-y-1">
                  <Users className="h-7 w-7 text-slate-300 mx-auto" />
                  <p className="font-bold text-slate-700">No Students Allotted to Section {selectedClass.section_name}</p>
                  <p>
                    Ask your HOD to allot students under <strong>Department Desk (HOD) → Section &amp; Faculty Allocations → Student → Section Allotment</strong>.
                  </p>
                </div>
              ) : (
                <>
                  <p className="text-[11px] text-slate-500 px-1">
                    Tap any student card to cycle: <strong>Present (P)</strong> → <strong>Absent (A)</strong> →{' '}
                    <strong>Condoned (C)</strong> → <strong>Medical/Duty (M)</strong>.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {visibleRoster.map((s) => {
                      const st = statusMap[s.student_id] ?? 'PRESENT'
                      const meta = STATUS_STYLE[st]
                      return (
                        <button
                          key={s.student_id}
                          type="button"
                          onClick={() =>
                            setStatusMap((prev) => ({
                              ...prev,
                              [s.student_id]: NEXT_STATUS[prev[s.student_id] ?? 'PRESENT'],
                            }))
                          }
                          className={cn(
                            'text-left rounded-xl border p-3 flex items-center justify-between gap-2 transition select-none',
                            st === 'ABSENT'
                              ? 'border-red-300 bg-red-50/70'
                              : st === 'PRESENT'
                                ? 'border-slate-200 bg-white hover:border-indigo-300'
                                : 'border-amber-300 bg-amber-50/50'
                          )}
                        >
                          <div className="min-w-0">
                            <p className="font-mono text-xs font-extrabold text-slate-900">{s.usn}</p>
                            <p className="text-[11px] text-slate-600 truncate">{s.full_name}</p>
                          </div>
                          <span className={cn('rounded-lg border px-2.5 py-1 text-xs font-extrabold shrink-0', meta.cls)}>
                            {meta.short} · {meta.label}
                          </span>
                        </button>
                      )
                    })}
                  </div>

                  {/* Sticky Save Bar */}
                  <div className="sticky bottom-3 z-20 rounded-xl border border-indigo-200 bg-white/95 backdrop-blur px-4 py-3 shadow-md flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      {sessionDate} · {periodLabel} ({hoursCount} hr) ·{' '}
                      <strong className="text-emerald-700">{liveCounts.present}P</strong> /{' '}
                      <strong className="text-red-700">{liveCounts.absent}A</strong>
                    </span>
                    <div className="flex items-center gap-2">
                      {editingSessionId && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSessionId(null)
                            setNotice(null)
                          }}
                          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                        >
                          Cancel Edit
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={saveAttendanceMutation.isPending}
                        onClick={() => saveAttendanceMutation.mutate()}
                        className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
                      >
                        <CalendarCheck2 className="h-4 w-4" />
                        {saveAttendanceMutation.isPending
                          ? 'Saving Attendance...'
                          : editingSessionId
                            ? 'Update Attendance Session'
                            : 'Save Attendance Session'}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          ) : (
            /* REGISTER & SHORTAGE SUMMARY SUB-VIEW */
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2.5 text-xs">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                  <p className="text-[10px] font-bold uppercase text-emerald-700">Safe (≥{minAttPct}%)</p>
                  <p className="text-xl font-extrabold text-emerald-900">
                    {cumulativeRegister.filter((r) => r.tier === 'SAFE').length}
                  </p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                  <p className="text-[10px] font-bold uppercase text-amber-800">Condonation ({condAttPct}–{Math.max(condAttPct, minAttPct - 1)}%)</p>
                  <p className="text-xl font-extrabold text-amber-900">{condonationCount}</p>
                </div>
                <div className="rounded-xl border border-red-200 bg-red-50/70 p-3">
                  <p className="text-[10px] font-bold uppercase text-red-700">Shortage (&lt;{condAttPct}%)</p>
                  <p className="text-xl font-extrabold text-red-700">{shortageCount}</p>
                </div>
              </div>

              {/* Cumulative Student Register */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
                  Cumulative Attendance Register ({cumulativeRegister.length} Students)
                </div>
                <div className="overflow-x-auto max-h-80">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-600 sticky top-0">
                      <tr>
                        <th className="px-3 py-2">USN</th>
                        <th className="px-3 py-2">Student Name</th>
                        <th className="px-3 py-2 text-center">Attended / Cond.</th>
                        <th className="px-3 py-2 text-center">%</th>
                        <th className="px-3 py-2 text-right">SEE Eligibility</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {cumulativeRegister.map((r) => (
                        <tr key={r.student_id} className={r.tier === 'SHORTAGE' ? 'bg-red-50/40' : ''}>
                          <td className="px-3 py-2 font-mono font-bold text-slate-900">{r.usn}</td>
                          <td className="px-3 py-2 text-slate-700">{r.full_name}</td>
                          <td className="px-3 py-2 text-center font-mono">
                            {r.attended} / {r.conducted} hr
                          </td>
                          <td className="px-3 py-2 text-center font-extrabold">{r.pct.toFixed(1)}%</td>
                          <td className="px-3 py-2 text-right">
                            <span
                              className={cn(
                                'rounded-full px-2 py-0.5 text-[10px] font-bold',
                                r.tier === 'SAFE'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : r.tier === 'CONDONATION'
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-red-100 text-red-800'
                              )}
                            >
                              {r.tier === 'SAFE' ? 'ELIGIBLE' : r.tier}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Conducted Sessions History */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
                  Conducted Class Sessions ({sessions.length})
                </div>
                {loadingSessions ? (
                  <p className="p-4 text-xs text-slate-500 text-center">Loading sessions...</p>
                ) : sessions.length === 0 ? (
                  <p className="p-6 text-xs text-slate-500 text-center">No attendance sessions recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {sessions.map((s) => (
                      <div key={s.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 flex items-center gap-1.5">
                            <Clock className="h-3.5 w-3.5 text-indigo-500" />
                            {s.session_date} · {s.period_label} ({s.hours_count} hr · {s.session_type})
                          </p>
                          <p className="text-[11px] text-slate-600 truncate">
                            {s.topic_covered || 'No topic recorded'} —{' '}
                            <strong className="text-emerald-700">{s.present_count}P</strong> /{' '}
                            <strong className="text-red-700">{s.absent_count}A</strong>
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleLoadSessionForEdit(s)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Edit2 className="h-3 w-3" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`Delete attendance session ${s.session_date} (${s.period_label})?`)) {
                                deleteSessionMutation.mutate(s.id)
                              }
                            }}
                            className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================
          TAB 2: LESSON PLANNER & SYLLABUS DELIVERY LOG
          =================================================================== */}
      {tab === 'lesson-plan' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Lesson Planner &amp; Delivery Progress — {syllabusPct}% Completed ({completedPlans}/{lessonPlans.length})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Plan module-wise lectures/labs, link them during attendance taking, and track NBA/NAAC syllabus coverage.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {matchedSyllabus && (
                  <button
                    type="button"
                    disabled={seedFromSyllabusMutation.isPending}
                    onClick={() => seedFromSyllabusMutation.mutate()}
                    className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-900 hover:bg-indigo-100"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Seed from BOS Syllabus
                  </button>
                )}
                <input
                  ref={csvRef}
                  type="file"
                  accept=".csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) handleLessonCsvUpload(f)
                    e.target.value = ''
                  }}
                />
                <button
                  type="button"
                  onClick={() => csvRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Upload className="h-3.5 w-3.5" /> Upload CSV
                </button>
              </div>
            </div>

            <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${syllabusPct}%` }}
              />
            </div>

            {/* Add Session Form */}
            <div className="grid grid-cols-2 md:grid-cols-12 gap-2 pt-2 border-t border-slate-100 items-end">
              <div className="md:col-span-1">
                <label className="block font-semibold text-slate-600 mb-1">Mod</label>
                <select
                  value={lpModule}
                  onChange={(e) => setLpModule(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-1.5 py-1.5"
                >
                  {[1, 2, 3, 4, 5].map((m) => (
                    <option key={m} value={String(m)}>M{m}</option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-1">
                <label className="block font-semibold text-slate-600 mb-1">Class #</label>
                <input
                  type="number"
                  min={1}
                  value={lpSessionNo}
                  onChange={(e) => setLpSessionNo(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-1.5"
                />
              </div>
              <div className="col-span-2 md:col-span-4">
                <label className="block font-semibold text-slate-600 mb-1">Topic Title *</label>
                <input
                  type="text"
                  placeholder="e.g. Laplace Transforms of Periodic Functions"
                  value={lpTopic}
                  onChange={(e) => setLpTopic(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div className="md:col-span-1">
                <label className="block font-semibold text-slate-600 mb-1">CO</label>
                <input
                  type="text"
                  value={lpCo}
                  onChange={(e) => setLpCo(e.target.value.toUpperCase())}
                  className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono uppercase"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block font-semibold text-slate-600 mb-1">Planned Date</label>
                <input
                  type="date"
                  value={lpDate}
                  onChange={(e) => setLpDate(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-1.5"
                />
              </div>
              <div className="md:col-span-1">
                <label className="block font-semibold text-slate-600 mb-1">Hrs</label>
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={lpHours}
                  onChange={(e) => setLpHours(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-1.5"
                />
              </div>
              <div className="md:col-span-1">
                <label className="block font-semibold text-slate-600 mb-1">Mode</label>
                <select
                  value={lpMode}
                  onChange={(e) => setLpMode(e.target.value as DeliveryMode)}
                  className="w-full rounded border border-slate-300 bg-white px-1 py-1.5"
                >
                  <option value="LECTURE">Lec</option>
                  <option value="LAB">Lab</option>
                  <option value="TUTORIAL">Tut</option>
                  <option value="SEMINAR">Sem</option>
                  <option value="ACTIVITY">Act</option>
                </select>
              </div>
              <div className="col-span-2 md:col-span-1">
                <button
                  type="button"
                  disabled={addLessonMutation.isPending}
                  onClick={() => addLessonMutation.mutate()}
                  className="w-full inline-flex items-center justify-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            {loadingPlans ? (
              <p className="p-6 text-xs text-slate-500 text-center">Loading lesson plan...</p>
            ) : lessonPlans.length === 0 ? (
              <p className="p-8 text-xs text-slate-500 text-center">
                No lesson plan sessions created yet. Add topics above, upload a CSV, or click <strong>Seed from BOS Syllabus</strong>.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {lessonPlans.map((lp) => (
                  <div
                    key={lp.id}
                    className={cn(
                      'px-4 py-2.5 flex flex-wrap items-center justify-between gap-2',
                      lp.is_completed && 'bg-emerald-50/40'
                    )}
                  >
                    <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-[220px]">
                      <input
                        type="checkbox"
                        checked={lp.is_completed}
                        onChange={() => toggleLessonDoneMutation.mutate(lp)}
                        className="mt-0.5 rounded border-emerald-400 text-emerald-600"
                      />
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="rounded bg-indigo-100 px-1.5 py-0.2 text-[10px] font-bold text-indigo-900">
                            M{lp.module_number} · #{lp.session_number}
                          </span>
                          {lp.co_code && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] font-mono font-bold text-slate-700">
                              {lp.co_code}
                            </span>
                          )}
                          <span className={cn('font-semibold text-slate-900', lp.is_completed && 'line-through text-slate-500')}>
                            {lp.topic_title}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {lp.delivery_mode} · {lp.planned_hours} hr · Planned: {lp.planned_date || 'TBA'}
                          {lp.is_completed && lp.actual_date ? ` · Delivered: ${lp.actual_date}` : ''}
                        </p>
                      </div>
                    </label>
                    <button
                      type="button"
                      onClick={() => deleteLessonMutation.mutate(lp.id)}
                      className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 3: COMPONENT-WISE BOS CIE MARKS (DIRECT EMBED)
          =================================================================== */}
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

      {/* ===================================================================
          TAB 4: BOS SYLLABUS & CO REFERENCE
          =================================================================== */}
      {tab === 'syllabus' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
          {!matchedSyllabus ? (
            <p className="text-slate-500 text-center py-6">
              BOS Syllabus has not been published for <strong>{selectedClass.course_code}</strong> yet.
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-sm font-bold text-indigo-950">
                  {matchedSyllabus.course_code} — {matchedSyllabus.course_title}
                </h3>
                <span className="rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-[10px] font-bold">
                  {matchedSyllabus.approval_status}
                </span>
              </div>
              {Array.isArray(matchedSyllabus.modules_json) &&
                matchedSyllabus.modules_json.map((m) => (
                  <div key={m.module_number} className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                    <p className="font-bold text-slate-900">
                      Module {m.module_number}: {m.title}
                    </p>
                    <p className="text-slate-600 mt-1 whitespace-pre-line">{m.content}</p>
                  </div>
                ))}
              {matchedSyllabus.outcomes.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-1">
                  <p className="font-bold text-slate-800">Course Outcomes:</p>
                  {matchedSyllabus.outcomes.map((o) => (
                    <p key={o.co_code} className="text-slate-600">
                      <strong>{o.co_code}:</strong> {o.description}{' '}
                      {o.target_bloom_level && <span className="text-indigo-700">({o.target_bloom_level})</span>}
                    </p>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
