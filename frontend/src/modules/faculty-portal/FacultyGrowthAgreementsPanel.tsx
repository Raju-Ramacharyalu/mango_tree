import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  Handshake,
  Plus,
  Save,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import type { FacultySectionAllocationItem } from '@/types/facultyPortal'
import { cn } from '@/utils/cn'
import {
  DEFAULT_CHARTER_DELIVERABLES,
  computeEdasDelta,
  type DeliverableItem,
} from '@/modules/analytics/growthHelpers'

interface FacultyAgreementSummary {
  allocation_id: string
  agreement_id: string | null
  academic_year: string
  term: string
  course_code: string
  course_title: string
  program_code: string
  semester_number: number
  section_name: string
  deliverables: DeliverableItem[]
  student_expectations_note: string | null
  mid_sem_course_correction: string | null
  mid_sem_correction_at: string | null
  status: string
  accepted_students_count: number
  mid_sem_responses: number
  mid_sem_edas_pct: number | null
  mid_sem_self_acc_pct: number | null
  term_end_responses: number
  term_end_edas_pct: number | null
  term_end_self_acc_pct: number | null
  item_breakdown: Array<{
    item_id: string
    mid_sem_pct: number | null
    term_end_pct: number | null
  }>
}

interface Props {
  institutionId: string
  allocations: FacultySectionAllocationItem[]
  previewFacultyCode: string
  onBack: () => void
}

export function FacultyGrowthAgreementsPanel({
  institutionId,
  allocations,
  previewFacultyCode,
  onBack,
}: Props) {
  const queryClient = useQueryClient()
  void allocations
  const [selectedAllocId, setSelectedAllocId] = useState<string>('')
  const [deliverables, setDeliverables] = useState<DeliverableItem[]>(DEFAULT_CHARTER_DELIVERABLES)
  const [expectationsNote, setExpectationsNote] = useState(
    'Attend at least 85% of classes, review module notes before lectures, and complete all IA & lab milestones on schedule.'
  )
  const [courseCorrection, setCourseCorrection] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const { data: summaries = [], isLoading } = useQuery<FacultyAgreementSummary[]>({
    queryKey: ['faculty_learning_agreements', institutionId, previewFacultyCode],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_faculty_learning_agreements', {
        p_institution_id: institutionId,
        p_preview_faculty_code: previewFacultyCode.trim() || null,
      })
      if (error) throw error
      return (data ?? []) as FacultyAgreementSummary[]
    },
  })

  useEffect(() => {
    if (!selectedAllocId && summaries.length > 0) {
      setSelectedAllocId(summaries[0].allocation_id)
    }
  }, [selectedAllocId, summaries])

  const activeSummary = useMemo(
    () => summaries.find((s) => s.allocation_id === selectedAllocId) ?? summaries[0] ?? null,
    [summaries, selectedAllocId]
  )

  useEffect(() => {
    if (!activeSummary) return
    if (activeSummary.agreement_id && activeSummary.deliverables?.length > 0) {
      setDeliverables(activeSummary.deliverables)
      setExpectationsNote(activeSummary.student_expectations_note ?? '')
      setCourseCorrection(activeSummary.mid_sem_course_correction ?? '')
    } else {
      setDeliverables(DEFAULT_CHARTER_DELIVERABLES)
      setExpectationsNote(
        'Attend at least 85% of classes, review module notes before lectures, and complete all IA & lab milestones on schedule.'
      )
      setCourseCorrection('')
    }
  }, [activeSummary?.allocation_id, activeSummary?.agreement_id])

  const publishMutation = useMutation({
    mutationFn: async () => {
      if (!activeSummary) throw new Error('Select a class allocation first.')
      const cleaned = deliverables
        .map((d, idx) => ({ id: d.id || `d${idx + 1}`, text: d.text.trim() }))
        .filter((d) => d.text.length > 0)
      if (cleaned.length === 0) throw new Error('Add at least one deliverable commitment.')

      const { error } = await supabase.rpc('upsert_course_learning_agreement_atomic', {
        p_institution_id: institutionId,
        p_allocation_id: activeSummary.allocation_id,
        p_deliverables: cleaned,
        p_student_expectations_note: expectationsNote.trim() || null,
        p_mid_sem_course_correction: courseCorrection.trim() || null,
        p_preview_faculty_code: previewFacultyCode.trim() || null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Saved Week-1 Learning Charter & Mid-Sem Course Correction. Visible to enrolled students.')
      queryClient.invalidateQueries({ queryKey: ['faculty_learning_agreements', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save charter'),
  })

  const delta = activeSummary ? computeEdasDelta(activeSummary.mid_sem_edas_pct, activeSummary.term_end_edas_pct) : null
  const breakdownMap = useMemo(
    () => new Map((activeSummary?.item_breakdown ?? []).map((b) => [b.item_id, b])),
    [activeSummary]
  )

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ChevronLeft className="h-4 w-4" /> Back to Faculty Home
        </button>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 border border-indigo-200 px-3 py-1 font-bold text-indigo-900">
          <Handshake className="h-3.5 w-3.5 text-indigo-600" />
          Bilateral Expectation–Delivery Charter (Private-First Coaching)
        </span>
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

      {isLoading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">
          Loading class charters &amp; alignment diagnostics...
        </div>
      ) : summaries.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">
          No active course–section allocations found for this faculty profile yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 space-y-2">
            <p className="font-bold text-slate-700 uppercase text-[11px] tracking-wide">Your Assigned Classes</p>
            {summaries.map((s) => {
              const active = s.allocation_id === activeSummary?.allocation_id
              return (
                <button
                  key={s.allocation_id}
                  type="button"
                  onClick={() => setSelectedAllocId(s.allocation_id)}
                  className={cn(
                    'w-full text-left rounded-xl border p-3 transition space-y-1',
                    active
                      ? 'border-indigo-600 bg-indigo-50/70 shadow-xs'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono font-bold text-indigo-900">{s.course_code}</span>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-bold',
                        s.agreement_id ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'
                      )}
                    >
                      {s.agreement_id ? 'Charter Live' : 'Draft'}
                    </span>
                  </div>
                  <p className="font-semibold text-slate-800 truncate">{s.course_title}</p>
                  <p className="text-[11px] text-slate-500">
                    {s.program_code} · Sem {s.semester_number} · Sec {s.section_name} · {s.academic_year} ({s.term})
                  </p>
                  <div className="flex items-center gap-3 pt-1 text-[10px] text-slate-600">
                    <span>Accepted: <strong>{s.accepted_students_count}</strong></span>
                    <span>Wk-6 EDAS: <strong>{s.mid_sem_edas_pct != null ? `${s.mid_sem_edas_pct}%` : '—'}</strong></span>
                    <span>End EDAS: <strong>{s.term_end_edas_pct != null ? `${s.term_end_edas_pct}%` : '—'}</strong></span>
                  </div>
                </button>
              )
            })}
          </div>

          {activeSummary && (
            <div className="lg:col-span-8 space-y-4">
              <div className="rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50/50 to-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <TrendingUp className="h-4 w-4 text-indigo-600" />
                      Private Alignment Mirror — {activeSummary.course_code} (Sec {activeSummary.section_name})
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Week-6 pulse is shared privately with you first to fine-tune delivery before IA-2. Management sees
                      only growth (Δ) and institutional trends.
                    </p>
                  </div>
                  {delta !== null && (
                    <span
                      className={cn(
                        'rounded-full px-3 py-1 font-extrabold',
                        delta >= 0 ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'
                      )}
                    >
                      Growth Δ: {delta >= 0 ? `+${delta}%` : `${delta}%`}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                    <p className="text-slate-500">Charters Accepted</p>
                    <p className="text-lg font-extrabold text-slate-900">{activeSummary.accepted_students_count}</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                    <p className="text-slate-500">Week-6 Mid-Sem EDAS</p>
                    <p className="text-lg font-extrabold text-indigo-700">
                      {activeSummary.mid_sem_edas_pct != null ? `${activeSummary.mid_sem_edas_pct}%` : '—'}
                    </p>
                    <p className="text-[10px] text-slate-400">{activeSummary.mid_sem_responses} responses</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                    <p className="text-slate-500">Week-13 Closure EDAS</p>
                    <p className="text-lg font-extrabold text-emerald-700">
                      {activeSummary.term_end_edas_pct != null ? `${activeSummary.term_end_edas_pct}%` : '—'}
                    </p>
                    <p className="text-[10px] text-slate-400">{activeSummary.term_end_responses} responses</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                    <p className="text-slate-500">Student Self-Accountability</p>
                    <p className="text-lg font-extrabold text-slate-900">
                      {activeSummary.term_end_self_acc_pct != null
                        ? `${activeSummary.term_end_self_acc_pct}%`
                        : activeSummary.mid_sem_self_acc_pct != null
                          ? `${activeSummary.mid_sem_self_acc_pct}%`
                          : '—'}
                    </p>
                    <p className="text-[10px] text-slate-400">Student own prep check</p>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      1. Week-1 Verifiable Faculty Deliverables (Expected vs. Delivered)
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Students evaluate alignment solely on these concrete commitments — never vague popularity polls.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDeliverables((prev) => [
                        ...prev,
                        { id: `d${Date.now().toString().slice(-4)}`, text: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-800 hover:bg-indigo-100"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Deliverable
                  </button>
                </div>

                <div className="space-y-2">
                  {deliverables.map((item, idx) => {
                    const stats = breakdownMap.get(item.id)
                    return (
                      <div key={item.id} className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-slate-400 w-6">#{idx + 1}</span>
                        <input
                          value={item.text}
                          onChange={(e) =>
                            setDeliverables((prev) =>
                              prev.map((d) => (d.id === item.id ? { ...d, text: e.target.value } : d))
                            )
                          }
                          placeholder="Concrete observable commitment..."
                          className="flex-1 min-w-[220px] rounded border border-slate-300 px-2.5 py-1.5"
                        />
                        {stats && (stats.mid_sem_pct != null || stats.term_end_pct != null) && (
                          <span className="rounded bg-slate-100 px-2 py-1 font-mono text-[10px] font-bold text-slate-700 whitespace-nowrap">
                            Wk6: {stats.mid_sem_pct ?? '—'}% · End: {stats.term_end_pct ?? '—'}%
                          </span>
                        )}
                        {deliverables.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setDeliverables((prev) => prev.filter((d) => d.id !== item.id))}
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    2. Mutual Student Expectations Note (Shown on Charter)
                  </label>
                  <textarea
                    rows={2}
                    value={expectationsNote}
                    onChange={(e) => setExpectationsNote(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                  />
                </div>

                <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 space-y-1.5">
                  <label className="block font-bold text-amber-950 flex items-center gap-1">
                    <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                    3. Mid-Sem Course Correction Action (Log after Week-6 Pulse)
                  </label>
                  <textarea
                    rows={2}
                    value={courseCorrection}
                    onChange={(e) => setCourseCorrection(e.target.value)}
                    placeholder="e.g. Adding 2 worked-numerical tutorial sessions for CO3 & CO4 ahead of IA-2."
                    className="w-full rounded border border-amber-300 bg-white px-2.5 py-1.5"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={publishMutation.isPending}
                    onClick={() => publishMutation.mutate()}
                    className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Save className="h-4 w-4" />
                    {publishMutation.isPending ? 'Saving Charter...' : 'Publish Charter & Save Updates'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
