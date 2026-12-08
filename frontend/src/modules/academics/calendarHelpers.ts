export type CalendarCohortScope = 'ALL' | 'UG_FIRST_YEAR' | 'UG_HIGHER_SEM' | 'PG'
export type CalendarEventType =
  | 'TERM_COMMENCEMENT'
  | 'HOLIDAY'
  | 'WORKING_SATURDAY'
  | 'IA_1'
  | 'IA_2'
  | 'IA_3'
  | 'MID_SEM_PULSE'
  | 'REMEDIAL_WINDOW'
  | 'PRACTICAL_EXAM'
  | 'LAST_WORKING_DAY'
  | 'SEE_EXAM'
  | 'RESULT_PUBLISH'
  | 'OTHER'

export type CalendarEventStatus = 'PLANNED' | 'ACTIVE' | 'COMPLETED' | 'DELAYED' | 'CANCELLED'

export interface AcademicCalendarEventRow {
  id: string
  institution_id: string
  academic_year: string
  term: 'ODD' | 'EVEN' | 'SUMMER'
  cohort_scope: CalendarCohortScope
  program_id: string | null
  semester_number: number | null
  event_type: CalendarEventType
  title: string
  planned_start_date: string
  planned_end_date: string
  actual_completed_date: string | null
  status: CalendarEventStatus
  remarks: string | null
  created_at: string
  updated_at: string
}

export const COHORT_OPTIONS: ReadonlyArray<{ id: CalendarCohortScope; label: string }> = [
  { id: 'ALL', label: 'All Cohorts (Institution-Wide)' },
  { id: 'UG_FIRST_YEAR', label: 'UG 1st Year (Staggered KCET/COMEDK)' },
  { id: 'UG_HIGHER_SEM', label: 'UG Higher Semesters (3rd / 5th / 7th)' },
  { id: 'PG', label: 'PG Programs (M.Tech / MBA / MCA)' },
]

export const EVENT_TYPE_META: Record<CalendarEventType, { label: string; cls: string }> = {
  TERM_COMMENCEMENT: { label: 'Term Start', cls: 'bg-indigo-100 text-indigo-900 border border-indigo-200' },
  HOLIDAY: { label: 'Holiday', cls: 'bg-rose-50 text-rose-800 border border-rose-200' },
  WORKING_SATURDAY: { label: 'Working Saturday', cls: 'bg-teal-50 text-teal-800 border border-teal-200' },
  IA_1: { label: 'IA-1 Window', cls: 'bg-amber-100 text-amber-900 border border-amber-200' },
  IA_2: { label: 'IA-2 Window', cls: 'bg-amber-100 text-amber-900 border border-amber-200' },
  IA_3: { label: 'IA-3 / Makeup', cls: 'bg-amber-100 text-amber-900 border border-amber-200' },
  MID_SEM_PULSE: { label: 'Mid-Sem Alignment Pulse', cls: 'bg-purple-100 text-purple-900 border border-purple-200' },
  REMEDIAL_WINDOW: { label: 'Remedial & Uplift Window', cls: 'bg-orange-100 text-orange-900 border border-orange-200' },
  PRACTICAL_EXAM: { label: 'Practical / Lab Exams', cls: 'bg-cyan-100 text-cyan-900 border border-cyan-200' },
  LAST_WORKING_DAY: { label: 'Last Working Day', cls: 'bg-slate-800 text-white' },
  SEE_EXAM: { label: 'SEE Theory Exams', cls: 'bg-blue-100 text-blue-900 border border-blue-200' },
  RESULT_PUBLISH: { label: 'Result Publish Target', cls: 'bg-emerald-100 text-emerald-900 border border-emerald-200' },
  OTHER: { label: 'Academic Event', cls: 'bg-slate-100 text-slate-800 border border-slate-200' },
}

export function computeInstructionalCalendarMetrics(
  events: AcademicCalendarEventRow[],
  todayIso: string
): {
  termStart: string | null
  lastWorkingDay: string | null
  plannedInstructionalDays: number
  elapsedInstructionalDays: number
  holidaysCount: number
  workingSaturdaysCount: number
  milestonesTotal: number
  milestonesCompleted: number
  milestonesOnTime: number
  adherencePct: number
  nextMilestone: AcademicCalendarEventRow | null
} {
  const active = events.filter((e) => e.status !== 'CANCELLED')
  const startEv = active.find((e) => e.event_type === 'TERM_COMMENCEMENT') ?? null
  const lwdEv = active.find((e) => e.event_type === 'LAST_WORKING_DAY') ?? null

  const holidayDates = new Set<string>()
  const workingSatDates = new Set<string>()

  const expandRange = (fromIso: string, toIso: string, target: Set<string>) => {
    const start = new Date(`${fromIso}T00:00:00Z`)
    const end = new Date(`${toIso}T00:00:00Z`)
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return
    const cur = new Date(start)
    let guard = 0
    while (cur <= end && guard < 366) {
      target.add(cur.toISOString().slice(0, 10))
      cur.setUTCDate(cur.getUTCDate() + 1)
      guard += 1
    }
  }

  for (const ev of active) {
    if (ev.event_type === 'HOLIDAY') expandRange(ev.planned_start_date, ev.planned_end_date, holidayDates)
    if (ev.event_type === 'WORKING_SATURDAY') expandRange(ev.planned_start_date, ev.planned_end_date, workingSatDates)
  }

  let plannedInstructionalDays = 0
  let elapsedInstructionalDays = 0

  if (startEv && lwdEv) {
    const start = new Date(`${startEv.planned_start_date}T00:00:00Z`)
    const end = new Date(`${lwdEv.planned_end_date}T00:00:00Z`)
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && start <= end) {
      const cur = new Date(start)
      let guard = 0
      while (cur <= end && guard < 366) {
        const iso = cur.toISOString().slice(0, 10)
        const dow = cur.getUTCDay()
        const isWorkday = (dow >= 1 && dow <= 5 && !holidayDates.has(iso)) || (dow === 6 && workingSatDates.has(iso))
        if (isWorkday) {
          plannedInstructionalDays += 1
          if (iso <= todayIso) elapsedInstructionalDays += 1
        }
        cur.setUTCDate(cur.getUTCDate() + 1)
        guard += 1
      }
    }
  }

  const milestones = active.filter((e) => e.event_type !== 'HOLIDAY' && e.event_type !== 'WORKING_SATURDAY')
  const completed = milestones.filter((e) => e.status === 'COMPLETED' || Boolean(e.actual_completed_date))
  const onTime = completed.filter(
    (e) => !e.actual_completed_date || e.actual_completed_date <= e.planned_end_date
  )
  const dueOrCompleted = milestones.filter(
    (e) => e.planned_end_date <= todayIso || e.status === 'COMPLETED' || Boolean(e.actual_completed_date)
  )

  const adherencePct =
    dueOrCompleted.length > 0 ? Math.round((onTime.length / dueOrCompleted.length) * 100) : 100

  const upcoming = milestones
    .filter((e) => e.status !== 'COMPLETED' && !e.actual_completed_date && e.planned_end_date >= todayIso)
    .sort((a, b) => a.planned_start_date.localeCompare(b.planned_start_date))

  return {
    termStart: startEv?.planned_start_date ?? null,
    lastWorkingDay: lwdEv?.planned_end_date ?? null,
    plannedInstructionalDays,
    elapsedInstructionalDays,
    holidaysCount: holidayDates.size,
    workingSaturdaysCount: workingSatDates.size,
    milestonesTotal: milestones.length,
    milestonesCompleted: completed.length,
    milestonesOnTime: onTime.length,
    adherencePct,
    nextMilestone: upcoming[0] ?? null,
  }
}
