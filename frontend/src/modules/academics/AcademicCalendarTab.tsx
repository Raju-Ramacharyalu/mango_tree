import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  Plus,
  Printer,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { cn } from '@/utils/cn'
import {
  COHORT_OPTIONS,
  computeInstructionalCalendarMetrics,
  EVENT_TYPE_META,
  type AcademicCalendarEventRow,
  type CalendarCohortScope,
  type CalendarEventType,
} from './calendarHelpers'
import { printAcademicCalendarPdf } from './obeCalendarPrint'

interface Props {
  institutionId: string
  institutionName: string
  canManage: boolean
}

export function AcademicCalendarTab({ institutionId, institutionName, canManage }: Props) {
  const queryClient = useQueryClient()
  const { activeAcademicYear } = useAppStore()
  const [academicYear, setAcademicYear] = useState(activeAcademicYear || '2026-27')
  const [term, setTerm] = useState<'ODD' | 'EVEN' | 'SUMMER'>('ODD')
  const [cohort, setCohort] = useState<CalendarCohortScope>('UG_HIGHER_SEM')
  const [seedStartDate, setSeedStartDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [showAddForm, setShowAddForm] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [evType, setEvType] = useState<CalendarEventType>('HOLIDAY')
  const [evTitle, setEvTitle] = useState('')
  const [evStart, setEvStart] = useState(() => new Date().toISOString().slice(0, 10))
  const [evEnd, setEvEnd] = useState(() => new Date().toISOString().slice(0, 10))
  const [evRemarks, setEvRemarks] = useState('')

  const { data: events = [], isLoading } = useQuery<AcademicCalendarEventRow[]>({
    queryKey: ['academic_calendar_events', institutionId, academicYear, term, cohort],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('academic_calendar_events')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('academic_year', academicYear)
        .eq('term', term)
        .in('cohort_scope', cohort === 'ALL' ? ['ALL'] : ['ALL', cohort])
        .order('planned_start_date', { ascending: true })
        .order('created_at', { ascending: true })
      if (error) throw error
      return (data ?? []) as AcademicCalendarEventRow[]
    },
  })

  const todayIso = new Date().toISOString().slice(0, 10)
  const metrics = useMemo(() => computeInstructionalCalendarMetrics(events, todayIso), [events, todayIso])

  const seedMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('seed_default_academic_calendar_atomic', {
        p_institution_id: institutionId,
        p_academic_year: academicYear,
        p_term: term,
        p_cohort_scope: cohort,
        p_commencement_date: seedStartDate,
      })
      if (error) throw error
      return data as { created_count: number }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Generated ${res.created_count} standard 16-week semester milestones (IA-1/2, Week 6 Pulse, Remedial Window, LWD, SEE & Result Target).`)
      queryClient.invalidateQueries({ queryKey: ['academic_calendar_events', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to generate calendar'),
  })

  const addEventMutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('academic_calendar_events').insert({
        institution_id: institutionId,
        academic_year: academicYear,
        term,
        cohort_scope: evType === 'HOLIDAY' || evType === 'WORKING_SATURDAY' ? 'ALL' : cohort,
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
      setNotice('Added calendar milestone / holiday.')
      setEvTitle('')
      setEvRemarks('')
      setShowAddForm(false)
      queryClient.invalidateQueries({ queryKey: ['academic_calendar_events', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to add calendar event'),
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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['academic_calendar_events', institutionId] })
    },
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
      queryClient.invalidateQueries({ queryKey: ['academic_calendar_events', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to delete event'),
  })

  return (
    <div className="space-y-4 text-xs">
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
            <label className="block font-semibold text-slate-600 mb-1">Term</label>
            <select
              value={term}
              onChange={(e) => setTerm(e.target.value as 'ODD' | 'EVEN' | 'SUMMER')}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
            >
              <option value="ODD">ODD</option>
              <option value="EVEN">EVEN</option>
              <option value="SUMMER">SUMMER</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Cohort Schedule</label>
            <select
              value={cohort}
              onChange={(e) => setCohort(e.target.value as CalendarCohortScope)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-medium"
            >
              {COHORT_OPTIONS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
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
                cohort,
                plannedWorkingDays: metrics.plannedInstructionalDays,
                adherencePct: metrics.adherencePct,
                events,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" /> Print Calendar PDF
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
            <Clock className="h-3.5 w-3.5" /> Next Scheduled Milestone
          </p>
          {metrics.nextMilestone ? (
            <>
              <p className="text-sm font-bold text-indigo-950 mt-0.5 truncate">{metrics.nextMilestone.title}</p>
              <p className="text-[11px] text-indigo-700 font-mono">
                {metrics.nextMilestone.planned_start_date}
                {metrics.nextMilestone.planned_end_date !== metrics.nextMilestone.planned_start_date
                  ? ` → ${metrics.nextMilestone.planned_end_date}`
                  : ''}
              </p>
            </>
          ) : (
            <p className="text-xs text-slate-500 mt-1">No upcoming milestone yet — generate a 16-week calendar below.</p>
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

      {canManage && events.length === 0 && !isLoading && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-bold text-indigo-950 flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-indigo-600" />
              Auto-Generate Standard 16-Week VTU / BU Academic Calendar
            </p>
            <p className="text-[11px] text-indigo-800 mt-0.5">
              Pick the Term Commencement Monday and Mango Tree will populate IA-1, Week 6 Alignment Pulse, Remedial
              Window, IA-2, Practical Exams, Last Working Day, SEE, and Result Publish Target automatically.
            </p>
          </div>
          <div className="flex items-center gap-2">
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
              {seedMutation.isPending ? 'Generating...' : 'Generate 16-Week Calendar'}
            </button>
          </div>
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
          <p className="font-bold text-indigo-950">Add Calendar Milestone, Holiday, or Working Saturday</p>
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
                placeholder="e.g. Karnataka Rajyotsava / IA-1 Test Window"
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
                <th className="px-4 py-2.5">Type &amp; Cohort</th>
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
                    No events scheduled for AY {academicYear} ({term}) · {cohort}.
                  </td>
                </tr>
              ) : (
                events.map((ev) => {
                  const meta = EVENT_TYPE_META[ev.event_type] ?? EVENT_TYPE_META.OTHER
                  const isDone = ev.status === 'COMPLETED'
                  const isOverdue = !isDone && ev.event_type !== 'HOLIDAY' && ev.planned_end_date < todayIso
                  return (
                    <tr key={ev.id} className={cn('hover:bg-slate-50', isOverdue && 'bg-rose-50/30')}>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span className={cn('inline-block rounded-full px-2 py-0.5 text-[10px] font-bold', meta.cls)}>
                          {meta.label}
                        </span>
                        <p className="text-[10px] text-slate-400 mt-0.5">{ev.cohort_scope.replace(/_/g, ' ')}</p>
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-slate-900">{ev.title}</p>
                        {ev.remarks && <p className="text-[11px] text-slate-500">{ev.remarks}</p>}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                        {ev.planned_start_date}
                        {ev.planned_end_date !== ev.planned_start_date ? ` → ${ev.planned_end_date}` : ''}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">
                        {ev.actual_completed_date ?? '—'}
                      </td>
                      <td className="px-4 py-2.5">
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
                        <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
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
                            onClick={() => deleteEventMutation.mutate(ev.id)}
                            className="p-1 rounded border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 inline-flex align-middle"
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
    </div>
  )
}
