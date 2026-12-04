import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, AlertTriangle, RefreshCw, Rocket } from 'lucide-react'
import { supabase } from '@/services/supabase'
import { cn } from '@/utils/cn'

interface Day1ReadinessSnapshot {
  programs_count: number
  courses_count: number
  active_staff_count: number
  students_total: number
  students_active: number
  students_detained: number
  students_graduated: number
  students_lateral: number
  students_with_photos: number
  archived_cycles_count: number
  historical_course_results: number
  students_with_backlogs: number
  faculty_allocations_count: number
  current_course_regs_count: number
  exam_rooms_count: number
  payee_bank_count: number
  fee_cards_count: number
}

interface Props {
  institutionId: string
}

export function Day1ReadinessPanel({ institutionId }: Props) {
  const { data, isLoading, refetch, isFetching } = useQuery<Day1ReadinessSnapshot>({
    queryKey: ['day1_readiness_snapshot', institutionId],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data: res, error } = await supabase.rpc('get_day1_readiness_snapshot', {
        p_institution_id: institutionId,
      })
      if (error) throw error
      return res as Day1ReadinessSnapshot
    },
  })

  if (isLoading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-500">
        Checking Day-1 institution readiness...
      </div>
    )
  }

  if (!data) return null

  const checks = [
    {
      label: 'Academic Masters',
      ok: data.programs_count > 0 && data.courses_count > 0 && data.active_staff_count > 0,
      metric: `${data.programs_count} Programs · ${data.courses_count} Courses · ${data.active_staff_count} Staff`,
      hint: 'Phase A base directories',
    },
    {
      label: 'Full Student Lifecycle',
      ok: data.students_total > 0,
      metric: `${data.students_active} Active · ${data.students_detained} Detained · ${data.students_graduated} Graduated`,
      hint: `${data.students_lateral} Lateral · ${data.students_with_photos}/${data.students_total} photos`,
    },
    {
      label: 'Historical Cycles & Backlogs',
      ok: data.historical_course_results > 0,
      metric: `${data.archived_cycles_count} Past Cycles · ${data.historical_course_results.toLocaleString('en-IN')} Marks`,
      hint: `${data.students_with_backlogs} student(s) with open backlogs ready for Arrear/ODE`,
    },
    {
      label: 'Current Term Classes',
      ok: data.faculty_allocations_count > 0,
      metric: `${data.faculty_allocations_count} Faculty Allocations · ${data.current_course_regs_count} Course Regs`,
      hint: 'Powers Faculty Portal attendance & CIE on Day 1',
    },
    {
      label: 'Exam Rooms & Payouts',
      ok: data.exam_rooms_count > 0,
      metric: `${data.exam_rooms_count} Exam Rooms · ${data.payee_bank_count} Bank Payees · ${data.fee_cards_count} Fee Cards`,
      hint: 'Powers Seating, Remuneration NEFT & Annual Dues',
    },
  ]

  const readyCount = checks.filter((c) => c.ok).length

  return (
    <div className="rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50/60 via-white to-emerald-50/40 p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Rocket className="h-4 w-4 text-indigo-600" />
            Day-1 Go-Live Readiness Scorecard ({readyCount}/{checks.length} Ready)
          </h2>
          <p className="text-[11px] text-slate-500">
            Verifies that senior, detained, backlog, and graduated students, faculty classes, and exam logistics are
            connected before test-running the college.
          </p>
        </div>
        <button
          type="button"
          onClick={() => refetch()}
          disabled={isFetching}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')} /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
        {checks.map((c) => (
          <div
            key={c.label}
            className={cn(
              'rounded-lg border p-3 bg-white space-y-1',
              c.ok ? 'border-emerald-200' : 'border-amber-200 bg-amber-50/30'
            )}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="font-bold text-slate-800">{c.label}</span>
              {c.ok ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
              )}
            </div>
            <p className="font-semibold text-slate-900 leading-snug">{c.metric}</p>
            <p className="text-[10px] text-slate-500 leading-snug">{c.hint}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
