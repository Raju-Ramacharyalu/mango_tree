import { getDefaultAcademicYear } from '@/utils/academicYear'
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  Calendar as CalendarIcon,
  CalendarDays,
  CheckCircle2,
  Clock,
  Sparkles,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { cn } from '@/utils/cn'
import {
  buildTenantCohortTracks,
  computeInstructionalCalendarMetrics,
  diffDaysIso,
  EVENT_TYPE_META,
  filterEventsForCohort,
  formatCohortLabel,
  summarizeStaggeredTracks,
  type AcademicCalendarEventRow,
  type CalendarCohortScope,
  type CalendarEventType,
  type CalendarTermCode,
  type TenantProgramMeta,
} from './calendarHelpers'

export type CalendarBannerAction =
  | 'CHARTER'
  | 'IA_MARKS'
  | 'COURSE_BOOK'
  | 'GOALS_GROWTH'
  | 'ATTENDANCE'
  | 'EXAMS'
  | 'HALL_TICKET'

interface Props {
  institutionId: string
  variant: 'dashboard' | 'faculty' | 'student'
  cohortScopes?: CalendarCohortScope[]
  programCodes?: string[]
  compact?: boolean
  onNavigateAction?: (action: CalendarBannerAction) => void
}

function resolveActionForMilestone(
  variant: 'faculty' | 'student',
  eventType: CalendarEventType
): { label: string; action: CalendarBannerAction } | null {
  if (variant === 'faculty') {
    if (eventType === 'TERM_COMMENCEMENT' || eventType === 'MID_SEM_PULSE') {
      return { label: 'Open Learning Charters', action: 'CHARTER' }
    }
    if (eventType === 'IA_1' || eventType === 'IA_2' || eventType === 'IA_3') {
      return { label: 'Enter IA Checkpoints', action: 'IA_MARKS' }
    }
    if (eventType === 'REMEDIAL_WINDOW' || eventType === 'LAST_WORKING_DAY') {
      return { label: 'Open Course Book', action: 'COURSE_BOOK' }
    }
    return null
  }

  if (eventType === 'TERM_COMMENCEMENT' || eventType === 'MID_SEM_PULSE' || eventType === 'LAST_WORKING_DAY') {
    return { label: 'Open Goals & Growth', action: 'GOALS_GROWTH' }
  }
  if (eventType === 'IA_1' || eventType === 'IA_2' || eventType === 'IA_3' || eventType === 'REMEDIAL_WINDOW') {
    return { label: 'View IA & Attendance', action: 'ATTENDANCE' }
  }
  if (eventType === 'PRACTICAL_EXAM' || eventType === 'SEE_EXAM') {
    return { label: 'Exams & Hall Ticket', action: 'EXAMS' }
  }
  return null
}

function formatCountdown(todayIso: string, startIso: string, endIso: string): string {
  if (startIso <= todayIso && endIso >= todayIso) {
    const left = diffDaysIso(todayIso, endIso)
    return left === 0 ? 'Ends Today' : `Active · ${left}d left`
  }
  const days = diffDaysIso(todayIso, startIso)
  if (days === 1) return 'Starts Tomorrow'
  if (days > 1) return `In ${days} days`
  return startIso
}

export function AcademicCalendarBanner({
  institutionId,
  variant,
  cohortScopes = [],
  programCodes = [],
  compact = false,
  onNavigateAction,
}: Props) {
  const { activeAcademicYear, activeTerm } = useAppStore()
  const ay = activeAcademicYear || getDefaultAcademicYear()
  const preferredTerm = (activeTerm as CalendarTermCode) || 'ODD'
  const todayIso = new Date().toISOString().slice(0, 10)

  const { data: tenantPrograms = [] } = useQuery<TenantProgramMeta[]>({
    queryKey: ['calendar_tenant_programs', institutionId],
    enabled: Boolean(institutionId),
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('programs')
        .select('id, code, name, program_level, duration_years')
        .eq('institution_id', institutionId)
        .eq('is_active', true)
        .is('deleted_at', null)
      if (error) throw error
      return (data ?? []).map((p) => ({
        id: String(p.id),
        code: String(p.code),
        name: String(p.name),
        program_level: String(p.program_level ?? 'UG'),
        duration_years: Number(p.duration_years ?? 4),
      }))
    },
  })

  const { data: allAyEvents = [], isLoading } = useQuery<AcademicCalendarEventRow[]>({
    queryKey: ['academic_calendar_banner', institutionId, ay, preferredTerm],
    enabled: Boolean(institutionId),
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('academic_calendar_events')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('academic_year', ay)
        .neq('status', 'CANCELLED')
        .order('planned_start_date', { ascending: true })
      if (error) throw error
      return (data ?? []) as AcademicCalendarEventRow[]
    },
  })

  const { activeEvents, effectiveTerm } = useMemo(() => {
    const exact = allAyEvents.filter((e) => e.term === preferredTerm)
    if (exact.length > 0) return { activeEvents: exact, effectiveTerm: preferredTerm }
    const annual = allAyEvents.filter((e) => e.term === 'ANNUAL')
    if (annual.length > 0) return { activeEvents: annual, effectiveTerm: 'ANNUAL' as CalendarTermCode }
    if (allAyEvents.length > 0) {
      const firstTerm = allAyEvents[0].term
      return {
        activeEvents: allAyEvents.filter((e) => e.term === firstTerm),
        effectiveTerm: firstTerm,
      }
    }
    return { activeEvents: [] as AcademicCalendarEventRow[], effectiveTerm: preferredTerm }
  }, [allAyEvents, preferredTerm])

  const tenantTracks = useMemo(
    () => buildTenantCohortTracks(tenantPrograms, activeEvents, effectiveTerm),
    [tenantPrograms, activeEvents, effectiveTerm]
  )

  const dashboardTracks = useMemo(
    () => summarizeStaggeredTracks(activeEvents, todayIso, tenantTracks, effectiveTerm).filter((t) => t.configured),
    [activeEvents, todayIso, tenantTracks, effectiveTerm]
  )

  const uniqueScopes = useMemo(() => {
    const available = new Set(activeEvents.map((e) => e.cohort_scope))
    const resolvedOverrides = programCodes
      .map((c) => `PROG:${c.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')}`)
      .filter((k) => available.has(k))
    const clean = Array.from(new Set([...resolvedOverrides, ...cohortScopes.filter((s) => s !== 'ALL')]))
    if (clean.length > 0) return clean
    if (dashboardTracks.length > 0) return dashboardTracks.slice(0, 3).map((t) => t.cohort)
    return [] as CalendarCohortScope[]
  }, [activeEvents, programCodes, cohortScopes, dashboardTracks])

  const cohortSummaries = useMemo(
    () =>
      uniqueScopes
        .map((scope) => {
          const evs = filterEventsForCohort(activeEvents, scope)
          const hasTrackMilestone = evs.some((e) => e.event_type !== 'HOLIDAY' && e.event_type !== 'WORKING_SATURDAY')
          return {
            scope,
            label: formatCohortLabel(scope, effectiveTerm, true),
            hasTrackMilestone,
            metrics: computeInstructionalCalendarMetrics(evs, todayIso),
          }
        })
        .filter((s) => s.hasTrackMilestone),
    [uniqueScopes, activeEvents, effectiveTerm, todayIso]
  )

  if (isLoading) return null

  if (variant === 'dashboard') {
    const nextCommonHoliday =
      activeEvents
        .filter(
          (e) =>
            (e.event_type === 'HOLIDAY' || e.event_type === 'WORKING_SATURDAY') &&
            e.planned_end_date >= todayIso
        )
        .sort((a, b) => a.planned_start_date.localeCompare(b.planned_start_date))[0] ?? null

    if (dashboardTracks.length === 0) {
      return (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-amber-950">
            <CalendarIcon className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              <strong>Academic Calendar Not Configured for AY {ay} ({effectiveTerm.replace('_', ' ')}):</strong> Set
              staggered schedules for your institution&apos;s program tracks so Faculty and Student portals display live
              milestone alerts.
            </span>
          </div>
          <Link
            to="/academics?tab=ACADEMIC_CALENDAR"
            className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-3 py-1.5 font-bold text-white hover:bg-amber-700 shrink-0"
          >
            Configure Calendars <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )
    }

    const totalOverdue = dashboardTracks.reduce((s, t) => s + t.overdueCount, 0)
    const avgAdherence = Math.round(
      dashboardTracks.reduce((s, t) => s + t.adherencePct, 0) / Math.max(1, dashboardTracks.length)
    )

    return (
      <div className="rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50/70 via-white to-emerald-50/40 p-4 space-y-3 text-xs shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-extrabold text-slate-900 text-sm">
              <CalendarDays className="h-4 w-4 text-indigo-600" />
              Live Academic Calendar — AY {ay} ({effectiveTerm.replace('_', ' ')})
            </span>
            <span className="rounded-full bg-emerald-100 text-emerald-900 px-2.5 py-0.5 text-[11px] font-bold">
              Adherence {avgAdherence}%
            </span>
            {totalOverdue > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 text-rose-800 px-2.5 py-0.5 text-[11px] font-bold">
                <AlertTriangle className="h-3 w-3" /> {totalOverdue} Overdue Sign-Off{totalOverdue > 1 ? 's' : ''}
              </span>
            )}
            {nextCommonHoliday && (
              <span className="rounded-full bg-slate-100 text-slate-700 px-2.5 py-0.5 text-[11px] font-medium">
                {nextCommonHoliday.event_type === 'HOLIDAY' ? 'Next Holiday' : 'Working Sat'}:{' '}
                <strong>{nextCommonHoliday.title}</strong> ({nextCommonHoliday.planned_start_date})
              </span>
            )}
          </div>
          <Link
            to="/academics?tab=ACADEMIC_CALENDAR"
            className="inline-flex items-center gap-1 font-bold text-indigo-700 hover:text-indigo-900"
          >
            Manage Staggered Calendars <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {dashboardTracks.map((t) => {
            const focus = t.activeMilestone ?? t.nextMilestone
            const meta = focus ? EVENT_TYPE_META[focus.event_type] : null
            const isActiveNow = Boolean(t.activeMilestone)
            return (
              <div
                key={t.cohort}
                className={cn(
                  'rounded-lg border bg-white p-3 space-y-1',
                  isActiveNow ? 'border-indigo-400 ring-1 ring-indigo-200' : 'border-slate-200'
                )}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-bold text-slate-900">{t.shortLabel}</span>
                  <span className="font-mono text-[10px] text-slate-500">
                    Day {t.elapsedWorkingDays}/{t.plannedWorkingDays}
                  </span>
                </div>
                {focus ? (
                  <>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className={cn('rounded-full px-2 py-0.2 text-[10px] font-bold', meta?.cls)}>
                        {meta?.label}
                      </span>
                      <span
                        className={cn(
                          'text-[10px] font-extrabold',
                          isActiveNow ? 'text-indigo-700' : 'text-slate-600'
                        )}
                      >
                        {formatCountdown(todayIso, focus.planned_start_date, focus.planned_end_date)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-700 truncate font-medium">{focus.title}</p>
                  </>
                ) : (
                  <p className="text-[11px] text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" /> All scheduled milestones completed
                  </p>
                )}
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  if (cohortSummaries.length === 0) return null

  const primary = cohortSummaries[0]
  const focus = primary.metrics.activeMilestone ?? primary.metrics.nextMilestone
  const isActiveNow = Boolean(primary.metrics.activeMilestone)
  const meta = focus ? EVENT_TYPE_META[focus.event_type] : null
  const cta = focus ? resolveActionForMilestone(variant, focus.event_type) : null
  const hol = primary.metrics.nextHolidayOrWorkingSat

  if (compact) {
    return (
      <div
        className={cn(
          'rounded-2xl border p-3 space-y-2 text-xs shadow-xs',
          isActiveNow ? 'border-indigo-300 bg-indigo-50/90' : 'border-slate-200 bg-white'
        )}
      >
        <div className="flex items-center justify-between gap-1.5">
          <span className="inline-flex items-center gap-1 font-extrabold text-indigo-950">
            <CalendarDays className="h-3.5 w-3.5 text-indigo-600" />
            {primary.label}
          </span>
          {focus && (
            <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', meta?.cls)}>
              {formatCountdown(todayIso, focus.planned_start_date, focus.planned_end_date)}
            </span>
          )}
        </div>
        {focus && (
          <p className="text-[11px] font-semibold text-slate-800 leading-snug">
            {focus.title}{' '}
            <span className="font-mono text-[10px] text-slate-500">({focus.planned_start_date})</span>
          </p>
        )}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="text-[10px] text-slate-500">
            Day {primary.metrics.elapsedInstructionalDays}/{primary.metrics.plannedInstructionalDays}
            {hol ? ` · ${hol.event_type === 'HOLIDAY' ? 'Holiday' : 'Work Sat'}: ${hol.planned_start_date}` : ''}
          </span>
          {cta && onNavigateAction && (
            <button
              type="button"
              onClick={() => onNavigateAction(cta.action)}
              className="rounded-md bg-indigo-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-indigo-700 shrink-0"
            >
              {cta.label} →
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'rounded-xl border px-4 py-3 text-xs space-y-2.5 shadow-xs',
        isActiveNow
          ? 'border-indigo-300 bg-gradient-to-r from-indigo-50 via-white to-amber-50/40'
          : 'border-slate-200 bg-white'
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-950 text-white px-2.5 py-0.5 text-[10px] font-bold">
            <Clock className="h-3 w-3 text-amber-300" />
            {primary.label} · AY {ay} ({effectiveTerm.replace('_', ' ')})
          </span>
          {focus && (
            <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', meta?.cls)}>
              {isActiveNow ? `NOW OPEN · ${meta?.label}` : meta?.label}
            </span>
          )}
          {focus && (
            <span className="font-bold text-slate-900 truncate">
              {focus.title}{' '}
              <span className="font-mono font-normal text-slate-500">
                ({focus.planned_start_date}
                {focus.planned_end_date !== focus.planned_start_date ? ` → ${focus.planned_end_date}` : ''})
              </span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {focus && (
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 text-indigo-900 px-2.5 py-0.5 text-[11px] font-extrabold">
              <Sparkles className="h-3 w-3 text-indigo-600" />
              {formatCountdown(todayIso, focus.planned_start_date, focus.planned_end_date)}
            </span>
          )}
          {cta && onNavigateAction && (
            <button
              type="button"
              onClick={() => onNavigateAction(cta.action)}
              className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700"
            >
              {cta.label} <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[11px] text-slate-600">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            Instructional Days:{' '}
            <strong>
              {primary.metrics.elapsedInstructionalDays}/{primary.metrics.plannedInstructionalDays}
            </strong>
          </span>
          {cohortSummaries.slice(1).map((extra) => {
            const ef = extra.metrics.activeMilestone ?? extra.metrics.nextMilestone
            return (
              <span key={extra.scope} className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                <strong>{extra.label}:</strong>{' '}
                {ef
                  ? `${EVENT_TYPE_META[ef.event_type].label} (${formatCountdown(todayIso, ef.planned_start_date, ef.planned_end_date)})`
                  : 'All Done'}
              </span>
            )
          })}
        </div>
        {hol && (
          <span className="text-[11px] text-slate-500">
            {hol.event_type === 'HOLIDAY' ? 'Upcoming Holiday' : 'Working Saturday'}:{' '}
            <strong className="text-slate-700">{hol.title}</strong> ({hol.planned_start_date})
          </span>
        )}
      </div>
    </div>
  )
}
