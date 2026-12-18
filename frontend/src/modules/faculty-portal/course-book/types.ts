export type BookTab = 'attendance' | 'lesson-plan' | 'cie' | 'syllabus'
export type AttStatus = 'PRESENT' | 'ABSENT' | 'CONDONED' | 'MEDICAL_DUTY'
export type DeliveryMode = 'LECTURE' | 'LAB' | 'TUTORIAL' | 'SEMINAR' | 'ACTIVITY'
export type SessionType = 'THEORY' | 'LAB' | 'TUTORIAL' | 'EXTRA'
export type AttendanceTier = 'SAFE' | 'CONDONATION' | 'SHORTAGE'

export interface LessonPlanRow {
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

export interface AttendanceSessionRow {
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

export interface AttendanceRecordRow {
  session_id: string
  student_id: string
  usn: string
  status: AttStatus
}

export interface RosterStudent {
  student_id: string
  usn: string
  full_name: string
  home_program_code?: string | null
  course_slot_type?: string | null
}

export interface CumulativeAttendanceRow extends RosterStudent {
  attended: number
  conducted: number
  absentCount: number
  pct: number
  tier: AttendanceTier
}

export interface AddLessonPayload {
  moduleNumber: number
  sessionNumber: number
  topicTitle: string
  coCode: string
  plannedDate: string
  plannedHours: number
  deliveryMode: DeliveryMode
}

export const PERIOD_SLOTS = [
  'Hour 1',
  'Hour 2',
  'Hour 3',
  'Hour 4',
  'Hour 5',
  'Hour 6',
  'Hour 7',
  'Lab Slot A',
  'Lab Slot B',
  'Extra Class',
] as const

export const NEXT_STATUS: Record<AttStatus, AttStatus> = {
  PRESENT: 'ABSENT',
  ABSENT: 'CONDONED',
  CONDONED: 'MEDICAL_DUTY',
  MEDICAL_DUTY: 'PRESENT',
}

export const STATUS_STYLE: Record<AttStatus, { label: string; short: string; cls: string }> = {
  PRESENT: { label: 'Present', short: 'P', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  ABSENT: { label: 'Absent', short: 'A', cls: 'bg-red-100 text-red-800 border-red-300' },
  CONDONED: { label: 'Condoned', short: 'C', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  MEDICAL_DUTY: { label: 'Med/Duty', short: 'M', cls: 'bg-sky-100 text-sky-900 border-sky-300' },
}

export function extractErr(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return String((err as { message: string }).message)
  }
  return fallback
}

export function countAttendanceStatuses(
  roster: RosterStudent[],
  statusMap: Record<string, AttStatus>
): { present: number; absent: number; condoned: number } {
  return roster.reduce(
    (acc, s) => {
      const st = statusMap[s.student_id] ?? 'PRESENT'
      if (st === 'ABSENT') acc.absent += 1
      else if (st === 'PRESENT') acc.present += 1
      else acc.condoned += 1
      return acc
    },
    { present: 0, absent: 0, condoned: 0 }
  )
}

export function computeCumulativeRegister(
  roster: RosterStudent[],
  sessions: Pick<AttendanceSessionRow, 'id' | 'hours_count'>[],
  allRecords: AttendanceRecordRow[],
  minAttPct: number,
  condAttPct: number
): CumulativeAttendanceRow[] {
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
    const tier: AttendanceTier =
      st.conducted === 0 || pct >= minAttPct ? 'SAFE' : pct >= condAttPct ? 'CONDONATION' : 'SHORTAGE'
    return { ...s, ...st, pct, tier }
  })
}

export function parseLessonCsvRows(
  parsedData: Array<Record<string, string>>,
  startSeq: number,
  ctx: { institutionId: string; allocationId: string; courseId: string; userId: string | null }
): Array<{
  institution_id: string
  allocation_id: string
  course_id: string
  module_number: number
  session_number: number
  topic_title: string
  co_code: string | null
  planned_date: string | null
  planned_hours: number
  delivery_mode: DeliveryMode
  created_by: string | null
  updated_by: string | null
}> {
  let seq = startSeq
  const validModes: readonly string[] = ['LECTURE', 'LAB', 'TUTORIAL', 'SEMINAR', 'ACTIVITY']

  return parsedData
    .map((raw) => {
      const n: Record<string, string> = {}
      for (const [k, v] of Object.entries(raw)) n[k.trim().toLowerCase()] = String(v ?? '').trim()
      const topic = n.topic || n.topic_title || n.title || ''
      if (!topic) return null
      const modeRaw = (n.mode || n.delivery_mode || 'LECTURE').toUpperCase()
      const mode: DeliveryMode = validModes.includes(modeRaw) ? (modeRaw as DeliveryMode) : 'LECTURE'
      return {
        institution_id: ctx.institutionId,
        allocation_id: ctx.allocationId,
        course_id: ctx.courseId,
        module_number: Math.max(1, Math.min(10, Number(n.module || n.module_number || 1) || 1)),
        session_number: Number(n.session || n.session_number) || seq++,
        topic_title: topic,
        co_code: (n.co || n.co_code || '').toUpperCase() || null,
        planned_date: n.date || n.planned_date || null,
        planned_hours: Number(n.hours || n.planned_hours || 1) || 1,
        delivery_mode: mode,
        created_by: ctx.userId,
        updated_by: ctx.userId,
      }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
}

export function buildAttendanceRegisterCsv(rows: CumulativeAttendanceRow[]): string {
  const lines = [
    'USN,Student_Name,Attended_Hours,Conducted_Hours,Attendance_Pct,Absent_Sessions,Eligibility_Status',
    ...rows.map(
      (r) =>
        `"${r.usn}","${r.full_name.replace(/"/g, '""')}",${r.attended},${r.conducted},${r.pct},${r.absentCount},"${r.tier}"`
    ),
  ]
  return '\uFEFF' + lines.join('\r\n')
}
