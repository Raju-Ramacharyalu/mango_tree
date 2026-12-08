export type CalendarCohortScope = string

export type CalendarTermCode =
  | 'ODD'
  | 'EVEN'
  | 'SUMMER'
  | 'ANNUAL'
  | 'TRIMESTER_1'
  | 'TRIMESTER_2'
  | 'TRIMESTER_3'
  | 'QUARTER_1'
  | 'QUARTER_2'
  | 'QUARTER_3'
  | 'QUARTER_4'

export type CalendarTemplateCode =
  | 'SEMESTER_16W'
  | 'SEMESTER_15W'
  | 'TRIMESTER_12W'
  | 'ANNUAL_34W'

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
  term: CalendarTermCode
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

export interface TenantProgramMeta {
  id: string
  code: string
  name: string
  program_level: string
  duration_years: number
}

export interface CohortTrackOption {
  id: CalendarCohortScope
  label: string
  shortLabel: string
  programLevel?: string
  yearIndex?: number
  programCode?: string
}

export const CALENDAR_TERM_GROUPS: ReadonlyArray<{
  groupLabel: string
  options: ReadonlyArray<{ value: CalendarTermCode; label: string }>
}> = [
  {
    groupLabel: 'Semester System',
    options: [
      { value: 'ODD', label: 'ODD Semester' },
      { value: 'EVEN', label: 'EVEN Semester' },
      { value: 'SUMMER', label: 'SUMMER / Fast-Track' },
    ],
  },
  {
    groupLabel: 'Annual / Year-Based',
    options: [{ value: 'ANNUAL', label: 'ANNUAL (Full Academic Year)' }],
  },
  {
    groupLabel: 'Trimester System (MBA / PGDM)',
    options: [
      { value: 'TRIMESTER_1', label: 'Trimester 1' },
      { value: 'TRIMESTER_2', label: 'Trimester 2' },
      { value: 'TRIMESTER_3', label: 'Trimester 3' },
    ],
  },
  {
    groupLabel: 'Quarter System',
    options: [
      { value: 'QUARTER_1', label: 'Quarter 1' },
      { value: 'QUARTER_2', label: 'Quarter 2' },
      { value: 'QUARTER_3', label: 'Quarter 3' },
      { value: 'QUARTER_4', label: 'Quarter 4' },
    ],
  },
]

export const CALENDAR_TEMPLATES: ReadonlyArray<{
  code: CalendarTemplateCode
  label: string
  hint: string
}> = [
  {
    code: 'SEMESTER_16W',
    label: '16-Week Semester (Engineering / Autonomous)',
    hint: 'IA-1 Wk 6, Pulse Wk 7, Remedial Wk 8–10, IA-2 Wk 12, IA-3 Wk 14, LWD Wk 16, SEE Wk 18–20',
  },
  {
    code: 'SEMESTER_15W',
    label: '15-Week Semester (3-Yr Degree / General)',
    hint: 'IA-1 Wk 6, Pulse Wk 7, Remedial Wk 8–10, IA-2 Wk 11, LWD Wk 15, SEE Wk 17–19',
  },
  {
    code: 'TRIMESTER_12W',
    label: '12-Week Trimester (MBA / PGDM)',
    hint: 'Mid-Term Wk 6, Pulse Wk 7, Clinic Wk 8–9, End-Internal Wk 10, LWD Wk 12, Exams Wk 13–14',
  },
  {
    code: 'ANNUAL_34W',
    label: '34-Week Annual (PUC / Diploma / Year-Based)',
    hint: 'Term-1 Test Wk 10, Mid-Year Pulse Wk 16, Term-2 Wk 26, Preparatory Wk 31, LWD Wk 34, Annual SEE Wk 37–40',
  },
]

export function defaultTemplateForTerm(
  term: CalendarTermCode,
  programs: TenantProgramMeta[] = []
): CalendarTemplateCode {
  if (term === 'ANNUAL') return 'ANNUAL_34W'
  if (term.startsWith('TRIMESTER_') || term.startsWith('QUARTER_')) return 'TRIMESTER_12W'
  const hasFourOrFiveYrUg = programs.some(
    (p) => normalizeProgramLevel(p.program_level, p.code) === 'UG' && Number(p.duration_years) >= 4
  )
  return programs.length > 0 && !hasFourOrFiveYrUg ? 'SEMESTER_15W' : 'SEMESTER_16W'
}

export const COHORT_OPTIONS: ReadonlyArray<CohortTrackOption> = [
  { id: 'UG_FIRST_YEAR', label: 'UG Year 1 (Sem 1 / 2)', shortLabel: 'UG Year 1' },
  { id: 'UG_SECOND_YEAR', label: 'UG Year 2 (Sem 3 / 4)', shortLabel: 'UG Year 2' },
  { id: 'UG_THIRD_YEAR', label: 'UG Year 3 (Sem 5 / 6)', shortLabel: 'UG Year 3' },
  { id: 'UG_FINAL_YEAR', label: 'UG Year 4 (Sem 7 / 8)', shortLabel: 'UG Year 4' },
  { id: 'PG_FIRST_YEAR', label: 'PG Year 1 (Sem 1 / 2)', shortLabel: 'PG Year 1' },
  { id: 'PG_SECOND_YEAR', label: 'PG Year 2 (Sem 3 / 4)', shortLabel: 'PG Year 2' },
  { id: 'ALL', label: 'All Cohorts (Common Holidays & Working Saturdays)', shortLabel: 'All Cohorts' },
]

export const COHORT_SHORT_LABELS: Record<string, string> = {
  ALL: 'All Cohorts',
  UG_FIRST_YEAR: 'UG Year 1',
  UG_SECOND_YEAR: 'UG Year 2',
  UG_THIRD_YEAR: 'UG Year 3',
  UG_FINAL_YEAR: 'UG Year 4',
  PG_FIRST_YEAR: 'PG Year 1',
  PG_SECOND_YEAR: 'PG Year 2',
  UG_HIGHER_SEM: 'UG Higher Sem',
  PG: 'PG All Sem',
}

export const EVENT_TYPE_META: Record<CalendarEventType, { label: string; cls: string }> = {
  TERM_COMMENCEMENT: { label: 'Term Start', cls: 'bg-indigo-100 text-indigo-900 border border-indigo-200' },
  HOLIDAY: { label: 'Holiday', cls: 'bg-rose-50 text-rose-800 border border-rose-200' },
  WORKING_SATURDAY: { label: 'Working Saturday', cls: 'bg-teal-50 text-teal-800 border border-teal-200' },
  IA_1: { label: 'IA-1 / Test-1 Window', cls: 'bg-amber-100 text-amber-900 border border-amber-200' },
  IA_2: { label: 'IA-2 / Test-2 Window', cls: 'bg-amber-100 text-amber-900 border border-amber-200' },
  IA_3: { label: 'IA-3 / Makeup', cls: 'bg-amber-100 text-amber-900 border border-amber-200' },
  MID_SEM_PULSE: { label: 'Mid-Term Alignment Pulse', cls: 'bg-purple-100 text-purple-900 border border-purple-200' },
  REMEDIAL_WINDOW: { label: 'Remedial & Uplift Window', cls: 'bg-orange-100 text-orange-900 border border-orange-200' },
  PRACTICAL_EXAM: { label: 'Practical / Lab Exams', cls: 'bg-cyan-100 text-cyan-900 border border-cyan-200' },
  LAST_WORKING_DAY: { label: 'Last Working Day', cls: 'bg-slate-800 text-white' },
  SEE_EXAM: { label: 'End-Term / SEE Exams', cls: 'bg-blue-100 text-blue-900 border border-blue-200' },
  RESULT_PUBLISH: { label: 'Result Publish Target', cls: 'bg-emerald-100 text-emerald-900 border border-emerald-200' },
  OTHER: { label: 'Academic Event', cls: 'bg-slate-100 text-slate-800 border border-slate-200' },
}

const PG_CODE_RE = /^(MBA|MCA|MTECH|M\.TECH|MSC|MCOM|MA|SCS|SDS|MP|MS|PGDM)/i

export function normalizeProgramLevel(programLevel?: string | null, programCode?: string | null): string {
  const raw = String(programLevel ?? '').trim().toUpperCase()
  const code = String(programCode ?? '').trim().toUpperCase()
  if (raw === 'POSTGRADUATE' || raw === 'PG') return 'PG'
  if (raw === 'UNDERGRADUATE' || raw === 'UG') return PG_CODE_RE.test(code) ? 'PG' : 'UG'
  if (raw === 'DIPLOMA' || raw === 'POLYTECHNIC') return 'DIPLOMA'
  if (raw === 'INTEGRATED' || raw === 'INT') return 'INTEGRATED'
  if (raw === 'PUC' || raw === 'PRE_UNIVERSITY' || raw === 'SCHOOL') return 'PUC'
  if (raw === 'PHD' || raw === 'DOCTORAL') return 'PHD'
  if (raw && /^[A-Z0-9]+$/.test(raw)) return raw
  return PG_CODE_RE.test(code) ? 'PG' : 'UG'
}

export function makeLevelYearScope(level: string, yearIndex: number): CalendarCohortScope {
  const norm = normalizeProgramLevel(level)
  const yr = Math.max(1, Math.min(9, Math.floor(yearIndex)))
  if (norm === 'UG') {
    if (yr === 1) return 'UG_FIRST_YEAR'
    if (yr === 2) return 'UG_SECOND_YEAR'
    if (yr === 3) return 'UG_THIRD_YEAR'
    if (yr === 4) return 'UG_FINAL_YEAR'
    return `UG_Y${yr}`
  }
  if (norm === 'PG') {
    if (yr === 1) return 'PG_FIRST_YEAR'
    if (yr === 2) return 'PG_SECOND_YEAR'
    return `PG_Y${yr}`
  }
  return `${norm}_Y${yr}`
}

export function formatCohortLabel(
  scope: CalendarCohortScope,
  term: CalendarTermCode = 'ODD',
  short = true
): string {
  if (scope === 'ALL') return short ? 'All Cohorts' : 'All Cohorts (Common Holidays & Working Saturdays)'
  if (scope === 'UG_HIGHER_SEM') return short ? 'UG Higher Sem' : 'UG Higher Semesters (Legacy)'
  if (scope === 'PG') return short ? 'PG All Sem' : 'PG Programs (Legacy)'
  if (scope.startsWith('PROG:')) {
    const code = scope.slice(5)
    return short ? `Prog: ${code}` : `Program Override: ${code}`
  }

  let level = ''
  let yr = 1
  if (scope === 'UG_FIRST_YEAR') {
    level = 'UG'
    yr = 1
  } else if (scope === 'UG_SECOND_YEAR') {
    level = 'UG'
    yr = 2
  } else if (scope === 'UG_THIRD_YEAR') {
    level = 'UG'
    yr = 3
  } else if (scope === 'UG_FINAL_YEAR') {
    level = 'UG'
    yr = 4
  } else if (scope === 'PG_FIRST_YEAR') {
    level = 'PG'
    yr = 1
  } else if (scope === 'PG_SECOND_YEAR') {
    level = 'PG'
    yr = 2
  } else {
    const m = /^([A-Z0-9]+)_Y([1-9])$/.exec(scope)
    if (m) {
      level = m[1]
      yr = Number(m[2])
    } else {
      return scope
    }
  }

  const levelDisplay =
    level === 'DIPLOMA' ? 'Diploma' : level === 'INTEGRATED' ? 'Integrated' : level === 'PUC' ? 'PUC' : level
  const isSemester = term === 'ODD' || term === 'EVEN' || term === 'SUMMER'
  const isTrimester = term.startsWith('TRIMESTER_')

  if (isSemester) {
    const s1 = (yr - 1) * 2 + 1
    const s2 = s1 + 1
    return short ? `${levelDisplay} Y${yr} (S${s1}/${s2})` : `${levelDisplay} Year ${yr} (Sem ${s1} / ${s2})`
  }
  if (isTrimester) {
    const t1 = (yr - 1) * 3 + 1
    const t3 = t1 + 2
    return short ? `${levelDisplay} Y${yr} (T${t1}–${t3})` : `${levelDisplay} Year ${yr} (Trimester ${t1}–${t3})`
  }
  return short ? `${levelDisplay} Year ${yr}` : `${levelDisplay} Year ${yr} (Annual)`
}

export function buildTenantCohortTracks(
  programs: TenantProgramMeta[],
  existingEvents: AcademicCalendarEventRow[] = [],
  term: CalendarTermCode = 'ODD'
): CohortTrackOption[] {
  const maxYearsByLevel = new Map<string, number>()

  for (const p of programs) {
    const lvl = normalizeProgramLevel(p.program_level, p.code)
    const yrs = Math.max(1, Math.min(8, Math.ceil(Number(p.duration_years) || 1)))
    maxYearsByLevel.set(lvl, Math.max(maxYearsByLevel.get(lvl) ?? 0, yrs))
  }

  if (maxYearsByLevel.size === 0) {
    maxYearsByLevel.set('UG', 4)
    maxYearsByLevel.set('PG', 2)
  }

  const levelOrder = (lvl: string): number => {
    const order: Record<string, number> = { PUC: 1, DIPLOMA: 2, UG: 3, INTEGRATED: 4, PG: 5, PHD: 6 }
    return order[lvl] ?? 10
  }

  const tracks: CohortTrackOption[] = []
  const seen = new Set<string>()

  const sortedLevels = Array.from(maxYearsByLevel.keys()).sort((a, b) => levelOrder(a) - levelOrder(b) || a.localeCompare(b))
  for (const lvl of sortedLevels) {
    const maxY = maxYearsByLevel.get(lvl) ?? 1
    for (let y = 1; y <= maxY; y += 1) {
      const id = makeLevelYearScope(lvl, y)
      if (seen.has(id)) continue
      seen.add(id)
      tracks.push({
        id,
        label: formatCohortLabel(id, term, false),
        shortLabel: formatCohortLabel(id, term, true),
        programLevel: lvl,
        yearIndex: y,
      })
    }
  }

  for (const ev of existingEvents) {
    if (ev.status === 'CANCELLED' || ev.cohort_scope === 'ALL') continue
    if (!seen.has(ev.cohort_scope)) {
      seen.add(ev.cohort_scope)
      tracks.push({
        id: ev.cohort_scope,
        label: formatCohortLabel(ev.cohort_scope, term, false),
        shortLabel: formatCohortLabel(ev.cohort_scope, term, true),
      })
    }
  }

  return tracks
}

export function resolveCohortScope(params: {
  programLevel?: string | null
  programCode?: string | null
  semesterNumber?: number | null
  periodsPerYear?: number
  availableScopes?: string[]
}): CalendarCohortScope {
  const code = String(params.programCode ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')
  if (code && params.availableScopes?.includes(`PROG:${code}`)) {
    return `PROG:${code}`
  }

  const sem = Math.max(1, Number(params.semesterNumber) || 1)
  const perYear = Math.max(1, Number(params.periodsPerYear) || 2)
  const yearIndex = Math.max(1, Math.ceil(sem / perYear))
  const level = normalizeProgramLevel(params.programLevel, params.programCode)

  return makeLevelYearScope(level, yearIndex)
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
    targetCohort === 'UG_SECOND_YEAR' ||
    targetCohort === 'UG_THIRD_YEAR' ||
    targetCohort === 'UG_FINAL_YEAR' ||
    /^UG_Y[2-9]$/.test(targetCohort)
      ? 'UG_HIGHER_SEM'
      : targetCohort === 'PG_FIRST_YEAR' || targetCohort === 'PG_SECOND_YEAR' || /^PG_Y[1-9]$/.test(targetCohort)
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

export function summarizeStaggeredTracks(
  allEvents: AcademicCalendarEventRow[],
  todayIso: string,
  trackOptions?: CohortTrackOption[],
  term: CalendarTermCode = 'ODD'
): StaggeredTrackSummary[] {
  const active = allEvents.filter((e) => e.status !== 'CANCELLED')
  const baseTracks: CohortTrackOption[] =
    trackOptions && trackOptions.length > 0
      ? trackOptions
      : buildTenantCohortTracks([], active, term)

  return baseTracks.map((tr) => {
    const direct = active.filter((e) => e.cohort_scope === tr.id)
    const merged = [...active.filter((e) => e.cohort_scope === 'ALL'), ...direct]
    const m = computeInstructionalCalendarMetrics(merged, todayIso)
    return {
      cohort: tr.id,
      shortLabel: tr.shortLabel,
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
