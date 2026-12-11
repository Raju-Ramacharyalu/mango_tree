import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  Calculator,
  CheckCircle2,
  IndianRupee,
  Info,
  Sparkles,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { cn } from '@/utils/cn'
import {
  CUTOFF_CATEGORY_OPTIONS,
  CUTOFF_EXAM_OPTIONS,
  evaluateRankMatches,
  MATCH_BAND_META,
  type CutoffBandRow,
  type CutoffCategoryCode,
  type CutoffExamType,
  type EstimatedBranchMatch,
  type KioskFeeStructureLite,
} from './cutoffEstimatorHelpers'
import {
  resolveInstitutionAdmissionsMasters,
  type InstitutionAdmissionsMasters,
} from './admissionsMasterHelpers'

interface EstimatorApiResponse {
  academic_year: string
  cutoffs: CutoffBandRow[]
  fee_structures: KioskFeeStructureLite[]
  admissions_masters?: Partial<InstitutionAdmissionsMasters> | null
}

interface Props {
  institutionId: string
  institutionName: string
  defaultAcademicYear: string
  onBack: () => void
  onProceedWithSelection: (payload: {
    examType: CutoffExamType
    quotaValue: string
    rank: string
    branchCode: string
    isManagementRoute: boolean
    entryLevel?: 'UG_PUC' | 'UG_DIPLOMA' | 'PG_DEGREE'
  }) => void
}

export function KioskCutoffEstimatorPanel({
  institutionId,
  institutionName,
  defaultAcademicYear,
  onBack,
  onProceedWithSelection,
}: Props) {
  const [examType, setExamType] = useState<CutoffExamType>('')
  const [categoryCode, setCategoryCode] = useState<CutoffCategoryCode>('')
  const [rankInput, setRankInput] = useState('')

  const { data, isLoading, error } = useQuery<EstimatorApiResponse>({
    queryKey: ['public_kiosk_cutoff_estimator', institutionId, defaultAcademicYear],
    enabled: Boolean(institutionId),
    staleTime: 180_000,
    queryFn: async () => {
      const { data: res, error: rpcErr } = await supabase.rpc('get_public_kiosk_cutoff_estimator', {
        p_institution_id: institutionId,
        p_academic_year: defaultAcademicYear,
      })
      if (rpcErr) throw rpcErr
      return res as EstimatorApiResponse
    },
  })

  const parsedRank = useMemo(() => {
    const clean = rankInput.replace(/[^0-9]/g, '')
    const n = parseInt(clean, 10)
    return Number.isFinite(n) && n > 0 ? n : null
  }, [rankInput])

  const masters = useMemo(
    () => resolveInstitutionAdmissionsMasters(data?.admissions_masters),
    [data?.admissions_masters]
  )

  const examOptions = useMemo(() => {
    const list = masters.entrance_exams_json.map((e) => ({
      id: e.code,
      label: e.label,
      quotaValue: e.quota_value || e.code,
      entryLevel: e.entry_level,
    }))
    for (const c of data?.cutoffs ?? []) {
      if (c.exam_type && !list.some((x) => x.id === c.exam_type)) {
        list.push({ id: c.exam_type, label: c.exam_type, quotaValue: c.exam_type, entryLevel: 'UG_PUC' })
      }
    }
    return list.length > 0
      ? list
      : CUTOFF_EXAM_OPTIONS.map((o) => ({ ...o, entryLevel: 'UG_PUC' as const }))
  }, [masters.entrance_exams_json, data?.cutoffs])

  const categoryOptions = useMemo(() => {
    const list = masters.seat_categories_json.map((c) => ({ id: c.code, label: c.label }))
    for (const c of data?.cutoffs ?? []) {
      if (c.category_code && !list.some((x) => x.id === c.category_code)) {
        list.push({ id: c.category_code, label: c.category_code })
      }
    }
    return list.length > 0 ? list : CUTOFF_CATEGORY_OPTIONS.map((c) => ({ ...c }))
  }, [masters.seat_categories_json, data?.cutoffs])

  useEffect(() => {
    if (examOptions.length > 0 && !examOptions.some((o) => o.id === examType)) {
      const withCutoffs = examOptions.find((o) => (data?.cutoffs ?? []).some((c) => c.exam_type === o.id))
      setExamType((withCutoffs ?? examOptions[0]).id)
    }
  }, [examOptions, examType, data?.cutoffs])

  useEffect(() => {
    if (categoryOptions.length > 0 && !categoryOptions.some((c) => c.id === categoryCode)) {
      setCategoryCode(categoryOptions[0].id)
    }
  }, [categoryOptions, categoryCode])

  const matches = useMemo<EstimatedBranchMatch[]>(() => {
    if (!data || !examType) return []
    return evaluateRankMatches({
      rank: parsedRank,
      examType,
      categoryCode: categoryCode || categoryOptions[0]?.id || 'ALL',
      cutoffs: data.cutoffs ?? [],
      feeStructures: data.fee_structures ?? [],
      examOptions: masters.entrance_exams_json,
      categoryOptions: masters.seat_categories_json,
    })
  }, [data, parsedRank, examType, categoryCode, categoryOptions, masters])

  const strongCount = matches.filter((m) => m.band === 'HIGH').length
  const borderlineCount = matches.filter((m) => m.band === 'BORDERLINE').length
  const examMeta = examOptions.find((e) => e.id === examType) ?? examOptions[0]

  return (
    <div className="rounded-2xl bg-white shadow-xl p-5 space-y-4 text-xs">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 text-slate-600 font-semibold hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Lanes
        </button>
        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 text-indigo-900 px-2.5 py-0.5 text-[11px] font-bold">
          <Calculator className="h-3.5 w-3.5" /> Cutoff &amp; Fee Estimator
        </span>
      </div>

      <div className="space-y-1">
        <h2 className="text-base font-extrabold text-slate-900">
          Branch Eligibility &amp; Annual Fee Estimator
        </h2>
        <p className="text-[11px] text-slate-500">
          {institutionName} · AY {data?.academic_year ?? defaultAcademicYear}. Enter your rank to preview matching
          branches and Year-1 fee estimates before getting your counseling token.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3">
        <div>
          <label className="block font-bold text-slate-700 mb-1">Entrance Exam</label>
          <select
            value={examType}
            onChange={(e) => setExamType(e.target.value as CutoffExamType)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold text-slate-900"
          >
            {examOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block font-bold text-slate-700 mb-1">Category</label>
          <select
            value={categoryCode}
            onChange={(e) => setCategoryCode(e.target.value as CutoffCategoryCode)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold text-slate-900"
          >
            {categoryOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block font-bold text-slate-700 mb-1">Your Rank (Optional)</label>
          <input
            type="text"
            inputMode="numeric"
            value={rankInput}
            onChange={(e) => setRankInput(e.target.value.replace(/[^0-9]/g, ''))}
            placeholder="e.g. 42500"
            className="w-full rounded-lg border border-indigo-300 bg-white px-2.5 py-2 font-mono font-bold text-slate-900"
          />
        </div>
      </div>

      {isLoading ? (
        <div className="py-8 text-center text-slate-500">Loading cutoff bands &amp; fee structures...</div>
      ) : error ? (
        <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-red-700">
          Unable to load cutoff data right now. Please tap Back to register directly with a counselor.
        </div>
      ) : matches.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center space-y-2">
          <Info className="h-5 w-5 text-slate-400 mx-auto" />
          <p className="font-semibold text-slate-700">
            No {examType} cutoff bands published for {institutionName} yet.
          </p>
          <p className="text-[11px] text-slate-500">
            Tap below to get a Campus Visit / Counseling token and our counselor will walk you through branch options
            and fees immediately.
          </p>
          <button
            type="button"
            onClick={onBack}
            className="mt-1 rounded-lg bg-indigo-600 px-4 py-2 font-bold text-white hover:bg-indigo-700"
          >
            Proceed to Counseling Token
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {parsedRank && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-indigo-50 border border-indigo-200 px-3 py-2 text-indigo-950">
              <span className="font-semibold flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                Rank <strong className="font-mono">{parsedRank.toLocaleString('en-IN')}</strong> ({examType} ·{' '}
                {categoryCode})
              </span>
              <span className="font-bold text-[11px]">
                {strongCount} Strong · {borderlineCount} Borderline
              </span>
            </div>
          )}

          <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-0.5">
            {matches.map((m) => {
              const bMeta = MATCH_BAND_META[m.band]
              return (
                <div
                  key={`${m.program_id}_${m.exam_type}`}
                  className={cn('rounded-xl border p-3.5 space-y-2 transition', bMeta.cardCls)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-extrabold text-slate-900 text-sm">
                        {m.program_code} — {m.program_name}
                      </p>
                      <p className="text-[11px] text-slate-600">
                        {m.round_label} Closing Rank:{' '}
                        <strong className="font-mono text-slate-900">
                          {m.closing_rank.toLocaleString('en-IN')}
                        </strong>
                        {m.used_category_fallback && (
                          <span className="text-slate-500"> (Ref: {m.matched_category})</span>
                        )}
                      </p>
                    </div>
                    {parsedRank && (
                      <span className={cn('rounded-full px-2.5 py-0.5 text-[10px] font-bold shrink-0', bMeta.badgeCls)}>
                        {bMeta.label}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                    <div>
                      <p className="text-[10px] text-slate-500 uppercase font-semibold">{m.fee_source_label}</p>
                      <p className="text-sm font-black text-indigo-950 flex items-center gap-0.5">
                        {m.annual_fee_total !== null ? (
                          <>
                            <IndianRupee className="h-3.5 w-3.5" />
                            {m.annual_fee_total.toLocaleString('en-IN')}
                            <span className="text-[10px] font-normal text-slate-500 ml-1">/ year (Est.)</span>
                          </>
                        ) : (
                          <span className="text-xs font-semibold text-slate-600">Confirm at Fee Counter</span>
                        )}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onProceedWithSelection({
                          examType,
                          quotaValue: m.band === 'DIRECT_OPTION' ? 'MANAGEMENT' : examMeta.quotaValue,
                          rank: rankInput,
                          branchCode: m.program_code,
                          isManagementRoute: m.band === 'DIRECT_OPTION',
                          entryLevel: examMeta?.entryLevel,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {m.band === 'DIRECT_OPTION' ? 'Enquire Mgmt Seat' : 'Select & Get Token'}
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>

          <p className="text-[10px] text-slate-400 leading-snug">
            Note: {masters.kiosk_branding_json.estimator_disclaimer}
          </p>
        </div>
      )}
    </div>
  )
}
