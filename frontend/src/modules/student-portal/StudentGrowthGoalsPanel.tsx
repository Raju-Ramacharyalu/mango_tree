import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Handshake,
  Save,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { cn } from '@/utils/cn'
import { ALIGNMENT_SCALE_LABELS, type DeliverableItem } from '@/modules/analytics/growthHelpers'

interface StudentGrowthContext {
  student_id: string
  academic_year: string
  term: string
  active_cycle_id: string | null
  active_cycle_code: string | null
  goal: {
    target_sgpa: number | null
    target_attendance_pct: number | null
    backlogs_to_clear: number
    stretch_goal: string | null
    personal_commitment: string | null
    accepted_agreement_ids: string[]
  } | null
  agreements: Array<{
    id: string
    course_code: string
    course_title: string
    faculty_name: string
    section_name: string
    deliverables: DeliverableItem[]
    student_expectations_note: string | null
    mid_sem_course_correction: string | null
    has_mid_sem_submitted: boolean
    has_term_end_submitted: boolean
  }>
  exit_courses: Array<{
    course_id: string
    course_code: string
    course_title: string
    submitted_confidence: number | null
  }>
}

interface StudentIaCheckpointItem {
  submission_id: string
  course_code: string
  course_title: string
  academic_year: string
  term: string
  status: string
  is_absent: boolean
  ia_max: number
  ia1_score: number | null
  ia1_pct: number | null
  ia2_score: number | null
  ia2_pct: number | null
  ia3_score: number | null
  lift_delta: number | null
  final_cie: number | null
  max_cie_marks: number
}

interface Props {
  institutionId: string
  previewUsn: string
}

export function StudentGrowthGoalsPanel({ institutionId, previewUsn }: Props) {
  const queryClient = useQueryClient()
  const [targetSgpa, setTargetSgpa] = useState('8.5')
  const [targetAttendance, setTargetAttendance] = useState('85')
  const [backlogsToClear, setBacklogsToClear] = useState('0')
  const [stretchGoal, setStretchGoal] = useState('')
  const [personalCommitment, setPersonalCommitment] = useState('')

  const [pulseTarget, setPulseTarget] = useState<{
    agreementId: string
    courseCode: string
    phase: 'MID_SEM' | 'TERM_END'
    deliverables: DeliverableItem[]
  } | null>(null)
  const [pulseRatings, setPulseRatings] = useState<Record<string, number>>({})
  const [selfAccScore, setSelfAccScore] = useState<number>(3)
  const [pulseNote, setPulseNote] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const { data: ctx, isLoading } = useQuery<StudentGrowthContext>({
    queryKey: ['student_growth_context', institutionId, previewUsn],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_student_growth_context', {
        p_institution_id: institutionId,
        p_preview_usn: previewUsn.trim() || null,
      })
      if (error) throw error
      return data as StudentGrowthContext
    },
  })

  const { data: iaCheckpoints = [] } = useQuery<StudentIaCheckpointItem[]>({
    queryKey: ['student_ia_checkpoints', institutionId, previewUsn],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_student_ia_checkpoints', {
        p_institution_id: institutionId,
        p_preview_usn: previewUsn.trim() || null,
      })
      if (error) throw error
      return (data ?? []) as StudentIaCheckpointItem[]
    },
  })

  useEffect(() => {
    if (!ctx?.goal) return
    if (ctx.goal.target_sgpa != null) setTargetSgpa(String(ctx.goal.target_sgpa))
    if (ctx.goal.target_attendance_pct != null) setTargetAttendance(String(ctx.goal.target_attendance_pct))
    setBacklogsToClear(String(ctx.goal.backlogs_to_clear ?? 0))
    setStretchGoal(ctx.goal.stretch_goal ?? '')
    setPersonalCommitment(ctx.goal.personal_commitment ?? '')
  }, [ctx?.student_id, ctx?.goal])

  const saveGoalMutation = useMutation({
    mutationFn: async (extraAcceptId?: string) => {
      const accepted = new Set(ctx?.goal?.accepted_agreement_ids ?? [])
      if (extraAcceptId) accepted.add(extraAcceptId)
      const { error } = await supabase.rpc('upsert_student_semester_goal_atomic', {
        p_institution_id: institutionId,
        p_preview_usn: previewUsn.trim() || null,
        p_target_sgpa: targetSgpa ? Number(targetSgpa) : null,
        p_target_attendance_pct: targetAttendance ? Number(targetAttendance) : null,
        p_backlogs_to_clear: Math.max(0, Number(backlogsToClear) || 0),
        p_stretch_goal: stretchGoal.trim() || null,
        p_personal_commitment: personalCommitment.trim() || null,
        p_accepted_agreement_ids: Array.from(accepted),
      })
      if (error) throw error
    },
    onSuccess: (_res, extraAcceptId) => {
      setErrorMsg(null)
      setNotice(extraAcceptId ? 'Course Learning Charter accepted!' : 'Personal semester goals saved!')
      queryClient.invalidateQueries({ queryKey: ['student_growth_context', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save goals'),
  })

  const submitPulseMutation = useMutation({
    mutationFn: async () => {
      if (!pulseTarget) return
      const { error } = await supabase.rpc('submit_agreement_alignment_pulse_atomic', {
        p_institution_id: institutionId,
        p_agreement_id: pulseTarget.agreementId,
        p_pulse_phase: pulseTarget.phase,
        p_item_ratings: pulseRatings,
        p_student_self_accountability: selfAccScore,
        p_constructive_note: pulseNote.trim() || null,
        p_preview_usn: previewUsn.trim() || null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setPulseTarget(null)
      setPulseNote('')
      setNotice('Anonymous Expectation–Delivery Alignment pulse recorded. Thank you for constructive input!')
      queryClient.invalidateQueries({ queryKey: ['student_growth_context', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to submit alignment pulse'),
  })

  const exitSurveyMutation = useMutation({
    mutationFn: async ({ courseId, confidence }: { courseId: string; confidence: number }) => {
      if (!ctx?.active_cycle_id) throw new Error('No active exam cycle available for exit survey.')
      const { error } = await supabase.rpc('submit_student_course_exit_survey_atomic', {
        p_institution_id: institutionId,
        p_exam_cycle_id: ctx.active_cycle_id,
        p_course_id: courseId,
        p_confidence_level: confidence,
        p_preview_usn: previewUsn.trim() || null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Recorded Indirect CO Exit confidence — updates institutional CO–PO attainment!')
      queryClient.invalidateQueries({ queryKey: ['student_growth_context', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to submit exit survey'),
  })

  if (isLoading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Loading personal goals, course charters &amp; exit surveys...
      </div>
    )
  }

  if (!ctx) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
        Student profile not loaded yet.
      </div>
    )
  }

  const acceptedSet = new Set(ctx.goal?.accepted_agreement_ids ?? [])

  return (
    <div className="space-y-4 text-xs">
      {notice && (
        <div className="flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> {notice}
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" /> {errorMsg}
        </div>
      )}

      {iaCheckpoints.length > 0 && (
        <div className="rounded-xl border border-emerald-200 bg-white p-4 space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <TrendingUp className="h-4 w-4 text-emerald-600" />
                Live IA Checkpoints &amp; Personal Progress ({iaCheckpoints.length} Courses)
              </h3>
              <p className="text-[11px] text-slate-500">
                Compare your live IA-1 / IA-2 checkpoints and Lift (Δ) against your personal semester target below.
              </p>
            </div>
            {ctx.goal?.target_sgpa && (
              <span className="rounded-full bg-indigo-50 border border-indigo-200 px-3 py-1 font-bold text-indigo-900">
                My Target SGPA: {ctx.goal.target_sgpa}
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Course</th>
                  <th className="px-3 py-2 text-center">IA-1</th>
                  <th className="px-3 py-2 text-center">IA-2</th>
                  <th className="px-3 py-2 text-center">Lift Δ</th>
                  <th className="px-3 py-2 text-center">Final CIE</th>
                  <th className="px-3 py-2 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {iaCheckpoints.map((c) => {
                  const isIa1Risk = c.ia1_pct !== null && c.ia1_pct < 40
                  const isRescued = isIa1Risk && c.ia2_pct !== null && c.ia2_pct >= 40
                  const isCurrentRisk = c.ia2_pct !== null ? c.ia2_pct < 40 : isIa1Risk
                  const isTop = (c.ia2_pct ?? c.ia1_pct ?? 0) >= 84
                  return (
                    <tr key={c.submission_id} className="hover:bg-slate-50">
                      <td className="px-3 py-2">
                        <span className="font-mono font-bold text-indigo-900">{c.course_code}</span>
                        <p className="text-[10px] text-slate-500 truncate max-w-[200px]">{c.course_title}</p>
                      </td>
                      <td className="px-3 py-2 text-center font-mono font-bold">
                        {c.is_absent ? 'AB' : c.ia1_score !== null ? `${c.ia1_score}/${c.ia_max}` : '—'}
                      </td>
                      <td className="px-3 py-2 text-center font-mono font-bold">
                        {c.is_absent ? 'AB' : c.ia2_score !== null ? `${c.ia2_score}/${c.ia_max}` : '—'}
                      </td>
                      <td className="px-3 py-2 text-center font-mono font-extrabold">
                        {c.lift_delta !== null ? (
                          <span className={c.lift_delta >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                            {c.lift_delta >= 0 ? `+${c.lift_delta}` : c.lift_delta}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2 text-center font-mono font-bold text-indigo-900">
                        {c.final_cie !== null ? `${c.final_cie}/${c.max_cie_marks}` : 'Pending'}
                      </td>
                      <td className="px-3 py-2 text-center">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-bold',
                            isRescued
                              ? 'bg-emerald-600 text-white'
                              : isCurrentRisk
                                ? 'bg-rose-100 text-rose-800'
                                : isTop
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : 'bg-slate-100 text-slate-700'
                          )}
                        >
                          {isRescued ? 'Rescued!' : isCurrentRisk ? 'Focus Needed' : isTop ? 'Outstanding' : 'On Track'}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-indigo-200 bg-white p-4 space-y-3 shadow-xs">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Target className="h-4 w-4 text-indigo-600" />
            My Personal Semester Goals — AY {ctx.academic_year} ({ctx.term})
          </h3>
          <p className="text-[11px] text-slate-500">
            Lock your own measurable targets for this semester alongside your teachers&apos; course deliverables.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Target SGPA (0–10)</label>
            <input
              type="number"
              step="0.1"
              min={4}
              max={10}
              value={targetSgpa}
              onChange={(e) => setTargetSgpa(e.target.value)}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-bold"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Target Attendance (%)</label>
            <input
              type="number"
              min={75}
              max={100}
              value={targetAttendance}
              onChange={(e) => setTargetAttendance(e.target.value)}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-bold"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Backlogs to Clear</label>
            <input
              type="number"
              min={0}
              max={15}
              value={backlogsToClear}
              onChange={(e) => setBacklogsToClear(e.target.value)}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block font-semibold text-slate-700 mb-1">
              Stretch / Excellence Goal (NPTEL / Honors / Hackathon / Peer-Mentoring)
            </label>
            <input
              value={stretchGoal}
              onChange={(e) => setStretchGoal(e.target.value)}
              placeholder="e.g. Complete 1 NPTEL Elite certification & build AI mini-project"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block font-semibold text-slate-700 mb-1">My Personal Study Commitment</label>
            <input
              value={personalCommitment}
              onChange={(e) => setPersonalCommitment(e.target.value)}
              placeholder="e.g. Revise notes 30 mins daily & submit all lab records before deadline"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            disabled={saveGoalMutation.isPending}
            onClick={() => saveGoalMutation.mutate(undefined)}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-1.5 font-bold text-white hover:bg-indigo-700"
          >
            <Save className="h-3.5 w-3.5" /> Save My Semester Goals
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Handshake className="h-4 w-4 text-emerald-600" />
            Course Expectation–Delivery Agreements ({ctx.agreements.length})
          </h3>
          <p className="text-[11px] text-slate-500">
            Review what each faculty member committed to deliver this term, accept the charter, and share anonymous
            Mid-Sem (Week 6) &amp; Term-End (Week 13) alignment checks.
          </p>
        </div>

        {ctx.agreements.length === 0 ? (
          <p className="text-slate-500 py-4 text-center">
            No faculty Learning Charters published for your current courses yet.
          </p>
        ) : (
          <div className="space-y-3">
            {ctx.agreements.map((ag) => {
              const isAccepted = acceptedSet.has(ag.id)
              return (
                <div key={ag.id} className="rounded-lg border border-slate-200 p-3.5 space-y-2.5 bg-slate-50/50">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-indigo-900">{ag.course_code}</span>
                      <span className="ml-2 font-semibold text-slate-900">{ag.course_title}</span>
                      <p className="text-[11px] text-slate-500">
                        Faculty: {ag.faculty_name} · Sec {ag.section_name}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!isAccepted ? (
                        <button
                          type="button"
                          onClick={() => saveGoalMutation.mutate(ag.id)}
                          className="rounded-md bg-emerald-600 px-2.5 py-1 font-bold text-white hover:bg-emerald-700"
                        >
                          Accept Charter
                        </button>
                      ) : (
                        <span className="rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-[10px] font-bold">
                          ✓ Charter Accepted
                        </span>
                      )}

                      <button
                        type="button"
                        disabled={ag.has_mid_sem_submitted}
                        onClick={() => {
                          const init: Record<string, number> = {}
                          for (const d of ag.deliverables) init[d.id] = 3
                          setPulseRatings(init)
                          setSelfAccScore(3)
                          setPulseTarget({
                            agreementId: ag.id,
                            courseCode: ag.course_code,
                            phase: 'MID_SEM',
                            deliverables: ag.deliverables,
                          })
                        }}
                        className={cn(
                          'rounded-md px-2.5 py-1 font-semibold border',
                          ag.has_mid_sem_submitted
                            ? 'border-slate-200 bg-slate-100 text-slate-400'
                            : 'border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
                        )}
                      >
                        {ag.has_mid_sem_submitted ? 'Wk-6 Pulse Done' : 'Week-6 Pulse'}
                      </button>

                      <button
                        type="button"
                        disabled={ag.has_term_end_submitted}
                        onClick={() => {
                          const init: Record<string, number> = {}
                          for (const d of ag.deliverables) init[d.id] = 3
                          setPulseRatings(init)
                          setSelfAccScore(3)
                          setPulseTarget({
                            agreementId: ag.id,
                            courseCode: ag.course_code,
                            phase: 'TERM_END',
                            deliverables: ag.deliverables,
                          })
                        }}
                        className={cn(
                          'rounded-md px-2.5 py-1 font-semibold border',
                          ag.has_term_end_submitted
                            ? 'border-slate-200 bg-slate-100 text-slate-400'
                            : 'border-purple-300 bg-purple-50 text-purple-800 hover:bg-purple-100'
                        )}
                      >
                        {ag.has_term_end_submitted ? 'Term-End Done' : 'Term-End Pulse'}
                      </button>
                    </div>
                  </div>

                  <ul className="list-disc pl-5 space-y-0.5 text-[11px] text-slate-700">
                    {ag.deliverables.map((d) => (
                      <li key={d.id}>{d.text}</li>
                    ))}
                  </ul>

                  {ag.mid_sem_course_correction && (
                    <div className="rounded bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-amber-950">
                      <strong>Faculty Mid-Sem Action Taken:</strong> {ag.mid_sem_course_correction}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {ctx.exit_courses.length > 0 && (
        <div className="rounded-xl border border-emerald-200 bg-white p-4 space-y-3 shadow-xs">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Award className="h-4 w-4 text-emerald-600" />
              30-Second Course Exit Confidence Check — {ctx.active_cycle_code}
            </h3>
            <p className="text-[11px] text-slate-500">
              Rate your confidence in applying each subject&apos;s Course Outcomes. Directly powers the 20% Indirect CO
              attainment blend.
            </p>
          </div>
          <div className="divide-y divide-slate-100">
            {ctx.exit_courses.map((c) => (
              <div key={c.course_id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-bold text-indigo-900">{c.course_code}</span>
                  <span className="ml-2 text-slate-700">{c.course_title}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {[
                    { v: 1, label: '1 · Basic' },
                    { v: 2, label: '2 · Confident' },
                    { v: 3, label: '3 · Mastered' },
                  ].map((opt) => (
                    <button
                      key={opt.v}
                      type="button"
                      disabled={exitSurveyMutation.isPending}
                      onClick={() => exitSurveyMutation.mutate({ courseId: c.course_id, confidence: opt.v })}
                      className={cn(
                        'rounded-full px-2.5 py-1 text-[11px] font-bold border transition',
                        Number(c.submitted_confidence) === opt.v
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-emerald-50'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {pulseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl bg-white shadow-2xl border border-slate-200 p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-indigo-600" />
                {pulseTarget.phase === 'MID_SEM' ? 'Week-6 Mid-Sem' : 'Week-13 Term-End'} Alignment Pulse —{' '}
                {pulseTarget.courseCode}
              </h3>
              <p className="text-[11px] text-slate-500">
                Your identity is strictly anonymized from faculty. Rate how closely delivery matched the agreed charter.
              </p>
            </div>

            <div className="space-y-3">
              {pulseTarget.deliverables.map((d) => (
                <div key={d.id} className="rounded-lg border border-slate-200 p-3 space-y-2">
                  <p className="font-semibold text-slate-800">{d.text}</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {ALIGNMENT_SCALE_LABELS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setPulseRatings((prev) => ({ ...prev, [d.id]: opt.value }))}
                        className={cn(
                          'rounded border px-2 py-1.5 text-[11px] font-bold transition',
                          pulseRatings[d.id] === opt.value
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        )}
                      >
                        {opt.short}
                      </button>
                    ))}
                  </div>
                </div>
              ))}

              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 space-y-2">
                <p className="font-bold text-emerald-950">
                  Self-Accountability Check: Did I meet my own attendance &amp; study preparation commitment?
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {ALIGNMENT_SCALE_LABELS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setSelfAccScore(opt.value)}
                      className={cn(
                        'rounded border px-2 py-1.5 text-[11px] font-bold transition',
                        selfAccScore === opt.value
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-emerald-900 border-emerald-300 hover:bg-emerald-50'
                      )}
                    >
                      {opt.short}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Optional Constructive Suggestion (e.g. specific topic needing extra examples)
                </label>
                <textarea
                  rows={2}
                  value={pulseNote}
                  onChange={(e) => setPulseNote(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPulseTarget(null)}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitPulseMutation.isPending}
                onClick={() => submitPulseMutation.mutate()}
                className="rounded bg-indigo-600 px-4 py-1.5 font-bold text-white hover:bg-indigo-700"
              >
                {submitPulseMutation.isPending ? 'Submitting...' : 'Submit Anonymous Alignment Pulse'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
