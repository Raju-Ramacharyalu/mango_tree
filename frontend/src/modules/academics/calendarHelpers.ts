export type CalendarCohortScope =
  | 'ALL'
  | 'UG_FIRST_YEAR'
  | 'UG_SECOND_YEAR'
  | 'UG_THIRD_YEAR'
  | 'UG_FINAL_YEAR'
  | 'PG_FIRST_YEAR'
  | 'PG_SECOND_YEAR'
  | 'UG_HIGHER_SEM'
  | 'PG'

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

export const COHORT_OPTIONS: ReadonlyArray<{ id: CalendarCohortScope; label: string; shortLabel: string }> = [
  { id: 'UG_FIRST_YEAR', label: 'UG 1st / 2nd Sem (1st Year — KCET / COMEDK)', shortLabel: 'UG 1st/2nd Sem' },
  { id: 'UG_SECOND_YEAR', label: 'UG 3rd / 4th Sem (2nd Year — Lateral / DCET)', shortLabel: 'UG 3rd/4th Sem' },
  { id: 'UG_THIRD_YEAR', label: 'UG 5th / 6th Sem (3rd Year)', shortLabel: 'UG 5th/6th Sem' },
  { id: 'UG_FINAL_YEAR', label: 'UG 7th / 8th Sem (Final Year / Internship)', shortLabel: 'UG 7th/8th Sem' },
  { id: 'PG_FIRST_YEAR', label: 'PG 1st / 2nd Sem (PGCET — Staggered +1–2 Mo)', shortLabel: 'PG 1st/2nd Sem' },
  { id: 'PG_SECOND_YEAR', label: 'PG 3rd / 4th Sem (M.Tech / MBA / MCA Senior)', shortLabel: 'PG 3rd/4th Sem' },
  { id: 'ALL', label: 'All Cohorts (Common Holidays & Working Saturdays)', shortLabel: 'All Cohorts' },
]

export const COHORT_SHORT_LABELS: Record<CalendarCohortScope, string> = {
  ALL: 'All Cohorts',
  UG_FIRST_YEAR: 'UG 1st/2nd Sem',
  UG_SECOND_YEAR: 'UG 3rd/4th Sem',
  UG_THIRD_YEAR: 'UG 5th/6th Sem',
  UG_FINAL_YEAR: 'UG 7th/8th Sem',
  PG_FIRST_YEAR: 'PG 1st/2nd Sem',
  PG_SECOND_YEAR: 'PG 3rd/4th Sem',
  UG_HIGHER_SEM: 'UG Higher Sem',
  PG: 'PG All Sem',
}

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

const PG_CODE_RE = /^(MBA|MCA|MTECH|M\.TECH|MSC|MCOM|MA|SCS|SDS|MP|MS)/i

export function resolveCohortScope(params: {
  programLevel?: string | null
  programCode?: string | null
  semesterNumber?: number | null
}): CalendarCohortScope {
  const sem = Math.max(1, Number(params.semesterNumber) || 1)
  const lvl = String(params.programLevel ?? '').trim().toUpperCase()
  const code = String(params.programCode ?? '').trim().toUpperCase()
  const isPg = lvl === 'PG' || lvl === 'POSTGRADUATE' || PG_CODE_RE.test(code)

  if (isPg) {
    return sem <= 2 ? 'PG_FIRST_YEAR' : 'PG_SECOND_YEAR'
  }
  if (sem <= 2) return 'UG_FIRST_YEAR'
  if (sem <= 4) return 'UG_SECOND_YEAR'
  if (sem <= 6) return 'UG_THIRD_YEAR'
  return 'UG_FINAL_YEAR'
}

export function filterEventsForCohort(
  allEvents: AcademicCalendarEventRow[],
  targetCohort: CalendarCohortScope
): AcademicCalendarEventRow[] {
  const active = allEvents.filter((e) => e.status !== 'CANCELLED')
  if (targetCohort === 'ALL') {
    return active.filter((e) => e.cohort_scope === 'ALL')
  }

  const common = active.filter((e) => e.cohort_scope === 'ALL')
  const direct = active.filter((e) => e.cohort_scope === targetCohort)
  if (direct.length > 0) {
    return [...common, ...direct].sort((a, b) => a.planned_start_date.localeCompare(b.planned_start_date))
  }

  const fallbackScope: CalendarCohortScope | null =
    targetCohort === 'UG_SECOND_YEAR' || targetCohort === 'UG_THIRD_YEAR' || targetCohort === 'UG_FINAL_YEAR'
      ? 'UG_HIGHER_SEM'
      : targetCohort === 'PG_FIRST_YEAR' || targetCohort === 'PG_SECOND_YEAR'
        ? 'PG'
        : null

  const fallback = fallbackScope ? active.filter((e) => e.cohort_scope === fallbackScope) : []
  return [...common, ...fallback].sort((a, b) => a.planned_start_date.localeCompare(b.planned_start_date))
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T00:00:00Z`).getTime()
  const b = new Date(`${toIso}T00:00:00Z`).getTime()
  if (Number.isNaN(a) || Number.isNaN(b)) return 0
  return Math.round((b - a) / 86400000)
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
  activeMilestone: AcademicCalendarEventRow | null
  overdueCount: number
  nextMilestone: AcademicCalendarEventRow | null
  nextHolidayOrWorkingSat: AcademicCalendarEventRow | null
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

  const openMilestones = milestones
    .filter((e) => e.status !== 'COMPLETED' && !e.actual_completed_date)
    .sort((a, b) => a.planned_start_date.localeCompare(b.planned_start_date))

  const activeMilestone =
    openMilestones.find((e) => e.planned_start_date <= todayIso && e.planned_end_date >= todayIso) ?? null

  const overdueCount = openMilestones.filter((e) => e.planned_end_date < todayIso).length

  const nextMilestone =
    openMilestones.find((e) => e.planned_start_date > todayIso) ??
    openMilestones.find((e) => e.planned_end_date >= todayIso) ??
    null

  const nextHolidayOrWorkingSat =
    active
      .filter((e) => (e.event_type === 'HOLIDAY' || e.event_type === 'WORKING_SATURDAY') && e.planned_end_date >= todayIso)
      .sort((a, b) => a.planned_start_date.localeCompare(b.planned_start_date))[0] ?? null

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
    activeMilestone,
    overdueCount,
    nextMilestone,
    nextHolidayOrWorkingSat,
  }
}

export interface StaggeredTrackSummary {
  cohort: CalendarCohortScope
  shortLabel: string
  configured: boolean
  termStart: string | null
  lastWorkingDay: string | null
  plannedWorkingDays: number
  elapsedWorkingDays: number
  adherencePct: number
  overdueCount: number
  activeMilestone: AcademicCalendarEventRow | null
  nextMilestone: AcademicCalendarEventRow | null
}

export const PRIMARY_STAGGERED_TRACKS: ReadonlyArray<CalendarCohortScope> = [
  'UG_FIRST_YEAR',
  'UG_SECOND_YEAR',
  'UG_THIRD_YEAR',
  'UG_FINAL_YEAR',
  'PG_FIRST_YEAR',
  'PG_SECOND_YEAR',
]

export function summarizeStaggeredTracks(
  allEvents: AcademicCalendarEventRow[],
  todayIso: string
): StaggeredTrackSummary[] {
  const active = allEvents.filter((e) => e.status !== 'CANCELLED')
  const extraLegacy: CalendarCohortScope[] = []
  if (active.some((e) => e.cohort_scope === 'UG_HIGHER_SEM')) extraLegacy.push('UG_HIGHER_SEM')
  if (active.some((e) => e.cohort_scope === 'PG')) extraLegacy.push('PG')

  const tracks: CalendarCohortScope[] = [...PRIMARY_STAGGERED_TRACKS, ...extraLegacy]
  return tracks.map((cohort) => {
    const direct = active.filter((e) => e.cohort_scope === cohort)
    const merged = [...active.filter((e) => e.cohort_scope === 'ALL'), ...direct]
    const m = computeInstructionalCalendarMetrics(merged, todayIso)
    return {
      cohort,
      shortLabel: COHORT_SHORT_LABELS[cohort],
      configured: direct.length > 0,
      termStart: m.termStart,
      lastWorkingDay: m.lastWorkingDay,
      plannedWorkingDays: m.plannedInstructionalDays,
      elapsedWorkingDays: m.elapsedInstructionalDays,
      adherencePct: m.adherencePct,
      overdueCount: m.overdueCount,
      activeMilestone: m.activeMilestone,
      nextMilestone: m.nextMilestone,
    }
  })
}

export function previewWeek1Anchor(commencementIso: string): {
  actualStartIso: string
  week1MondayIso: string
  isMidWeek: boolean
  wasSundayShifted: boolean
  dayName: string
} {
  const dt = new Date(`${commencementIso}T00:00:00Z`)
  if (Number.isNaN(dt.getTime())) {
    return {
      actualStartIso: commencementIso,
      week1MondayIso: commencementIso,
      isMidWeek: false,
      wasSundayShifted: false,
      dayName: '',
    }
  }
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const dow = dt.getUTCDay()
  if (dow === 0) {
    const nextMon = new Date(dt)
    nextMon.setUTCDate(nextMon.getUTCDate() + 1)
    const iso = nextMon.toISOString().slice(0, 10)
    return {
      actualStartIso: iso,
      week1MondayIso: iso,
      isMidWeek: false,
      wasSundayShifted: true,
      dayName: 'Mon',
    }
  }
  const mon = new Date(dt)
  mon.setUTCDate(mon.getUTCDate() - (dow - 1))
  return {
    actualStartIso: commencementIso,
    week1MondayIso: mon.toISOString().slice(0, 10),
    isMidWeek: dow > 1,
    wasSundayShifted: false,
    dayName: dayNames[dow],
  }
}
