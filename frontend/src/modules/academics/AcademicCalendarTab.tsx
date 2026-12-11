import { getDefaultAcademicYear } from '@/utils/academicYear'
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  Clock,
  Pencil,
  Plus,
  Printer,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { cn } from '@/utils/cn'
import {
  buildTenantCohortTracks,
  CALENDAR_TEMPLATES,
  CALENDAR_TERM_GROUPS,
  computeInstructionalCalendarMetrics,
  defaultTemplateForTerm,
  EVENT_TYPE_META,
  filterEventsForCohort,
  formatCohortLabel,
  previewWeek1Anchor,
  summarizeStaggeredTracks,
  type AcademicCalendarEventRow,
  type CalendarCohortScope,
  type CalendarEventType,
  type CalendarTemplateCode,
  type CalendarTermCode,
  type TenantProgramMeta,
} from './calendarHelpers'
import { printAcademicCalendarPdf } from './obeCalendarPrint'

interface Props {
  institutionId: string
  institutionName: string
  canManage: boolean
}

export function AcademicCalendarTab({ institutionId, institutionName, canManage }: Props) {
  const queryClient = useQueryClient()
  const { activeAcademicYear, activeTerm } = useAppStore()
  const [academicYear, setAcademicYear] = useState(activeAcademicYear || getDefaultAcademicYear())
  const [term, setTerm] = useState<CalendarTermCode>((activeTerm as CalendarTermCode) || 'ODD')
  const [cohort, setCohort] = useState<CalendarCohortScope>('')
  const [templateCode, setTemplateCode] = useState<CalendarTemplateCode>('SEMESTER_16W')
  const [seedStartDate, setSeedStartDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [showAddForm, setShowAddForm] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [evType, setEvType] = useState<CalendarEventType>('HOLIDAY')
  const [evTitle, setEvTitle] = useState('')
  const [evStart, setEvStart] = useState(() => new Date().toISOString().slice(0, 10))
  const [evEnd, setEvEnd] = useState(() => new Date().toISOString().slice(0, 10))
  const [evRemarks, setEvRemarks] = useState('')

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editStart, setEditStart] = useState('')
  const [editEnd, setEditEnd] = useState('')
  const [editRemarks, setEditRemarks] = useState('')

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
        .order('program_level', { ascending: true })
        .order('code', { ascending: true })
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

  const { data: allTermEvents = [], isLoading } = useQuery<AcademicCalendarEventRow[]>({
    queryKey: ['academic_calendar_events', institutionId, academicYear, term],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('academic_calendar_events')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('academic_year', academicYear)
        .eq('term', term)
        .order('planned_start_date', { ascending: true })
        .order('created_at', { ascending: true })
      if (error) throw error
      return (data ?? []) as AcademicCalendarEventRow[]
    },
  })

  const tenantTracks = useMemo(
    () => buildTenantCohortTracks(tenantPrograms, allTermEvents, term),
    [tenantPrograms, allTermEvents, term]
  )

  const activeCohort: CalendarCohortScope = cohort || tenantTracks[0]?.id || 'UG_FIRST_YEAR'

  useEffect(() => {
    setTemplateCode(defaultTemplateForTerm(term, tenantPrograms))
  }, [term, tenantPrograms])

  useEffect(() => {
    if (!cohort && tenantTracks.length > 0) {
      setCohort(tenantTracks[0].id)
    }
  }, [cohort, tenantTracks])

  const todayIso = new Date().toISOString().slice(0, 10)
  const seedAnchor = useMemo(() => previewWeek1Anchor(seedStartDate), [seedStartDate])
  const trackSummaries = useMemo(
    () => summarizeStaggeredTracks(allTermEvents, todayIso, tenantTracks, term),
    [allTermEvents, todayIso, tenantTracks, term]
  )
  const events = useMemo(
    () => filterEventsForCohort(allTermEvents, activeCohort),
    [allTermEvents, activeCohort]
  )
  const directTrackMilestonesCount = useMemo(
    () =>
      allTermEvents.filter(
        (e) =>
          e.status !== 'CANCELLED' &&
          e.cohort_scope === activeCohort &&
          e.event_type !== 'HOLIDAY' &&
          e.event_type !== 'WORKING_SATURDAY'
      ).length,
    [allTermEvents, activeCohort]
  )
  const metrics = useMemo(() => computeInstructionalCalendarMetrics(events, todayIso), [events, todayIso])
  const commonHolidaysCount = useMemo(
    () =>
      allTermEvents.filter(
        (e) =>
          e.status !== 'CANCELLED' &&
          e.cohort_scope === 'ALL' &&
          (e.event_type === 'HOLIDAY' || e.event_type === 'WORKING_SATURDAY')
      ).length,
    [allTermEvents]
  )
  const activeCohortLabel = formatCohortLabel(activeCohort, term, true)

  const invalidateCal = () => {
    queryClient.invalidateQueries({ queryKey: ['academic_calendar_events', institutionId] })
    queryClient.invalidateQueries({ queryKey: ['academic_calendar_banner', institutionId] })
  }

  const seedMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('seed_default_academic_calendar_atomic', {
        p_institution_id: institutionId,
        p_academic_year: academicYear,
        p_term: term,
        p_cohort_scope: activeCohort,
        p_commencement_date: seedStartDate,
        p_template_code: templateCode,
      })
      if (error) throw error
      return data as { created_count: number; week1_monday?: string; actual_start?: string }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(
        `Generated ${res.created_count} weekday-aligned milestones (${templateCode.replace(/_/g, ' ')}) for ${activeCohortLabel} — classes start ${res.actual_start ?? seedStartDate}; weekly windows anchored to Mon ${res.week1_monday ?? seedAnchor.week1MondayIso}.`
      )
      invalidateCal()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to generate calendar'),
  })

  const addEventMutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('academic_calendar_events').insert({
        institution_id: institutionId,
        academic_year: academicYear,
        term,
        cohort_scope: evType === 'HOLIDAY' || evType === 'WORKING_SATURDAY' ? 'ALL' : activeCohort,
        event_type: evType,
        title: evTitle.trim(),
        planned_start_date: evStart,
        planned_end_date: evEnd >= evStart ? evEnd : evStart,
        status: 'PLANNED',
        remarks: evRemarks.trim() || null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice(
        evType === 'HOLIDAY' || evType === 'WORKING_SATURDAY'
          ? 'Saved institution-wide Holiday / Working Saturday (auto-applied to every program & year track).'
          : `Added milestone to ${activeCohortLabel}.`
      )
      setEvTitle('')
      setEvRemarks('')
      setShowAddForm(false)
      invalidateCal()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to add calendar event'),
  })

  const updateEventMutation = useMutation({
    mutationFn: async (id: string) => {
      const title = editTitle.trim()
      if (!title || !editStart) throw new Error('Title and start date are required.')
      const endDate = editEnd >= editStart ? editEnd : editStart
      const { error } = await supabase
        .from('academic_calendar_events')
        .update({
          title,
          planned_start_date: editStart,
          planned_end_date: endDate,
          remarks: editRemarks.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setEditingId(null)
      setNotice('Updated calendar dates & particulars — Dashboard, Faculty & Student banners synced automatically.')
      invalidateCal()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to update event'),
  })

  const markCompleteMutation = useMutation({
    mutationFn: async ({ id, complete }: { id: string; complete: boolean }) => {
      const { error } = await supabase
        .from('academic_calendar_events')
        .update({
          status: complete ? 'COMPLETED' : 'PLANNED',
          actual_completed_date: complete ? todayIso : null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: invalidateCal,
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to update status'),
  })

  const deleteEventMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('academic_calendar_events')
        .delete()
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: () => {
      if (editingId) setEditingId(null)
      invalidateCal()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to delete event'),
  })

  const beginEdit = (ev: AcademicCalendarEventRow) => {
    setEditingId(ev.id)
    setEditTitle(ev.title)
    setEditStart(ev.planned_start_date)
    setEditEnd(ev.planned_end_date)
    setEditRemarks(ev.remarks ?? '')
  }

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50/50 via-white to-slate-50 p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Staggered Cohort Schedules — AY {academicYear} ({term.replace('_', ' ')})
            </h2>
            <p className="text-[11px] text-slate-500">
              Auto-derived from this institution&apos;s active programs ({tenantPrograms.length} program
              {tenantPrograms.length === 1 ? '' : 's'} — supports 1–6 yr UG, PG, Diploma, Integrated &amp; Program
              Overrides). Common Holidays &amp; Working Saturdays ({commonHolidaysCount}) apply across all tracks.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setCohort('ALL')
              setEditingId(null)
            }}
            className={cn(
              'rounded-full px-3 py-1 font-bold border transition',
              activeCohort === 'ALL'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            )}
          >
            Common Holidays ({commonHolidaysCount})
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
          {trackSummaries.map((t) => {
            const selected = activeCohort === t.cohort
            return (
              <button
                key={t.cohort}
                type="button"
                onClick={() => {
                  setCohort(t.cohort)
                  setEditingId(null)
                }}
                className={cn(
                  'text-left rounded-lg border p-2.5 transition space-y-1',
                  selected
                    ? 'border-indigo-600 bg-indigo-50 ring-1 ring-indigo-300'
                    : t.configured
                      ? 'border-emerald-200 bg-white hover:border-indigo-300'
                      : 'border-dashed border-slate-300 bg-white/70 hover:border-indigo-300'
                )}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-bold text-slate-900 truncate">{t.shortLabel}</span>
                  <span
                    className={cn(
                      'h-2 w-2 rounded-full shrink-0',
                      t.configured ? 'bg-emerald-500' : 'bg-slate-300'
                    )}
                  />
                </div>
                {t.configured ? (
                  <>
                    <p className="font-mono text-[10px] text-indigo-800">
                      {t.termStart ?? '—'} → {t.lastWorkingDay ?? '—'}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {t.plannedWorkingDays}d · {t.adherencePct}% on-time
                    </p>
                  </>
                ) : (
                  <p className="text-[10px] text-slate-400">Not scheduled yet — click to set</p>
                )}
              </button>
            )
          })}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-end justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-end gap-2.5">
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Academic Year</label>
            <input
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              className="w-28 rounded-md border border-slate-300 px-2.5 py-1.5 font-semibold"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Term / Period Format</label>
            <select
              value={term}
              onChange={(e) => setTerm(e.target.value as CalendarTermCode)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
            >
              {CALENDAR_TERM_GROUPS.map((g) => (
                <optgroup key={g.groupLabel} label={g.groupLabel}>
                  {g.options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Active Cohort / Program Track</label>
            <select
              value={activeCohort}
              onChange={(e) => {
                setCohort(e.target.value as CalendarCohortScope)
                setEditingId(null)
              }}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-medium max-w-[300px]"
            >
              <optgroup label="Institution Year Tracks">
                {tenantTracks.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
                <option value="ALL">All Cohorts (Common Holidays &amp; Working Saturdays)</option>
              </optgroup>
              {tenantPrograms.length > 0 && (
                <optgroup label="Program-Specific Schedule Override">
                  {tenantPrograms.map((p) => {
                    const scopeKey = `PROG:${p.code.toUpperCase().replace(/[^A-Z0-9_-]/g, '')}`
                    return (
                      <option key={p.id} value={scopeKey}>
                        Override: {p.code} — {p.name} ({p.duration_years} Yr)
                      </option>
                    )
                  })}
                </optgroup>
              )}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              printAcademicCalendarPdf({
                institutionId,
                institutionName,
                academicYear,
                term,
                cohort: activeCohortLabel,
                plannedWorkingDays: metrics.plannedInstructionalDays,
                adherencePct: metrics.adherencePct,
                events,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" /> Print {activeCohortLabel} PDF
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" /> Add Milestone / Holiday
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <p className="text-slate-500">Planned Working Days</p>
          <p className="text-xl font-bold text-slate-900 mt-0.5">{metrics.plannedInstructionalDays}</p>
          <p className="text-[10px] text-slate-500">
            {metrics.holidaysCount} holidays · {metrics.workingSaturdaysCount} working Sat
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <p className="text-slate-500">Instructional Progress</p>
          <p className="text-xl font-bold text-indigo-700 mt-0.5">
            {metrics.plannedInstructionalDays > 0
              ? `${Math.round((metrics.elapsedInstructionalDays / metrics.plannedInstructionalDays) * 100)}%`
              : '—'}
          </p>
          <p className="text-[10px] text-slate-500">
            {metrics.elapsedInstructionalDays} / {metrics.plannedInstructionalDays} days elapsed
          </p>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3">
          <p className="text-emerald-800">Calendar Adherence</p>
          <p className="text-xl font-bold text-emerald-900 mt-0.5">{metrics.adherencePct}%</p>
          <p className="text-[10px] text-emerald-700">
            {metrics.milestonesCompleted}/{metrics.milestonesTotal} milestones signed off
          </p>
        </div>
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 col-span-2">
          <p className="text-indigo-800 flex items-center gap-1 font-semibold">
            <Clock className="h-3.5 w-3.5" /> Active / Next Milestone ({activeCohortLabel})
          </p>
          {metrics.activeMilestone || metrics.nextMilestone ? (
            <>
              <p className="text-sm font-bold text-indigo-950 mt-0.5 truncate">
                {(metrics.activeMilestone ?? metrics.nextMilestone)!.title}
              </p>
              <p className="text-[11px] text-indigo-700 font-mono">
                {(metrics.activeMilestone ?? metrics.nextMilestone)!.planned_start_date}
                {(metrics.activeMilestone ?? metrics.nextMilestone)!.planned_end_date !==
                (metrics.activeMilestone ?? metrics.nextMilestone)!.planned_start_date
                  ? ` → ${(metrics.activeMilestone ?? metrics.nextMilestone)!.planned_end_date}`
                  : ''}
              </p>
            </>
          ) : (
            <p className="text-xs text-slate-500 mt-1">
              No milestones scheduled for {activeCohortLabel} yet — pick its start date &amp; template below.
            </p>
          )}
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> {notice}
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" /> {errorMsg}
        </div>
      )}

      {canManage && activeCohort !== 'ALL' && directTrackMilestonesCount === 0 && !isLoading && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 max-w-2xl">
              <p className="font-bold text-indigo-950 flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-indigo-600" />
                Auto-Generate Schedule for {activeCohortLabel}
              </p>
              <p className="text-[11px] text-indigo-800">
                Choose the calendar structure (16-Wk Autonomous, 15-Wk Degree, 12-Wk Trimester, or 34-Wk Annual) and
                Commencement Date. All weekly exam/review windows snap cleanly to Mon–Sat (never Sunday) and can be
                edited inline afterward.
              </p>
              <p className="text-[10px] font-mono text-indigo-700">
                {seedAnchor.wasSundayShifted
                  ? `Sunday shifted to Monday ${seedAnchor.actualStartIso} (Week-1 anchor).`
                  : seedAnchor.isMidWeek
                    ? `Classes start ${seedAnchor.dayName} ${seedAnchor.actualStartIso} · Weekly milestones anchor to Mon ${seedAnchor.week1MondayIso}.`
                    : `Week-1 Monday anchor: ${seedAnchor.week1MondayIso}.`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={templateCode}
                onChange={(e) => setTemplateCode(e.target.value as CalendarTemplateCode)}
                className="rounded-md border border-indigo-300 bg-white px-2.5 py-1.5 font-semibold text-indigo-950"
              >
                {CALENDAR_TEMPLATES.map((tpl) => (
                  <option key={tpl.code} value={tpl.code}>
                    {tpl.label}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={seedStartDate}
                onChange={(e) => setSeedStartDate(e.target.value)}
                className="rounded-md border border-indigo-300 bg-white px-2.5 py-1.5 font-mono"
              />
              <button
                type="button"
                disabled={seedMutation.isPending}
                onClick={() => seedMutation.mutate()}
                className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <CalendarIcon className="h-3.5 w-3.5" />
                {seedMutation.isPending ? 'Generating...' : `Generate ${activeCohortLabel}`}
              </button>
            </div>
          </div>
          <p className="text-[10px] text-indigo-700/90 border-t border-indigo-200/70 pt-2">
            <strong>Template Blueprint:</strong>{' '}
            {CALENDAR_TEMPLATES.find((t) => t.code === templateCode)?.hint}
          </p>
        </div>
      )}

      {showAddForm && canManage && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (evTitle.trim()) addEventMutation.mutate()
          }}
          className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3"
        >
          <p className="font-bold text-indigo-950">
            Add Calendar Milestone ({activeCohortLabel}) or Common Holiday / Working Saturday
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Event Type</label>
              <select
                value={evType}
                onChange={(e) => setEvType(e.target.value as CalendarEventType)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              >
                {Object.entries(EVENT_TYPE_META).map(([k, meta]) => (
                  <option key={k} value={k}>
                    {meta.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Title *</label>
              <input
                required
                value={evTitle}
                onChange={(e) => setEvTitle(e.target.value)}
                placeholder="e.g. Karnataka Rajyotsava / Mid-Term Exam Window"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Start Date *</label>
              <input
                required
                type="date"
                value={evStart}
                onChange={(e) => {
                  setEvStart(e.target.value)
                  if (evEnd < e.target.value) setEvEnd(e.target.value)
                }}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">End Date *</label>
              <input
                required
                type="date"
                value={evEnd}
                onChange={(e) => setEvEnd(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <input
              value={evRemarks}
              onChange={(e) => setEvRemarks(e.target.value)}
              placeholder="Optional circular note or operational rule..."
              className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1.5"
            />
            <button
              type="submit"
              disabled={addEventMutation.isPending}
              className="rounded-md bg-indigo-600 px-4 py-1.5 font-bold text-white hover:bg-indigo-700"
            >
              Save Event
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2.5">Type &amp; Scope</th>
                <th className="px-4 py-2.5">Milestone / Event</th>
                <th className="px-4 py-2.5">Planned Window</th>
                <th className="px-4 py-2.5">Actual Completed</th>
                <th className="px-4 py-2.5">Status</th>
                {canManage && <th className="px-4 py-2.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Loading academic calendar...
                  </td>
                </tr>
              ) : events.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No events scheduled for AY {academicYear} ({term.replace('_', ' ')}) · {activeCohortLabel}.
                  </td>
                </tr>
              ) : (
                events.map((ev) => {
                  const meta = EVENT_TYPE_META[ev.event_type] ?? EVENT_TYPE_META.OTHER
                  const isDone = ev.status === 'COMPLETED'
                  const isOverdue = !isDone && ev.event_type !== 'HOLIDAY' && ev.planned_end_date < todayIso
                  const isEditing = editingId === ev.id
                  return (
                    <tr
                      key={ev.id}
                      className={cn(
                        'hover:bg-slate-50',
                        isEditing && 'bg-indigo-50/40',
                        !isEditing && isOverdue && 'bg-rose-50/30'
                      )}
                    >
                      <td className="px-4 py-2.5 whitespace-nowrap align-top">
                        <span className={cn('inline-block rounded-full px-2 py-0.5 text-[10px] font-bold', meta.cls)}>
                          {meta.label}
                        </span>
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          {formatCohortLabel(ev.cohort_scope, term, true)}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 align-top">
                        {isEditing ? (
                          <div className="space-y-1.5 min-w-[220px]">
                            <input
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                              className="w-full rounded border border-indigo-300 bg-white px-2 py-1 font-semibold text-slate-900"
                            />
                            <input
                              value={editRemarks}
                              onChange={(e) => setEditRemarks(e.target.value)}
                              placeholder="Optional note..."
                              className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-600"
                            />
                          </div>
                        ) : (
                          <>
                            <p className="font-semibold text-slate-900">{ev.title}</p>
                            {ev.remarks && <p className="text-[11px] text-slate-500">{ev.remarks}</p>}
                          </>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap align-top">
                        {isEditing ? (
                          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-1">
                            <input
                              type="date"
                              value={editStart}
                              onChange={(e) => {
                                setEditStart(e.target.value)
                                if (editEnd < e.target.value) setEditEnd(e.target.value)
                              }}
                              className="rounded border border-indigo-300 bg-white px-1.5 py-1 text-[11px]"
                            />
                            <span className="text-slate-400">→</span>
                            <input
                              type="date"
                              value={editEnd}
                              onChange={(e) => setEditEnd(e.target.value)}
                              className="rounded border border-indigo-300 bg-white px-1.5 py-1 text-[11px]"
                            />
                          </div>
                        ) : (
                          <>
                            {ev.planned_start_date}
                            {ev.planned_end_date !== ev.planned_start_date ? ` → ${ev.planned_end_date}` : ''}
                          </>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600 align-top">
                        {ev.actual_completed_date ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 align-top">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-bold',
                            isDone
                              ? 'bg-emerald-100 text-emerald-800'
                              : isOverdue
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-slate-100 text-slate-700'
                          )}
                        >
                          {isDone ? 'COMPLETED' : isOverdue ? 'OVERDUE' : ev.status}
                        </span>
                      </td>
                      {canManage && (
                        <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap align-top">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                disabled={updateEventMutation.isPending}
                                onClick={() => updateEventMutation.mutate(ev.id)}
                                className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-700"
                              >
                                <Check className="h-3.5 w-3.5" /> Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                <X className="h-3.5 w-3.5" /> Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                title="Edit dates or title"
                                onClick={() => beginEdit(ev)}
                                className="p-1 rounded border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 inline-flex align-middle"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              {ev.event_type !== 'HOLIDAY' && ev.event_type !== 'WORKING_SATURDAY' && (
                                <button
                                  type="button"
                                  onClick={() => markCompleteMutation.mutate({ id: ev.id, complete: !isDone })}
                                  className={cn(
                                    'rounded px-2 py-1 text-[11px] font-semibold border',
                                    isDone
                                      ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                                      : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                  )}
                                >
                                  {isDone ? 'Reopen' : 'Mark Done'}
                                </button>
                              )}
                              <button
                                type="button"
                                title="Delete event"
                                onClick={() => deleteEventMutation.mutate(ev.id)}
                                className="p-1 rounded border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 inline-flex align-middle"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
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
    </div>
  )
}
