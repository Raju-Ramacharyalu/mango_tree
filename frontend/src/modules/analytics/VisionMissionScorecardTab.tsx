import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Edit3,
  Printer,
  Save,
  TrendingUp,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import type { ExamCycle } from '@/types/exams'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
} from '@/modules/exams/printBranding'
import { cn } from '@/utils/cn'
import { classifyMissionBand, computeMissionAttainmentIndex, type MissionPillarScore } from './growthHelpers'

interface VisionMissionScorecardData {
  vision_statement: string
  mission_statements: string[]
  academic_year: string
  term: string
  pillars: MissionPillarScore[]
  edas_growth_courses: Array<{
    course_code: string
    section_name: string
    program_code: string
    mid_sem_edas_pct: number | null
    term_end_edas_pct: number | null
    growth_delta: number | null
    mid_sem_course_correction: string | null
    responses_count: number
  }>
}

interface Props {
  institutionId: string
  institutionName: string
  cycle: ExamCycle | null
  canEditVision: boolean
}

export function VisionMissionScorecardTab({ institutionId, institutionName, cycle, canEditVision }: Props) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [visionDraft, setVisionDraft] = useState('')
  const [missionsDraft, setMissionsDraft] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const { data, isLoading } = useQuery<VisionMissionScorecardData>({
    queryKey: ['vision_mission_scorecard', institutionId, cycle?.id ?? null],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data: res, error } = await supabase.rpc('compute_vision_mission_scorecard', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle?.id ?? null,
      })
      if (error) throw error
      return res as VisionMissionScorecardData
    },
  })

  useEffect(() => {
    if (!data) return
    setVisionDraft(data.vision_statement ?? '')
    setMissionsDraft((data.mission_statements ?? []).join('\n'))
  }, [data])

  const saveVisionMutation = useMutation({
    mutationFn: async () => {
      const lines = missionsDraft
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
      const { error } = await supabase.from('institution_vision_mission').upsert(
        {
          institution_id: institutionId,
          vision_statement: visionDraft.trim(),
          mission_statements: lines,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'institution_id' }
      )
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setEditing(false)
      setNotice('Updated institutional Vision & Mission statements.')
      queryClient.invalidateQueries({ queryKey: ['vision_mission_scorecard', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save Vision & Mission'),
  })

  const pillars = data?.pillars ?? []
  const missionIndex = computeMissionAttainmentIndex(pillars)
  const band = classifyMissionBand(missionIndex)

  const handlePrintPdf = async () => {
    if (!data) return
    const branding = await fetchInstitutionBranding(institutionId, institutionName)
    const rowsHtml = pillars
      .map(
        (p) => `
        <tr>
          <td><strong>${escapeHtml(p.title)}</strong></td>
          <td style="text-align:center">${p.weight}%</td>
          <td style="text-align:center;font-weight:800">${p.score_pct}%</td>
          <td>${escapeHtml(p.evidence)}</td>
        </tr>`
      )
      .join('')

    openBrandedPrintWindow({
      title: `Vision_Mission_Scorecard_${cycle?.code ?? data.academic_year}`,
      landscape: false,
      branding,
      bodyHtml: `
        ${renderBrandedHeaderHtml(
          branding,
          'QUANTIFIABLE INSTITUTIONAL VISION & MISSION SCORECARD',
          `AY ${data.academic_year} (${data.term}) ${cycle ? `· Cycle: ${cycle.code}` : ''} · Overall Index: ${missionIndex}% (${band.label})`
        )}
        <div style="margin:14px 0;padding:12px;border:1px solid #c7d2fe;border-radius:10px;background:#eef2ff">
          <div style="font-size:11px;font-weight:800;color:#312e81;text-transform:uppercase">Institutional Vision</div>
          <div style="font-size:12px;color:#1e1b4b;margin-top:4px">${escapeHtml(data.vision_statement)}</div>
          <div style="font-size:11px;font-weight:800;color:#312e81;text-transform:uppercase;margin-top:10px">Mission Pillars</div>
          <ul style="margin:4px 0 0 18px;font-size:11px;color:#1e293b">
            ${(data.mission_statements ?? []).map((m) => `<li>${escapeHtml(m)}</li>`).join('')}
          </ul>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:11px;margin-top:12px">
          <thead>
            <tr style="background:#f1f5f9">
              <th style="border:1px solid #cbd5e1;padding:6px;text-align:left">Quantifiable Mission Pillar</th>
              <th style="border:1px solid #cbd5e1;padding:6px;width:65px">Weight</th>
              <th style="border:1px solid #cbd5e1;padding:6px;width:75px">Score</th>
              <th style="border:1px solid #cbd5e1;padding:6px;text-align:left">Live Evidence Basis</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `,
    })
  }

  if (isLoading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Computing quantifiable Vision &amp; Mission attainment index...
      </div>
    )
  }

  if (!data) return null

  return (
    <div className="space-y-4 text-xs">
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

      <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-950 via-slate-900 to-indigo-950 p-5 text-white shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <p className="text-[11px] font-bold uppercase tracking-widest text-indigo-300 flex items-center gap-1.5">
              <Compass className="h-4 w-4 text-emerald-400" />
              Institutional Vision &amp; Mission Attainment Index — AY {data.academic_year} ({data.term})
            </p>
            <h2 className="text-lg font-extrabold leading-snug">{data.vision_statement}</h2>
            <ul className="list-disc pl-5 text-xs text-indigo-100/90 space-y-0.5 pt-1">
              {(data.mission_statements ?? []).map((m, idx) => (
                <li key={idx}>{m}</li>
              ))}
            </ul>
          </div>

          <div className="rounded-2xl bg-white/10 backdrop-blur border border-white/15 px-5 py-3.5 text-center min-w-[180px]">
            <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-200">Mission Index</p>
            <p className="text-4xl font-black text-emerald-300 font-mono mt-0.5">{missionIndex}%</p>
            <span className={cn('inline-block mt-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold', band.cls)}>
              {band.label}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-white/10">
          {canEditVision && (
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md bg-white/15 px-3 py-1.5 font-semibold text-white hover:bg-white/25"
            >
              <Edit3 className="h-3.5 w-3.5" /> Edit Vision &amp; Mission
            </button>
          )}
          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-3.5 py-1.5 font-bold text-slate-950 hover:bg-emerald-400"
          >
            <Printer className="h-3.5 w-3.5" /> Print IQAC Scorecard PDF
          </button>
        </div>
      </div>

      {editing && canEditVision && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
          <div>
            <label className="block font-bold text-slate-800 mb-1">Institutional Vision Statement</label>
            <textarea
              rows={2}
              value={visionDraft}
              onChange={(e) => setVisionDraft(e.target.value)}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-800 mb-1">Mission Statements (One per line)</label>
            <textarea
              rows={4}
              value={missionsDraft}
              onChange={(e) => setMissionsDraft(e.target.value)}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded border border-slate-300 bg-white px-3 py-1.5"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saveVisionMutation.isPending}
              onClick={() => saveVisionMutation.mutate()}
              className="inline-flex items-center gap-1 rounded bg-indigo-600 px-4 py-1.5 font-bold text-white hover:bg-indigo-700"
            >
              <Save className="h-3.5 w-3.5" /> Save Statements
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
        {pillars.map((p) => (
          <div key={p.key} className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2 shadow-xs">
            <div className="flex items-center justify-between gap-1">
              <span className="font-bold text-slate-900 leading-tight">{p.title}</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">
                Wt {p.weight}%
              </span>
            </div>
            <p className="text-2xl font-black font-mono text-indigo-900">{p.score_pct}%</p>
            <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={cn(
                  'h-full rounded-full',
                  p.score_pct >= 75 ? 'bg-emerald-500' : p.score_pct >= 50 ? 'bg-amber-500' : 'bg-rose-500'
                )}
                style={{ width: `${Math.min(100, p.score_pct)}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-500 leading-snug">{p.evidence}</p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
          <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
            <TrendingUp className="h-4 w-4 text-indigo-600" />
            Expectation–Delivery Alignment Growth (Week 6 → Week 13)
          </h3>
          <p className="text-[11px] text-slate-500">
            Measures responsiveness and mid-semester course correction impact — never punitive faculty rankings.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2.5">Course &amp; Section</th>
                <th className="px-3 py-2.5 text-center">Responses</th>
                <th className="px-3 py-2.5 text-center">Week-6 EDAS</th>
                <th className="px-3 py-2.5 text-center">Week-13 EDAS</th>
                <th className="px-3 py-2.5 text-center">Growth (Δ)</th>
                <th className="px-4 py-2.5">Logged Course Correction</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.edas_growth_courses.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No Expectation–Delivery charters published yet. Faculty can publish Week-1 charters inside Faculty
                    Portal → Learning Charters &amp; Alignment.
                  </td>
                </tr>
              ) : (
                data.edas_growth_courses.map((c, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <span className="font-mono font-bold text-indigo-900">{c.course_code}</span>
                      <span className="ml-2 text-slate-600">
                        {c.program_code} · Sec {c.section_name}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono">{c.responses_count}</td>
                    <td className="px-3 py-2.5 text-center font-mono">
                      {c.mid_sem_edas_pct != null ? `${c.mid_sem_edas_pct}%` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono font-bold text-emerald-700">
                      {c.term_end_edas_pct != null ? `${c.term_end_edas_pct}%` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono font-extrabold">
                      {c.growth_delta != null ? (
                        <span className={c.growth_delta >= 0 ? 'text-emerald-700' : 'text-amber-700'}>
                          {c.growth_delta >= 0 ? `+${c.growth_delta}%` : `${c.growth_delta}%`}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {c.mid_sem_course_correction || <span className="text-slate-400">—</span>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
