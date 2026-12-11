import { getDefaultAcademicYear } from '@/utils/academicYear'
import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import type { AcademicPeriod, Program } from '@/types/academics'
import { cn } from '@/utils/cn'
import {
  BOS_RULE_TYPE_META,
  computeEquivalenceCreditDelta,
  doesBosRuleMatchStudentPriorCourses,
  normalizeCourseCodeList,
  type BosEquivalenceRuleRow,
  type BosRuleType,
} from './bosEquivalenceHelpers'

interface CourseOption {
  id: string
  course_code: string
  title: string
  default_credits: number
}

interface BatchOption {
  id: string
  program_id: string
  code: string
  name: string
  scheme_batch: number | null
}

interface ReadmissionCandidateRow {
  enrollment_id: string
  student_id: string
  usn: string
  full_name: string
  program_id: string
  program_code: string
  current_period_id: string | null
  current_sem: number | null
  enrollment_status: string
  original_scheme_batch: number | null
  active_scheme_batch: number | null
  prior_scheme_credits_earned: number
  prior_scheme_grade_points: number
  prior_cleared_course_codes: string[]
}

interface Props {
  institutionId: string
  academicYear: string
  programs: Program[]
  periods: AcademicPeriod[]
  canManage: boolean
}

export function BosSchemeEquivalencePanel({
  institutionId,
  academicYear,
  programs,
  periods,
  canManage,
}: Props) {
  const queryClient = useQueryClient()
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [showRuleForm, setShowRuleForm] = useState(false)
  const [rProgramId, setRProgramId] = useState<string>('ALL')
  const [rFromScheme, setRFromScheme] = useState('2022')
  const [rToScheme, setRToScheme] = useState('2025')
  const [rTargetSem, setRTargetSem] = useState('3')
  const [rType, setRType] = useState<BosRuleType>('EXCLUDE_AND_SUBSTITUTE')
  const [rPriorCode, setRPriorCode] = useState('')
  const [rPriorTitle, setRPriorTitle] = useState('')
  const [rExcludedId, setRExcludedId] = useState('')
  const [rSubstituteId, setRSubstituteId] = useState('')
  const [rResolutionNo, setRResolutionNo] = useState('')
  const [rRemarks, setRRemarks] = useState('')

  const [stuSearch, setStuSearch] = useState('')
  const [selectedStudentId, setSelectedStudentId] = useState<string>('')
  const [targetPeriodId, setTargetPeriodId] = useState<string>('')
  const [targetBatchId, setTargetBatchId] = useState<string>('')
  const [targetTerm, setTargetTerm] = useState<'ODD' | 'EVEN'>('ODD')
  const [origScheme, setOrigScheme] = useState('2022')
  const [activeScheme, setActiveScheme] = useState('2025')
  const [priorCredits, setPriorCredits] = useState('40')
  const [priorGradePts, setPriorGradePts] = useState('0')
  const [priorCodesInput, setPriorCodesInput] = useState('')
  const [checkedRuleIds, setCheckedRuleIds] = useState<string[]>([])
  const [readmitNotes, setReadmitNotes] = useState('')

  const { data: courses = [] } = useQuery<CourseOption[]>({
    queryKey: ['bos_course_catalog_lite', institutionId],
    enabled: Boolean(institutionId),
    staleTime: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('course_catalog')
        .select('id, course_code, title, default_credits')
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .eq('is_active', true)
        .order('course_code')
      if (error) throw error
      return (data ?? []) as CourseOption[]
    },
  })

  const { data: batches = [] } = useQuery<BatchOption[]>({
    queryKey: ['bos_batches_lite', institutionId],
    enabled: Boolean(institutionId),
    staleTime: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('academic_batches')
        .select('id, program_id, code, name, scheme_batch')
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .eq('is_active', true)
        .order('admission_year', { ascending: false })
      if (error) throw error
      return (data ?? []) as BatchOption[]
    },
  })

  const { data: rules = [], isLoading: loadingRules } = useQuery<BosEquivalenceRuleRow[]>({
    queryKey: ['bos_scheme_equivalence_rules', institutionId],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('bos_scheme_equivalence_rules')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('is_active', true)
        .order('from_scheme_batch')
        .order('target_semester')
      if (error) throw error
      return (data ?? []) as BosEquivalenceRuleRow[]
    },
  })

  const { data: candidateRows = [], isLoading: loadingStudents } = useQuery<ReadmissionCandidateRow[]>({
    queryKey: ['bos_readmission_candidates', institutionId, stuSearch],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('list_cross_scheme_readmission_candidates', {
        p_institution_id: institutionId,
        p_search: stuSearch.trim() || null,
      })
      if (error) throw error
      return (data ?? []) as ReadmissionCandidateRow[]
    },
  })

  const courseById = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses])
  const progById = useMemo(() => new Map(programs.map((p) => [p.id, p])), [programs])

  const enrichedRules = useMemo<BosEquivalenceRuleRow[]>(
    () =>
      rules.map((r) => {
        const exc = r.excluded_course_id ? courseById.get(r.excluded_course_id) : null
        const sub = r.substitute_course_id ? courseById.get(r.substitute_course_id) : null
        const prog = r.program_id ? progById.get(r.program_id) : null
        return {
          ...r,
          program_code: prog?.code ?? 'ALL',
          excluded_course_code: exc?.course_code ?? null,
          excluded_course_title: exc?.title ?? null,
          excluded_credits: exc ? Number(exc.default_credits) : 0,
          substitute_course_code: sub?.course_code ?? null,
          substitute_course_title: sub?.title ?? null,
          substitute_credits: sub ? Number(sub.default_credits) : 0,
        }
      }),
    [rules, courseById, progById]
  )

  const selectedCandidate = useMemo(
    () => candidateRows.find((c) => c.student_id === selectedStudentId) ?? null,
    [candidateRows, selectedStudentId]
  )

  const targetSemNum = useMemo(
    () => periods.find((p) => p.id === targetPeriodId)?.sequence_number ?? 3,
    [periods, targetPeriodId]
  )

  const priorCodesList = useMemo(() => normalizeCourseCodeList(priorCodesInput), [priorCodesInput])

  const applicableRules = useMemo(() => {
    const fScheme = Number(origScheme) || 2022
    const tScheme = Number(activeScheme) || 2025
    return enrichedRules.filter(
      (r) =>
        r.from_scheme_batch === fScheme &&
        r.to_scheme_batch === tScheme &&
        r.target_semester === targetSemNum &&
        (!r.program_id || !selectedCandidate || r.program_id === selectedCandidate.program_id)
    )
  }, [enrichedRules, origScheme, activeScheme, targetSemNum, selectedCandidate])

  const creditDelta = useMemo(
    () => computeEquivalenceCreditDelta(applicableRules.filter((r) => checkedRuleIds.includes(r.id))),
    [applicableRules, checkedRuleIds]
  )

  const pickStudent = (c: ReadmissionCandidateRow) => {
    setSelectedStudentId(c.student_id)
    setOrigScheme(String(c.original_scheme_batch ?? 2022))
    setActiveScheme(String(c.active_scheme_batch ?? 2025))
    setPriorCredits(String(c.prior_scheme_credits_earned || 40))
    setPriorGradePts(String(c.prior_scheme_grade_points || 0))
    const codes = c.prior_cleared_course_codes ?? []
    setPriorCodesInput(codes.join(', '))
    const nextSem = Math.min(8, Math.max(3, (c.current_sem ?? 2) + 1))
    const matchedPeriod = periods.find((p) => p.sequence_number === nextSem) ?? periods[0]
    if (matchedPeriod) setTargetPeriodId(matchedPeriod.id)
    const matchedBatch = batches.find(
      (b) => b.program_id === c.program_id && (b.scheme_batch === 2025 || b.scheme_batch === (c.active_scheme_batch ?? 2025))
    )
    setTargetBatchId(matchedBatch?.id ?? '')
    const autoIds = enrichedRules
      .filter(
        (r) =>
          r.from_scheme_batch === (c.original_scheme_batch ?? 2022) &&
          r.to_scheme_batch === (c.active_scheme_batch ?? 2025) &&
          r.target_semester === (matchedPeriod?.sequence_number ?? nextSem) &&
          (!r.program_id || r.program_id === c.program_id) &&
          doesBosRuleMatchStudentPriorCourses(r, codes).matched
      )
      .map((r) => r.id)
    setCheckedRuleIds(autoIds)
  }

  const createRuleMutation = useMutation({
    mutationFn: async () => {
      if (!rResolutionNo.trim()) throw new Error('Enter the BOS / Academic Council Resolution Reference.')
      if ((rType === 'EXCLUDE_AND_SUBSTITUTE' || rType === 'EXEMPT_ONLY') && !rExcludedId) {
        throw new Error('Select the target-scheme duplicate course to exclude.')
      }
      if ((rType === 'EXCLUDE_AND_SUBSTITUTE' || rType === 'BRIDGE_ADDITION' || rType === 'BACKLOG_EQUIVALENCE') && !rSubstituteId) {
        throw new Error('Select the BOS substitute / bridge course to assign.')
      }
      const { error } = await supabase.from('bos_scheme_equivalence_rules').insert({
        institution_id: institutionId,
        program_id: rProgramId === 'ALL' ? null : rProgramId,
        from_scheme_batch: Number(rFromScheme) || 2022,
        to_scheme_batch: Number(rToScheme) || 2025,
        target_semester: Number(rTargetSem) || 3,
        rule_type: rType,
        prior_course_code: rPriorCode.trim().toUpperCase() || null,
        prior_course_title: rPriorTitle.trim() || null,
        excluded_course_id: rExcludedId || null,
        substitute_course_id: rSubstituteId || null,
        bos_resolution_no: rResolutionNo.trim(),
        approved_at: new Date().toISOString().slice(0, 10),
        remarks: rRemarks.trim() || null,
        is_active: true,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Saved BOS Scheme Equivalence rule.')
      setShowRuleForm(false)
      setRPriorCode('')
      setRPriorTitle('')
      setRExcludedId('')
      setRSubstituteId('')
      setRRemarks('')
      queryClient.invalidateQueries({ queryKey: ['bos_scheme_equivalence_rules', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save BOS rule'),
  })

  const deleteRuleMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('bos_scheme_equivalence_rules')
        .delete()
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bos_scheme_equivalence_rules', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to delete BOS rule'),
  })

  const readmitMutation = useMutation({
    mutationFn: async () => {
      if (!selectedCandidate) throw new Error('Select a student to readmit first.')
      if (!targetPeriodId) throw new Error('Select the target semester.')
      const { data, error } = await supabase.rpc('readmit_student_across_scheme_atomic', {
        p_institution_id: institutionId,
        p_student_id: selectedCandidate.student_id,
        p_target_period_id: targetPeriodId,
        p_target_batch_id: targetBatchId || null,
        p_academic_year: academicYear || getDefaultAcademicYear(),
        p_term: targetTerm,
        p_original_scheme_batch: Number(origScheme) || 2022,
        p_active_scheme_batch: Number(activeScheme) || 2025,
        p_prior_credits_earned: Number(priorCredits) || 0,
        p_prior_grade_points: Number(priorGradePts) || 0,
        p_prior_cleared_codes: priorCodesList,
        p_rule_ids: checkedRuleIds,
        p_remarks: readmitNotes.trim() || null,
      })
      if (error) throw error
      return data as {
        usn: string
        equivalences_applied: number
        courses_excluded: number
        substitutes_registered: number
      }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(
        `Readmitted ${res.usn} into Scheme ${activeScheme} (Sem ${targetSemNum}): applied ${res.equivalences_applied} BOS rule(s) — excluded ${res.courses_excluded} duplicate(s), registered ${res.substitutes_registered} substitute/bridge course(s).`
      )
      queryClient.invalidateQueries({ queryKey: ['bos_readmission_candidates', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['student_promotion_logs', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['front_office_students', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['student_progression_and_equivalences', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['student_portal_snapshot', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Cross-scheme readmission failed'),
  })

  return (
    <div className="space-y-5 text-xs">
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

      <div className="rounded-xl border border-indigo-200 bg-white overflow-hidden shadow-xs">
        <div className="px-4 py-3 bg-indigo-50/60 border-b border-indigo-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-indigo-950 flex items-center gap-1.5">
              <ArrowRightLeft className="h-4 w-4 text-indigo-600" />
              BOS Scheme Equivalence &amp; Transitory Rules ({enrichedRules.length})
            </h3>
            <p className="text-[11px] text-slate-600">
              Define BOS-approved exclusions &amp; substitute courses when Year-Back students migrate across schemes
              (e.g., Prior Scheme → Current Scheme: exclude duplicate courses already cleared &amp; assign BOS
              equivalent).
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowRuleForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" /> Add BOS Rule
            </button>
          )}
        </div>

        {showRuleForm && canManage && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              createRuleMutation.mutate()
            }}
            className="p-4 bg-indigo-50/30 border-b border-indigo-200 space-y-3"
          >
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
              <div className="col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Program Scope</label>
                <select
                  value={rProgramId}
                  onChange={(e) => setRProgramId(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  <option value="ALL">All Programs (Common BOS Rule)</option>
                  {programs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">From Scheme</label>
                <input
                  type="number"
                  value={rFromScheme}
                  onChange={(e) => setRFromScheme(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">To Scheme</label>
                <input
                  type="number"
                  value={rToScheme}
                  onChange={(e) => setRToScheme(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Target Sem</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={rTargetSem}
                  onChange={(e) => setRTargetSem(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">BOS Ref No. *</label>
                <input
                  required
                  value={rResolutionNo}
                  onChange={(e) => setRResolutionNo(e.target.value)}
                  placeholder="INST/BOS/2026-TR01"
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Rule Type *</label>
                <select
                  value={rType}
                  onChange={(e) => setRType(e.target.value as BosRuleType)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-semibold"
                >
                  {Object.entries(BOS_RULE_TYPE_META).map(([k, meta]) => (
                    <option key={k} value={k}>
                      {meta.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Prior Cleared Code (Optional Guard)</label>
                <input
                  value={rPriorCode}
                  onChange={(e) => setRPriorCode(e.target.value)}
                  placeholder="e.g. BPLCK105B (Python 2022)"
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Prior Course Title</label>
                <input
                  value={rPriorTitle}
                  onChange={(e) => setRPriorTitle(e.target.value)}
                  placeholder="e.g. Intro to Python Programming"
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {rType !== 'BRIDGE_ADDITION' && (
                <div>
                  <label className="block font-semibold text-rose-800 mb-1">
                    Course to Exclude in New Scheme ({rToScheme})
                  </label>
                  <select
                    value={rExcludedId}
                    onChange={(e) => setRExcludedId(e.target.value)}
                    className="w-full rounded border border-rose-300 bg-white px-2 py-1.5"
                  >
                    <option value="">-- Select duplicate course to exclude --</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.course_code} — {c.title} ({c.default_credits} Cr)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {rType !== 'EXEMPT_ONLY' && (
                <div>
                  <label className="block font-semibold text-emerald-800 mb-1">
                    BOS Substitute / Bridge Course to Assign
                  </label>
                  <select
                    value={rSubstituteId}
                    onChange={(e) => setRSubstituteId(e.target.value)}
                    className="w-full rounded border border-emerald-300 bg-white px-2 py-1.5"
                  >
                    <option value="">-- Select BOS substitute / bridge course --</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.course_code} — {c.title} ({c.default_credits} Cr)
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                value={rRemarks}
                onChange={(e) => setRRemarks(e.target.value)}
                placeholder="Optional BOS footnote printed on Grade Card / Registration Form..."
                className="flex-1 min-w-[220px] rounded border border-slate-300 bg-white px-2.5 py-1.5"
              />
              <button
                type="submit"
                disabled={createRuleMutation.isPending}
                className="rounded-md bg-indigo-600 px-4 py-1.5 font-bold text-white hover:bg-indigo-700"
              >
                {createRuleMutation.isPending ? 'Saving...' : 'Save BOS Rule'}
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2">Scheme &amp; Sem</th>
                <th className="px-3 py-2">Rule Type &amp; Prior Guard</th>
                <th className="px-3 py-2">Excluded Duplicate</th>
                <th className="px-3 py-2">BOS Substitute / Bridge</th>
                <th className="px-3 py-2">BOS Ref</th>
                {canManage && <th className="px-3 py-2 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loadingRules ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    Loading BOS equivalence rules...
                  </td>
                </tr>
              ) : enrichedRules.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    No BOS equivalence rules configured yet. Click <strong>Add BOS Rule</strong> above to register your
                    first 2022 → 2025 transitory mapping.
                  </td>
                </tr>
              ) : (
                enrichedRules.map((r) => {
                  const meta = BOS_RULE_TYPE_META[r.rule_type]
                  return (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 whitespace-nowrap">
                        <p className="font-mono font-bold text-indigo-900">
                          {r.from_scheme_batch} → {r.to_scheme_batch} · Sem {r.target_semester}
                        </p>
                        <p className="text-[10px] text-slate-500">Prog: {r.program_code}</p>
                      </td>
                      <td className="px-3 py-2">
                        <span className={cn('inline-block rounded-full px-2 py-0.5 text-[10px] font-bold', meta.badgeCls)}>
                          {meta.shortLabel}
                        </span>
                        {r.prior_course_code && (
                          <p className="text-[10px] font-mono text-slate-600 mt-0.5">
                            If passed: {r.prior_course_code} {r.prior_course_title ? `(${r.prior_course_title})` : ''}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {r.excluded_course_code ? (
                          <>
                            <p className="font-mono font-bold text-rose-800 line-through">{r.excluded_course_code}</p>
                            <p className="text-[10px] text-slate-500 truncate max-w-[180px]">
                              {r.excluded_course_title} ({r.excluded_credits} Cr)
                            </p>
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {r.substitute_course_code ? (
                          <>
                            <p className="font-mono font-bold text-emerald-800">{r.substitute_course_code}</p>
                            <p className="text-[10px] text-slate-600 truncate max-w-[180px]">
                              {r.substitute_course_title} ({r.substitute_credits} Cr)
                            </p>
                          </>
                        ) : (
                          <span className="text-slate-400">Exempt (No Sub)</span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-700">{r.bos_resolution_no}</td>
                      {canManage && (
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => deleteRuleMutation.mutate(r.id)}
                            className="p-1 rounded border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 inline-flex"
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

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <UserCheck className="h-4 w-4 text-emerald-600" />
              Cross-Scheme Year-Back Readmission &amp; BOS Course Sync
            </h3>
            <p className="text-[11px] text-slate-500">
              Select a detained/year-back student (keeps original ID/USN), record prior-scheme credits &amp; cleared
              courses (e.g., Python BPLCK105B), and auto-sync their new-scheme course registrations.
            </p>
          </div>
          <div className="relative w-64">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input
              value={stuSearch}
              onChange={(e) => setStuSearch(e.target.value)}
              placeholder="Search detained or any USN..."
              className="w-full rounded-md border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="lg:col-span-5 p-3 space-y-2 max-h-[420px] overflow-y-auto">
            {loadingStudents ? (
              <p className="text-center py-6 text-slate-500">Loading students...</p>
            ) : candidateRows.length === 0 ? (
              <p className="text-center py-6 text-slate-500">
                No detained students found — type any USN above to migrate a student across schemes.
              </p>
            ) : (
              candidateRows.map((c) => {
                const picked = c.student_id === selectedStudentId
                return (
                  <button
                    key={c.enrollment_id}
                    type="button"
                    onClick={() => pickStudent(c)}
                    className={cn(
                      'w-full text-left rounded-lg border p-2.5 transition flex items-center justify-between gap-2',
                      picked
                        ? 'border-indigo-600 bg-indigo-50 ring-1 ring-indigo-300'
                        : 'border-slate-200 bg-white hover:border-indigo-300'
                    )}
                  >
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-slate-900">
                        {c.usn}{' '}
                        <span className="font-sans font-semibold text-slate-700">· {c.full_name}</span>
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {c.program_code} · Sem {c.current_sem ?? '—'} · Scheme {c.active_scheme_batch ?? c.original_scheme_batch ?? '2022'}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0',
                        c.enrollment_status.includes('DETAIN')
                          ? 'bg-red-100 text-red-800'
                          : 'bg-slate-100 text-slate-700'
                      )}
                    >
                      {c.enrollment_status}
                    </span>
                  </button>
                )
              })
            )}
          </div>

          <div className="lg:col-span-7 p-4 space-y-3.5">
            {!selectedCandidate ? (
              <div className="py-12 text-center text-slate-400 space-y-1">
                <Sparkles className="h-6 w-6 mx-auto text-slate-300" />
                <p className="font-semibold text-slate-600">Select a student on the left to configure readmission</p>
                <p className="text-[11px]">
                  Matching BOS equivalence rules will auto-highlight based on their prior cleared courses.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-indigo-50/70 border border-indigo-200 px-3 py-2">
                  <div>
                    <p className="font-mono font-extrabold text-indigo-950">
                      {selectedCandidate.usn} — {selectedCandidate.full_name}
                    </p>
                    <p className="text-[11px] text-indigo-800">
                      Original USN preserved · Program {selectedCandidate.program_code} · Current Status:{' '}
                      <strong>{selectedCandidate.enrollment_status}</strong>
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Target Sem *</label>
                    <select
                      value={targetPeriodId}
                      onChange={(e) => setTargetPeriodId(e.target.value)}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                    >
                      {periods.map((p) => (
                        <option key={p.id} value={p.id}>
                          Sem {p.sequence_number} ({p.name})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Term</label>
                    <select
                      value={targetTerm}
                      onChange={(e) => setTargetTerm(e.target.value as 'ODD' | 'EVEN')}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                    >
                      <option value="ODD">ODD</option>
                      <option value="EVEN">EVEN</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Original Scheme</label>
                    <input
                      type="number"
                      value={origScheme}
                      onChange={(e) => setOrigScheme(e.target.value)}
                      className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">New Active Scheme</label>
                    <input
                      type="number"
                      value={activeScheme}
                      onChange={(e) => setActiveScheme(e.target.value)}
                      className="w-full rounded border border-indigo-300 px-2 py-1.5 font-mono font-bold"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Join Junior Batch (Opt)</label>
                    <select
                      value={targetBatchId}
                      onChange={(e) => setTargetBatchId(e.target.value)}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                    >
                      <option value="">Keep current batch</option>
                      {batches
                        .filter((b) => b.program_id === selectedCandidate.program_id)
                        .map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.code} (Scheme {b.scheme_batch ?? '—'})
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Prior Scheme Earned Cr</label>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      value={priorCredits}
                      onChange={(e) => setPriorCredits(e.target.value)}
                      className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Prior VTU Grade Pts</label>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      value={priorGradePts}
                      onChange={(e) => setPriorGradePts(e.target.value)}
                      className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Prior-Scheme Cleared Course Codes (comma-separated — e.g. BPLCK105B for Python)
                  </label>
                  <input
                    value={priorCodesInput}
                    onChange={(e) => setPriorCodesInput(e.target.value)}
                    placeholder="e.g. BPLCK105B, BMATS101, BPHYS102"
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                  />
                </div>

                <div className="rounded-lg border border-indigo-200 bg-indigo-50/30 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-indigo-950">
                      BOS Transitory Rules ({origScheme} → {activeScheme} · Sem {targetSemNum})
                    </p>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-bold',
                        creditDelta.isCreditNeutral
                          ? 'bg-emerald-100 text-emerald-900'
                          : 'bg-amber-100 text-amber-900'
                      )}
                    >
                      Net Credit Δ: {creditDelta.netDelta >= 0 ? `+${creditDelta.netDelta}` : creditDelta.netDelta} Cr
                      {creditDelta.isCreditNeutral ? ' (Credit Neutral)' : ''}
                    </span>
                  </div>

                  {applicableRules.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      No BOS rules defined for {origScheme} → {activeScheme} Sem {targetSemNum} yet.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {applicableRules.map((r) => {
                        const checked = checkedRuleIds.includes(r.id)
                        const match = doesBosRuleMatchStudentPriorCourses(r, priorCodesList)
                        return (
                          <label
                            key={r.id}
                            className={cn(
                              'flex items-start gap-2 rounded-md border p-2 cursor-pointer transition',
                              checked ? 'border-indigo-400 bg-white' : 'border-slate-200 bg-white/60'
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setCheckedRuleIds((prev) =>
                                  prev.includes(r.id) ? prev.filter((x) => x !== r.id) : [...prev, r.id]
                                )
                              }
                              className="mt-0.5 rounded border-slate-300 text-indigo-600"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-slate-900">
                                {r.excluded_course_code ? (
                                  <span className="text-rose-700 line-through mr-1.5">{r.excluded_course_code}</span>
                                ) : null}
                                {r.substitute_course_code ? (
                                  <span className="text-emerald-800 font-mono">→ {r.substitute_course_code}</span>
                                ) : (
                                  <span className="text-emerald-800">→ Exempted</span>
                                )}{' '}
                                <span className="text-[10px] font-mono text-slate-500">({r.bos_resolution_no})</span>
                              </p>
                              <p
                                className={cn(
                                  'text-[10px]',
                                  match.matched ? 'text-emerald-700 font-medium' : 'text-amber-700'
                                )}
                              >
                                {match.reason}
                              </p>
                            </div>
                          </label>
                        )
                      })}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <input
                    value={readmitNotes}
                    onChange={(e) => setReadmitNotes(e.target.value)}
                    placeholder="Readmission memo / COE order reference..."
                    className="flex-1 min-w-[200px] rounded border border-slate-300 px-2.5 py-1.5"
                  />
                  {canManage && (
                    <button
                      type="button"
                      disabled={readmitMutation.isPending}
                      onClick={() => readmitMutation.mutate()}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <RefreshCw className={cn('h-3.5 w-3.5', readmitMutation.isPending && 'animate-spin')} />
                      {readmitMutation.isPending
                        ? 'Applying Readmission...'
                        : `Commit Readmission & Sync (${checkedRuleIds.length} BOS Rule${checkedRuleIds.length === 1 ? '' : 's'})`}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
