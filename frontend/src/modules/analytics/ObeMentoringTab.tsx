import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Award,
  BarChart3,
  CheckCircle2,
  Download,
  HeartHandshake,
  Printer,
  Settings,
  Sparkles,
  Target,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import type { ExamCycle } from '@/types/exams'
import { cn } from '@/utils/cn'
import { classifyCieSeeVariance, DEFAULT_OBE_CONFIG, type ObeThresholdConfig, type StudentRiskBand } from './obeHelpers'
import { printExcellenceCertificatePdf } from '@/modules/academics/obeCalendarPrint'

interface CourseObeRow {
  course_id: string
  course_code: string
  course_title: string
  program_code: string
  student_count: number
  pass_count: number
  pass_pct: number
  avg_cie_pct: number | null
  avg_see_pct: number | null
  cie_target_pct: number
  see_target_pct: number
  cie_level: number
  see_level: number
  direct_level: number
  indirect_level: number | null
  final_level: number
  mapped_co_count: number
}

interface PoRollupRow {
  outcome_code: string
  attained_level: number
  attainment_pct: number
  mapped_cos: number
}

interface ObeAnalyticsPayload {
  config: ObeThresholdConfig
  courses: CourseObeRow[]
  po_rollup: PoRollupRow[]
}

interface StratifiedStudentRow {
  student_id: string
  usn: string
  full_name: string
  program_code: string
  enrollment_status: string
  avg_cie_pct: number | null
  ia1_avg_pct?: number | null
  ia2_avg_pct?: number | null
  ia_lift_delta?: number | null
  rescued_from_ia1?: boolean
  sgpa: number | null
  failed_courses: number
  open_backlogs: number
  attendance_pct: number | null
  risk_band: StudentRiskBand
  trigger_reasons: string[]
  failed_course_codes: string[]
  plan_id: string | null
  plan_status: string | null
  mentor_name: string | null
  action_plan: string | null
  baseline_score: number | null
  post_score: number | null
  lift_delta: number | null
  remedial_sessions_attended: number
}

interface StratificationPayload {
  students: StratifiedStudentRow[]
  summary: {
    total: number
    priority_support: number
    core_progression: number
    outstanding: number
    active_plans: number
    improved_count: number
    ia1_at_risk_count?: number
    ia2_rescued_count?: number
    rescue_rate_pct?: number | null
    mean_class_lift?: number | null
  }
}

interface Props {
  institutionId: string
  institutionName: string
  cycle: ExamCycle | null
  canManage: boolean
}

export function ObeMentoringTab({ institutionId, institutionName, cycle, canManage }: Props) {
  const queryClient = useQueryClient()
  const [subView, setSubView] = useState<'COPO' | 'UPLIFT' | 'EXCELLENCE'>('COPO')
  const [programFilter, setProgramFilter] = useState<string>('ALL')
  const [showConfig, setShowConfig] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [cfgDraft, setCfgDraft] = useState<ObeThresholdConfig>(DEFAULT_OBE_CONFIG)
  const [editingStudent, setEditingStudent] = useState<StratifiedStudentRow | null>(null)
  const [mentorName, setMentorName] = useState('')
  const [actionPlan, setActionPlan] = useState('')
  const [postScore, setPostScore] = useState('')
  const [remedialSessions, setRemedialSessions] = useState('0')
  const [planStatus, setPlanStatus] = useState('IN_PROGRESS')

  const { data: programs = [] } = useQuery<Array<{ id: string; code: string; name: string }>>({
    queryKey: ['obe_programs', institutionId],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('programs')
        .select('id, code, name')
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .eq('is_active', true)
        .order('code')
      if (error) throw error
      return data ?? []
    },
  })

  const { data: obeData, isLoading: loadingObe } = useQuery<ObeAnalyticsPayload>({
    queryKey: ['cycle_obe_copo_analytics', institutionId, cycle?.id, programFilter],
    enabled: Boolean(institutionId && cycle?.id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('compute_cycle_obe_copo_analytics', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle!.id,
        p_program_id: programFilter === 'ALL' ? null : programFilter,
      })
      if (error) throw error
      const res = data as ObeAnalyticsPayload
      if (res?.config) setCfgDraft(res.config)
      return res
    },
  })

  const { data: stratData, isLoading: loadingStrat } = useQuery<StratificationPayload>({
    queryKey: ['cycle_student_stratification', institutionId, cycle?.id, programFilter],
    enabled: Boolean(institutionId && cycle?.id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_student_stratification_for_cycle', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle!.id,
        p_program_id: programFilter === 'ALL' ? null : programFilter,
      })
      if (error) throw error
      return data as StratificationPayload
    },
  })

  const saveConfigMutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('obe_attainment_configs').upsert(
        {
          institution_id: institutionId,
          ...cfgDraft,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'institution_id' }
      )
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setShowConfig(false)
      setNotice('Saved institutional OBE CO-PO attainment thresholds and recalculated cycle scores.')
      queryClient.invalidateQueries({ queryKey: ['cycle_obe_copo_analytics', institutionId, cycle?.id] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save thresholds'),
  })

  const savePlanMutation = useMutation({
    mutationFn: async () => {
      if (!editingStudent || !cycle) return
      const baseline = editingStudent.avg_cie_pct ?? (editingStudent.sgpa ? editingStudent.sgpa * 10 : 0)
      const { error } = await supabase.from('student_intervention_plans').upsert(
        {
          institution_id: institutionId,
          exam_cycle_id: cycle.id,
          student_id: editingStudent.student_id,
          usn: editingStudent.usn,
          student_name: editingStudent.full_name,
          program_code: editingStudent.program_code,
          plan_type: editingStudent.risk_band === 'OUTSTANDING' ? 'EXCELLENCE_TRACK' : 'REMEDIAL_SUPPORT',
          risk_band: editingStudent.risk_band,
          trigger_reasons: editingStudent.trigger_reasons,
          target_courses: editingStudent.failed_course_codes,
          mentor_name: mentorName.trim() || null,
          action_plan: actionPlan.trim() || null,
          baseline_score: Number(baseline.toFixed(2)),
          post_score: postScore.trim() !== '' ? Number(postScore) : null,
          remedial_sessions_attended: Math.max(0, Number(remedialSessions) || 0),
          status: planStatus,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'institution_id,exam_cycle_id,student_id' }
      )
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setEditingStudent(null)
      setNotice('Saved student mentoring / uplift plan.')
      queryClient.invalidateQueries({ queryKey: ['cycle_student_stratification', institutionId, cycle?.id] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save mentoring plan'),
  })

  const openPlanEditor = (s: StratifiedStudentRow) => {
    setEditingStudent(s)
    setMentorName(s.mentor_name ?? '')
    setActionPlan(
      s.action_plan ??
        (s.risk_band === 'OUTSTANDING'
          ? 'Enroll in Honors/NPTEL stretch track & pair as Peer Mentor for Priority Support batch.'
          : `CO-targeted remedial tutorials for ${s.failed_course_codes.join(', ') || 'weak subjects'} + weekly mentor check-in.`)
    )
    setPostScore(s.post_score != null ? String(s.post_score) : '')
    setRemedialSessions(String(s.remedial_sessions_attended ?? 0))
    setPlanStatus(s.plan_status ?? (s.risk_band === 'OUTSTANDING' ? 'RECOGNIZED' : 'IN_PROGRESS'))
  }

  const priorityStudents = useMemo(
    () => (stratData?.students ?? []).filter((s) => s.risk_band === 'PRIORITY_SUPPORT'),
    [stratData]
  )
  const outstandingStudents = useMemo(
    () => (stratData?.students ?? []).filter((s) => s.risk_band === 'OUTSTANDING'),
    [stratData]
  )

  const exportCopoCsv = () => {
    if (!obeData || !cycle) return
    const header =
      'Course_Code,Course_Title,Program,Students,Pass_Pct,Avg_CIE_Pct,Avg_SEE_Pct,CIE_SEE_Delta,CIE_Level,SEE_Level,Direct_CO_Level,Indirect_CO_Level,Final_CO_Level'
    const rows = obeData.courses.map((c) => {
      const v = classifyCieSeeVariance(c.avg_cie_pct, c.avg_see_pct)
      return [
        `"${c.course_code}"`,
        `"${c.course_title.replace(/"/g, '""')}"`,
        `"${c.program_code}"`,
        c.student_count,
        c.pass_pct,
        c.avg_cie_pct ?? '',
        c.avg_see_pct ?? '',
        v.delta,
        c.cie_level,
        c.see_level,
        c.direct_level,
        c.indirect_level ?? '',
        c.final_level,
      ].join(',')
    })
    const csv = '\uFEFF' + [header, ...rows].join('\r\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `OBE_COPO_Attainment_${cycle.code}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!cycle) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Select an Exam Cycle above to compute CO–PO–PSO attainment, CIE–SEE variance diagnostics, and student uplift
        lists.
      </div>
    )
  }

  const courses = obeData?.courses ?? []
  const poRollup = obeData?.po_rollup ?? []
  const inflatedCount = courses.filter((c) => classifyCieSeeVariance(c.avg_cie_pct, c.avg_see_pct).label === 'CIE_INFLATED').length

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'COPO', label: 'CO–PO–PSO & Rigor Analytics', icon: Target },
              {
                id: 'UPLIFT',
                label: `Weak Student Uplift (${stratData?.summary.priority_support ?? 0})`,
                icon: HeartHandshake,
              },
              {
                id: 'EXCELLENCE',
                label: `Outstanding Performers (${stratData?.summary.outstanding ?? 0})`,
                icon: Award,
              },
            ] as const
          ).map((t) => {
            const Icon = t.icon
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubView(t.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold border transition',
                  subView === t.id
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                )}
              >
                <Icon className="h-3.5 w-3.5" /> {t.label}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={programFilter}
            onChange={(e) => setProgramFilter(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-medium"
          >
            <option value="ALL">All Programs</option>
            {programs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name}
              </option>
            ))}
          </select>
          {subView === 'COPO' && courses.length > 0 && (
            <button
              type="button"
              onClick={exportCopoCsv}
              className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <Download className="h-3.5 w-3.5" /> Export CO–PO CSV
            </button>
          )}
          {canManage && subView === 'COPO' && (
            <button
              type="button"
              onClick={() => setShowConfig((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Settings className="h-3.5 w-3.5" /> NBA Thresholds
            </button>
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

      {showConfig && canManage && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
          <p className="font-bold text-indigo-950">Configure Institutional OBE / NBA CO–PO Formula Thresholds</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Student Target Marks (%)</label>
              <input
                type="number"
                value={cfgDraft.target_marks_pct}
                onChange={(e) => setCfgDraft({ ...cfgDraft, target_marks_pct: Number(e.target.value) || 60 })}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Level 1 / 2 / 3 Cutoffs (%)</label>
              <div className="flex gap-1">
                <input
                  type="number"
                  value={cfgDraft.level1_pct}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, level1_pct: Number(e.target.value) || 50 })}
                  className="w-1/3 rounded border border-slate-300 bg-white px-1.5 py-1.5"
                />
                <input
                  type="number"
                  value={cfgDraft.level2_pct}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, level2_pct: Number(e.target.value) || 60 })}
                  className="w-1/3 rounded border border-slate-300 bg-white px-1.5 py-1.5"
                />
                <input
                  type="number"
                  value={cfgDraft.level3_pct}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, level3_pct: Number(e.target.value) || 70 })}
                  className="w-1/3 rounded border border-slate-300 bg-white px-1.5 py-1.5"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">CIE / SEE Weight (Sum = 1.0)</label>
              <div className="flex gap-1">
                <input
                  type="number"
                  step="0.05"
                  value={cfgDraft.cie_weight}
                  onChange={(e) => {
                    const cw = Math.min(1, Math.max(0, Number(e.target.value) || 0))
                    setCfgDraft({ ...cfgDraft, cie_weight: cw, see_weight: Number((1 - cw).toFixed(2)) })
                  }}
                  className="w-1/2 rounded border border-slate-300 bg-white px-2 py-1.5"
                />
                <input
                  type="number"
                  step="0.05"
                  value={cfgDraft.see_weight}
                  readOnly
                  className="w-1/2 rounded border border-slate-200 bg-slate-100 px-2 py-1.5"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Direct / Indirect Weight</label>
              <div className="flex gap-1">
                <input
                  type="number"
                  step="0.05"
                  value={cfgDraft.direct_weight}
                  onChange={(e) => {
                    const dw = Math.min(1, Math.max(0, Number(e.target.value) || 0))
                    setCfgDraft({ ...cfgDraft, direct_weight: dw, indirect_weight: Number((1 - dw).toFixed(2)) })
                  }}
                  className="w-1/2 rounded border border-slate-300 bg-white px-2 py-1.5"
                />
                <input
                  type="number"
                  step="0.05"
                  value={cfgDraft.indirect_weight}
                  readOnly
                  className="w-1/2 rounded border border-slate-200 bg-slate-100 px-2 py-1.5"
                />
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowConfig(false)}
              className="rounded border border-slate-300 bg-white px-3 py-1.5"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saveConfigMutation.isPending}
              onClick={() => saveConfigMutation.mutate()}
              className="rounded bg-indigo-600 px-3.5 py-1.5 font-bold text-white hover:bg-indigo-700"
            >
              Save &amp; Recalculate
            </button>
          </div>
        </div>
      )}

      {subView === 'COPO' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <p className="text-slate-500">Evaluated Courses</p>
              <p className="text-xl font-bold text-slate-900 mt-0.5">{courses.length}</p>
              <p className="text-[10px] text-slate-500">Cycle {cycle.code}</p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3.5">
              <p className="text-emerald-800">Avg Final CO Level</p>
              <p className="text-xl font-bold text-emerald-900 mt-0.5">
                {courses.length > 0
                  ? `${(courses.reduce((s, c) => s + Number(c.final_level || 0), 0) / courses.length).toFixed(2)} / 3.00`
                  : '—'}
              </p>
              <p className="text-[10px] text-emerald-700">
                Target ≥ {obeData?.config.target_marks_pct ?? 60}% marks
              </p>
            </div>
            <div className="rounded-lg border border-rose-200 bg-rose-50/40 p-3.5">
              <p className="text-rose-800">CIE–SEE Variance Flags</p>
              <p className="text-xl font-bold text-rose-900 mt-0.5">{inflatedCount}</p>
              <p className="text-[10px] text-rose-700">Courses with CIE ≥ 22% above SEE</p>
            </div>
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3.5">
              <p className="text-indigo-800">PO / PSOs Computed</p>
              <p className="text-xl font-bold text-indigo-950 mt-0.5">{poRollup.length}</p>
              <p className="text-[10px] text-indigo-700">From BOS CO–PO correlation matrix</p>
            </div>
          </div>

          {poRollup.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                <BarChart3 className="h-4 w-4 text-indigo-600" />
                Program Outcome (PO1–PO12) &amp; PSO Attainment Summary
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                {poRollup.map((po) => (
                  <div key={po.outcome_code} className="rounded-lg border border-slate-200 p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-indigo-900">{po.outcome_code}</span>
                      <span className="font-mono font-extrabold text-slate-900">
                        {Number(po.attained_level).toFixed(2)}/3
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={cn(
                          'h-full rounded-full',
                          po.attainment_pct >= 70
                            ? 'bg-emerald-500'
                            : po.attainment_pct >= 50
                              ? 'bg-amber-500'
                              : 'bg-rose-500'
                        )}
                        style={{ width: `${Math.min(100, po.attainment_pct)}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-slate-500">
                      {po.attainment_pct}% · {po.mapped_cos} CO links
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3.5 py-2.5">Course</th>
                    <th className="px-3 py-2.5 text-center">Students</th>
                    <th className="px-3 py-2.5 text-center">Pass %</th>
                    <th className="px-3 py-2.5 text-center">Avg CIE %</th>
                    <th className="px-3 py-2.5 text-center">Avg SEE %</th>
                    <th className="px-3 py-2.5 text-center">CIE–SEE Rigor</th>
                    <th className="px-3 py-2.5 text-center">Direct (CIE/SEE)</th>
                    <th className="px-3 py-2.5 text-center">Final CO Level</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingObe ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        Computing CO–PO attainment...
                      </td>
                    </tr>
                  ) : courses.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        No published course results found for <strong>{cycle.code}</strong> yet.
                      </td>
                    </tr>
                  ) : (
                    courses.map((c) => {
                      const v = classifyCieSeeVariance(c.avg_cie_pct, c.avg_see_pct)
                      return (
                        <tr key={`${c.course_id}-${c.program_code}`} className="hover:bg-slate-50">
                          <td className="px-3.5 py-2.5">
                            <span className="font-mono font-bold text-indigo-900">{c.course_code}</span>
                            <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.2 text-[10px] font-bold text-slate-700">
                              {c.program_code}
                            </span>
                            <p className="text-[11px] text-slate-600 truncate max-w-xs">{c.course_title}</p>
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono">{c.student_count}</td>
                          <td className="px-3 py-2.5 text-center font-mono font-bold">{c.pass_pct}%</td>
                          <td className="px-3 py-2.5 text-center font-mono">
                            {c.avg_cie_pct !== null ? `${c.avg_cie_pct}%` : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono">
                            {c.avg_see_pct !== null ? `${c.avg_see_pct}%` : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', v.cls)}>
                              {v.label === 'CIE_INFLATED' ? `+${v.delta}% Gap` : v.label === 'SEE_HIGHER' ? `${v.delta}%` : 'Balanced'}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono text-slate-600">
                            {c.direct_level} <span className="text-[10px]">({c.cie_level}/{c.see_level})</span>
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <span
                              className={cn(
                                'rounded-full px-2.5 py-0.5 font-mono font-extrabold',
                                c.final_level >= 2.2
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : c.final_level >= 1.5
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-rose-100 text-rose-900'
                              )}
                            >
                              {Number(c.final_level).toFixed(2)}
                            </span>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subView === 'UPLIFT' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3 bg-orange-50/60 border-b border-orange-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-orange-950">
                Priority Support &amp; Remedial Uplift Desk ({priorityStudents.length} Students)
              </h3>
              <p className="text-[11px] text-orange-800">
                Auto-flagged from Low CIE (&lt;45%), Attendance (&lt;75%), Cycle Failures, or ≥2 Active Backlogs. Log
                mentors, CO-targeted remedial sessions, and track Post-Remedial Lift (Δ).
              </p>
            </div>
            <span className="rounded-full bg-white border border-orange-200 px-3 py-1 font-bold text-orange-900">
              Active Plans: {stratData?.summary.active_plans ?? 0} · Improved: {stratData?.summary.improved_count ?? 0}{stratData?.summary.rescue_rate_pct != null ? ` · IA1→IA2 Rescue: ${stratData.summary.rescue_rate_pct}%` : ''}{stratData?.summary.mean_class_lift != null ? ` (Lift Δ ${stratData.summary.mean_class_lift >= 0 ? '+' : ''}${stratData.summary.mean_class_lift})` : ''}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Student &amp; Program</th>
                  <th className="px-3 py-2.5">Risk Triggers</th>
                  <th className="px-3 py-2.5 text-center">CIE / Att / SGPA</th>
                  <th className="px-3 py-2.5">Mentor &amp; Uplift Plan</th>
                  <th className="px-3 py-2.5 text-center">Lift (Δ)</th>
                  {canManage && <th className="px-4 py-2.5 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingStrat ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      Analyzing student health index...
                    </td>
                  </tr>
                ) : priorityStudents.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-emerald-700 font-semibold">
                      No priority-support students flagged in {cycle.code}.
                    </td>
                  </tr>
                ) : (
                  priorityStudents.slice(0, 150).map((s) => (
                    <tr key={s.student_id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <p className="font-mono font-bold text-indigo-900">{s.usn}</p>
                        <p className="font-semibold text-slate-900">{s.full_name}</p>
                        <p className="text-[10px] text-slate-500">
                          {s.program_code} · {s.enrollment_status}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {s.trigger_reasons.map((r, i) => (
                            <span
                              key={i}
                              className="rounded bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800"
                            >
                              {r}
                            </span>
                          ))}
                        </div>
                        {s.failed_course_codes.length > 0 && (
                          <p className="text-[10px] font-mono text-slate-500 mt-1">
                            Focus: {s.failed_course_codes.join(', ')}
                          </p>
                        )}
                        {(s.open_backlogs >= 3 || s.failed_courses >= 3) && (
                          <span className="inline-block mt-1 rounded-full bg-red-100 border border-red-300 px-2 py-0.5 text-[9px] font-extrabold text-red-900">
                            Vertical Progression Risk ({Math.max(s.open_backlogs, s.failed_courses)} Backlogs · Check Credit Cap)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono text-[11px]">
                        {s.ia1_avg_pct != null ? (
                          <>
                            IA1: {s.ia1_avg_pct}%{s.ia2_avg_pct != null ? ` → IA2: ${s.ia2_avg_pct}%` : ''}
                          </>
                        ) : (
                          <>CIE: {s.avg_cie_pct !== null ? `${s.avg_cie_pct}%` : '—'}</>
                        )}
                        <br />
                        Att: {s.attendance_pct !== null ? `${s.attendance_pct}%` : '—'} · SGPA:{' '}
                        {s.sgpa !== null ? s.sgpa.toFixed(2) : '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        {s.plan_id ? (
                          <>
                            <p className="font-semibold text-slate-800">
                              Mentor: {s.mentor_name || 'Assigned'} ({s.remedial_sessions_attended} sessions)
                            </p>
                            <p className="text-[10px] text-slate-500 truncate max-w-xs">{s.action_plan}</p>
                          </>
                        ) : (
                          <span className="text-slate-400">No mentoring plan logged yet</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono font-bold">
                        {s.lift_delta !== null ? (
                          <span className={s.lift_delta >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                            {s.lift_delta >= 0 ? `+${s.lift_delta}` : s.lift_delta}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      {canManage && (
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => openPlanEditor(s)}
                            className="rounded bg-indigo-50 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                          >
                            {s.plan_id ? 'Update Plan' : 'Assign Mentor'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subView === 'EXCELLENCE' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3 bg-emerald-50/60 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-emerald-950 flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-emerald-600" />
                Outstanding Performers &amp; Fast-Track Honors ({outstandingStudents.length} Students)
              </h3>
              <p className="text-[11px] text-emerald-800">
                Students achieving SGPA ≥ 8.5 (or CIE ≥ 82%) with zero backlogs and strong attendance. Nominate for
                Peer-Mentoring, Honors/NPTEL tracks, and print Principal&apos;s Commendation Certificates.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Student &amp; Program</th>
                  <th className="px-3 py-2.5">Excellence Highlights</th>
                  <th className="px-3 py-2.5">Fast-Track / Peer-Mentor Role</th>
                  <th className="px-4 py-2.5 text-right">Recognition Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {outstandingStudents.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                      No students meet the Outstanding threshold in {cycle.code} yet.
                    </td>
                  </tr>
                ) : (
                  outstandingStudents.slice(0, 150).map((s) => (
                    <tr key={s.student_id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <p className="font-mono font-bold text-indigo-900">{s.usn}</p>
                        <p className="font-semibold text-slate-900">{s.full_name}</p>
                        <p className="text-[10px] text-slate-500">{s.program_code}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {s.trigger_reasons.map((r, i) => (
                            <span
                              key={i}
                              className="rounded-full bg-emerald-100 text-emerald-900 px-2 py-0.5 text-[10px] font-bold"
                            >
                              {r}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">
                        {s.action_plan ? (
                          <span className="font-medium text-emerald-800">{s.action_plan}</span>
                        ) : (
                          <span className="text-slate-400">Eligible for Peer-Mentor / Honors track</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openPlanEditor(s)}
                            className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            Assign Stretch Track
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            printExcellenceCertificatePdf({
                              institutionId,
                              institutionName,
                              cycleCode: cycle.code,
                              studentName: s.full_name,
                              usn: s.usn,
                              programCode: s.program_code,
                              sgpa: s.sgpa,
                              avgCiePct: s.avg_cie_pct,
                              attendancePct: s.attendance_pct,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700"
                        >
                          <Printer className="h-3.5 w-3.5" /> Certificate
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white shadow-2xl border border-slate-200 p-5 space-y-3.5">
            <h3 className="text-sm font-bold text-slate-900">
              {editingStudent.risk_band === 'OUTSTANDING'
                ? `Excellence & Peer-Mentor Track — ${editingStudent.full_name}`
                : `CO-Targeted Remedial & Mentoring Plan — ${editingStudent.full_name}`}
            </h3>
            <p className="text-[11px] text-slate-500">
              USN: <strong className="font-mono">{editingStudent.usn}</strong> · {editingStudent.program_code}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Faculty Mentor Name</label>
                <input
                  value={mentorName}
                  onChange={(e) => setMentorName(e.target.value)}
                  placeholder="e.g. Prof. S. Kulkarni"
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Plan Status</label>
                <select
                  value={planStatus}
                  onChange={(e) => setPlanStatus(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  <option value="OPEN">Open</option>
                  <option value="IN_PROGRESS">In Progress</option>
                  <option value="IMPROVED">Improved (Pass / Lift Achieved)</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="RECOGNIZED">Recognized / Commended</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Remedial / Stretch Sessions</label>
                <input
                  type="number"
                  min={0}
                  value={remedialSessions}
                  onChange={(e) => setRemedialSessions(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Post-Intervention Score (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={postScore}
                  onChange={(e) => setPostScore(e.target.value)}
                  placeholder="Enter after IA-2 / SEE"
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Action Plan / Stretch Goal</label>
                <textarea
                  rows={3}
                  value={actionPlan}
                  onChange={(e) => setActionPlan(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingStudent(null)}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savePlanMutation.isPending}
                onClick={() => savePlanMutation.mutate()}
                className="rounded bg-indigo-600 px-4 py-1.5 font-bold text-white hover:bg-indigo-700"
              >
                {savePlanMutation.isPending ? 'Saving...' : 'Save Plan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
