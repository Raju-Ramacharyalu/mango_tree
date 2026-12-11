import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowRightLeft, CheckCircle2, ShieldAlert, TrendingUp } from 'lucide-react'
import { supabase } from '@/services/supabase'
import { cn } from '@/utils/cn'
import {
  BOS_RULE_TYPE_META,
  evaluateVtuVerticalRisk,
  type StudentEquivalenceRow,
} from '@/modules/academics/bosEquivalenceHelpers'

interface StudentProgressionResponse {
  student_id: string
  usn: string
  enrollment_status: string
  student_category: string
  current_sem: number
  original_scheme_batch: number | null
  active_scheme_batch: number | null
  prior_scheme_credits_earned: number
  autonomous_credits_earned: number
  total_credits_earned: number
  active_backlog_count: number
  active_failed_credits: number
  year1_pending_backlogs: number
  max_failed_credits_cap: number
  equivalences: StudentEquivalenceRow[]
}

interface Props {
  institutionId: string
  studentId: string
  compact?: boolean
}

export function StudentProgressionCard({ institutionId, studentId, compact = false }: Props) {
  const { data, isLoading } = useQuery<StudentProgressionResponse | null>({
    queryKey: ['student_progression_and_equivalences', institutionId, studentId],
    enabled: Boolean(institutionId && studentId),
    staleTime: 60_000,
    queryFn: async () => {
      const { data: res, error } = await supabase.rpc('get_student_progression_and_equivalences', {
        p_institution_id: institutionId,
        p_student_id: studentId,
      })
      if (error) return null
      return (res as StudentProgressionResponse) ?? null
    },
  })

  if (isLoading || !data) return null

  const risk = evaluateVtuVerticalRisk({
    enrollmentStatus: data.enrollment_status,
    currentSem: data.current_sem,
    studentCategory: data.student_category,
    failedCredits: data.active_failed_credits,
    maxFailedCredits: data.max_failed_credits_cap,
    year1PendingBacklogs: data.year1_pending_backlogs,
  })

  const hasSchemeMigration =
    (data.original_scheme_batch != null &&
      data.active_scheme_batch != null &&
      data.original_scheme_batch !== data.active_scheme_batch) ||
    (data.equivalences?.length ?? 0) > 0

  const barPct = Math.min(100, Math.round((data.active_failed_credits / Math.max(1, risk.maxCredits)) * 100))

  const toneCls =
    risk.level === 'DETAINED' || risk.level === 'CRITICAL'
      ? 'border-red-300 bg-red-50/70 text-red-950'
      : risk.level === 'CAUTION'
        ? 'border-amber-300 bg-amber-50/70 text-amber-950'
        : 'border-emerald-200 bg-white text-slate-900'

  return (
    <div className={cn('rounded-2xl border p-3.5 space-y-2.5 text-xs shadow-xs', toneCls)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-extrabold">
          {risk.level === 'SAFE' ? (
            <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
          ) : risk.level === 'CAUTION' ? (
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
          ) : (
            <ShieldAlert className="h-3.5 w-3.5 text-red-600" />
          )}
          Vertical Progression &amp; Credit Standing
        </span>
        <span className="font-mono text-[11px] font-bold">
          Earned: {data.total_credits_earned} Cr · Backlogs: {data.active_failed_credits}/{risk.maxCredits} Cr
        </span>
      </div>

      <div className="space-y-1">
        <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
          <div
            className={cn(
              'h-full rounded-full transition-all',
              risk.level === 'SAFE'
                ? 'bg-emerald-500'
                : risk.level === 'CAUTION'
                  ? 'bg-amber-500'
                  : 'bg-red-600'
            )}
            style={{ width: `${barPct}%` }}
          />
        </div>
        <p className="text-[11px] font-medium opacity-90">{risk.headline}</p>
      </div>

      {hasSchemeMigration && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/80 p-2.5 space-y-1.5 text-indigo-950">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="inline-flex items-center gap-1 font-extrabold text-[11px]">
              <ArrowRightLeft className="h-3.5 w-3.5 text-indigo-600" />
              BOS Scheme Transition Plan
              {data.original_scheme_batch && data.active_scheme_batch
                ? ` (${data.original_scheme_batch} → ${data.active_scheme_batch})`
                : ''}
            </span>
            {data.prior_scheme_credits_earned > 0 && (
              <span className="rounded-full bg-white border border-indigo-200 px-2 py-0.5 text-[10px] font-mono font-bold">
                Prior Scheme: {data.prior_scheme_credits_earned} Cr
              </span>
            )}
          </div>

          {(data.equivalences ?? []).length > 0 && (
            <div className={cn('space-y-1', compact ? 'text-[10px]' : 'text-[11px]')}>
              {data.equivalences.map((eq) => (
                <div
                  key={eq.id}
                  className="flex flex-wrap items-center justify-between gap-1 rounded bg-white/90 border border-indigo-100 px-2 py-1"
                >
                  <div className="min-w-0">
                    <span className="font-bold text-indigo-900 mr-1.5">
                      Sem {eq.target_semester} · {BOS_RULE_TYPE_META[eq.rule_type]?.shortLabel ?? eq.rule_type}:
                    </span>
                    {eq.excluded_course_code && (
                      <span className="font-mono text-rose-700 line-through mr-1.5">{eq.excluded_course_code}</span>
                    )}
                    {eq.substitute_course_code ? (
                      <span className="font-mono font-bold text-emerald-800">
                        → {eq.substitute_course_code} ({eq.substitute_course_title})
                      </span>
                    ) : (
                      <span className="text-emerald-800 font-semibold inline-flex items-center gap-0.5">
                        <CheckCircle2 className="h-3 w-3" /> Exempted (Prior Scheme)
                      </span>
                    )}
                  </div>
                  {eq.bos_resolution_no && (
                    <span className="font-mono text-[9px] text-slate-500">Ref: {eq.bos_resolution_no}</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
