import { AlertTriangle, Download, Printer } from 'lucide-react'
import type { StudentPortalSnapshot } from '@/types/operations'
import { cn } from '@/utils/cn'
import { isNonCreditGrade, type SemesterResultGroup } from './types'

interface Props {
  resultMode: 'CONSOLIDATED' | 'CYCLE'
  onResultModeChange: (m: 'CONSOLIDATED' | 'CYCLE') => void
  snapshot: StudentPortalSnapshot
  semesterGroups: SemesterResultGroup[]
  selectedCycleId: string
  onSelectCycleId: (id: string) => void
  onPrintConsolidated: () => void
  onPrintCycleStatement: () => void
}

export function StudentResultsPanel({
  resultMode,
  onResultModeChange,
  snapshot,
  semesterGroups,
  selectedCycleId,
  onSelectCycleId,
  onPrintConsolidated,
  onPrintCycleStatement,
}: Props) {
  const publishedCycles = snapshot.published_cycles ?? []
  const courseResults = snapshot.course_results ?? []
  const consolidatedSummary = snapshot.consolidated_summary

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-amber-50/80 border border-amber-200 p-1 text-xs">
        <button
          type="button"
          onClick={() => onResultModeChange('CONSOLIDATED')}
          className={cn(
            'rounded-lg py-1.5 font-bold transition',
            resultMode === 'CONSOLIDATED' ? 'bg-amber-500 text-white shadow-xs' : 'text-amber-900'
          )}
        >
          Live Results (By Sem)
        </button>
        <button
          type="button"
          onClick={() => onResultModeChange('CYCLE')}
          className={cn(
            'rounded-lg py-1.5 font-bold transition',
            resultMode === 'CYCLE' ? 'bg-amber-500 text-white shadow-xs' : 'text-amber-900'
          )}
        >
          Cycle Statements ({publishedCycles.length})
        </button>
      </div>

      {resultMode === 'CONSOLIDATED' ? (
        semesterGroups.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center text-xs text-slate-500">
            No published results available for this student yet.
          </div>
        ) : (
          <div className="space-y-3">
            {consolidatedSummary && (
              <div className="rounded-2xl bg-white border border-amber-200 p-3 space-y-2.5 shadow-xs">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-amber-50/70 p-2">
                    <p className="text-[10px] font-bold uppercase text-amber-700">CGPA</p>
                    <p className="text-lg font-extrabold text-slate-900">
                      {Number(consolidatedSummary.cgpa).toFixed(2)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-emerald-50/70 p-2">
                    <p className="text-[10px] font-bold uppercase text-emerald-700">Credits</p>
                    <p className="text-lg font-extrabold text-emerald-900">
                      {consolidatedSummary.credits_earned}/{consolidatedSummary.credits_attempted}
                    </p>
                  </div>
                  <div
                    className={cn(
                      'rounded-xl p-2',
                      consolidatedSummary.active_backlogs > 0 ? 'bg-red-50' : 'bg-emerald-50/70'
                    )}
                  >
                    <p className="text-[10px] font-bold uppercase text-slate-500">Backlogs</p>
                    <p
                      className={cn(
                        'text-lg font-extrabold',
                        consolidatedSummary.active_backlogs > 0 ? 'text-red-600' : 'text-emerald-700'
                      )}
                    >
                      {consolidatedSummary.active_backlogs}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onPrintConsolidated}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] font-bold text-amber-950 hover:bg-amber-100"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Semester-Wise Consolidated Summary (A4)
                </button>
              </div>
            )}

            {semesterGroups.map((grp) => (
              <div key={grp.semNumber} className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
                <div className="px-3.5 py-2.5 bg-[#1a1c4b] text-white flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold tracking-wide">SEMESTER {grp.semNumber}</p>
                    <p className="text-[10px] text-indigo-200">
                      Credits: {grp.crEarn}/{grp.crReg} · Marks: {grp.marksObt}/{grp.marksMax} ({grp.pct.toFixed(1)}%)
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="text-right">
                      <p className="text-[9px] uppercase text-amber-300 font-semibold leading-none">SGPA</p>
                      <p className="text-sm font-extrabold text-white">{grp.sgpa.toFixed(2)}</p>
                    </div>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-extrabold',
                        grp.status === 'PASS' ? 'bg-emerald-500 text-white' : 'bg-red-500 text-white'
                      )}
                    >
                      {grp.status}
                    </span>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="px-2.5 py-1.5">Course</th>
                        <th className="px-1 py-1.5 text-center">Cr</th>
                        <th className="px-1.5 py-1.5 text-center">CIE</th>
                        <th className="px-1.5 py-1.5 text-center">SEE</th>
                        <th className="px-1.5 py-1.5 text-center">Tot</th>
                        <th className="px-2 py-1.5 text-center">Grd</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {grp.items.map((r) => {
                        const passed = r.result_status === 'PASS' || r.result_status === 'EXEMPT'
                        const nonCr = isNonCreditGrade(r.grade_code, Number(r.credits ?? 0))
                        return (
                          <tr key={r.course_id}>
                            <td className="px-2.5 py-2">
                              <div className="flex items-center gap-1">
                                <span className="font-mono font-bold text-slate-900">
                                  {r.course_code}
                                  {r.is_reattempt && (
                                    <sup
                                      className="ml-0.5 text-amber-600 font-extrabold"
                                      title={`Cleared/Attempted in ${r.latest_cycle_code}`}
                                    >
                                      *
                                    </sup>
                                  )}
                                </span>
                                {r.is_reattempt && (
                                  <span className="rounded bg-amber-100 px-1 py-0.2 text-[9px] font-semibold text-amber-900">
                                    {r.latest_cycle_code}
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] text-slate-500 line-clamp-1">{r.course_title}</p>
                            </td>
                            <td className="px-1 py-2 text-center text-slate-500">{r.credits}</td>
                            <td className="px-1.5 py-2 text-center text-slate-600">{r.cie_marks ?? '—'}</td>
                            <td className="px-1.5 py-2 text-center text-slate-600">
                              {nonCr ? '—' : r.see_marks ?? '—'}
                            </td>
                            <td className="px-1.5 py-2 text-center font-bold text-slate-900">{r.total_marks ?? '—'}</td>
                            <td className="px-2 py-2 text-center">
                              <span
                                className={cn(
                                  'rounded-md px-1.5 py-0.5 text-[11px] font-extrabold',
                                  passed ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                                )}
                              >
                                {r.grade_code ?? r.result_status}
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}

            <div className="rounded-xl px-3 py-2 bg-amber-50/70 border border-amber-200 text-[10px] text-amber-900">
              <strong>*</strong> Denotes latest attempt cleared/taken in an Arrear / Supplementary / Summer / ODE
              examination. Switch to <strong>Cycle Statements</strong> above for exam-cycle printable grade cards.
            </div>
          </div>
        )
      ) : (
        <div className="space-y-3">
          {publishedCycles.length > 0 && (
            <div className="rounded-2xl bg-white border border-slate-200 p-3 space-y-2 shadow-xs">
              <label className="block text-[10px] font-bold uppercase text-slate-500">
                Select Published Exam Cycle
              </label>
              <select
                value={selectedCycleId || snapshot.cycle?.id || ''}
                onChange={(e) => onSelectCycleId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800"
              >
                {publishedCycles.map((pc) => (
                  <option key={pc.id} value={pc.id}>
                    {pc.code} — {pc.name} ({pc.course_count} subj)
                  </option>
                ))}
              </select>
              {snapshot.cycle?.semester_label && (
                <p className="text-[11px] font-semibold text-indigo-800">
                  Statement Scope: {snapshot.cycle.semester_label}
                </p>
              )}
              <button
                type="button"
                disabled={courseResults.length === 0 || Boolean(snapshot.withheld_notice?.is_withheld)}
                onClick={onPrintCycleStatement}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-white hover:bg-amber-600 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                Download / Print Official Cycle Statement (A4)
              </button>
            </div>
          )}

          {snapshot.withheld_notice?.is_withheld ? (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Result Withheld — {snapshot.cycle?.code}</p>
                <p className="mt-1">
                  {snapshot.withheld_notice.reason || 'Please contact the Controller of Examinations (COE) Office.'}
                </p>
              </div>
            </div>
          ) : courseResults.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center text-xs text-slate-500">
              No published cycle statement found.
            </div>
          ) : (
            <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
              {snapshot.semester_result && (
                <div className="px-3.5 py-2.5 bg-[#1a1c4b] text-white flex items-center justify-between text-xs">
                  <div>
                    <p className="text-[10px] font-bold uppercase text-amber-300">
                      {snapshot.cycle?.semester_label || snapshot.cycle?.code}
                    </p>
                    <p className="text-lg font-extrabold">
                      {(snapshot.cycle?.cycle_type || 'REGULAR').toUpperCase() === 'REGULAR'
                        ? `SGPA ${Number(snapshot.semester_result.sgpa).toFixed(2)}`
                        : `CGPA ${Number(consolidatedSummary?.cgpa ?? 0).toFixed(2)}`}
                    </p>
                  </div>
                  <div className="text-right">
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-extrabold',
                        snapshot.semester_result.overall_status === 'PASS'
                          ? 'bg-emerald-500 text-white'
                          : 'bg-red-500 text-white'
                      )}
                    >
                      {snapshot.semester_result.overall_status}
                    </span>
                    <p className="text-[11px] text-indigo-200 mt-0.5">
                      Cr: {snapshot.semester_result.credits_earned}/{snapshot.semester_result.credits_registered}
                    </p>
                  </div>
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="px-2.5 py-2">Course (Reg + Arrear)</th>
                      <th className="px-1.5 py-2 text-center">CIE</th>
                      <th className="px-1.5 py-2 text-center">SEE</th>
                      <th className="px-1.5 py-2 text-center">Tot</th>
                      <th className="px-2 py-2 text-center">Grd</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {courseResults.map((r) => {
                      const nonCr = isNonCreditGrade(r.grade_code, Number(r.credits ?? 0))
                      const passed = r.result_status === 'PASS' || r.result_status === 'EXEMPT'
                      return (
                        <tr key={`${r.course_code}-${r.attempt_number ?? 1}`}>
                          <td className="px-2.5 py-2">
                            <div className="flex items-center gap-1 flex-wrap">
                              <span className="font-mono font-bold text-slate-900">
                                {r.course_code}
                                {r.is_arrear && <sup className="ml-0.5 text-amber-600 font-extrabold">*</sup>}
                              </span>
                              {r.course_semester && (
                                <span className="rounded bg-slate-100 px-1 text-[9px] font-semibold text-slate-600">
                                  S{r.course_semester}
                                </span>
                              )}
                              {r.is_arrear && (
                                <span className="rounded bg-amber-100 px-1 py-0.5 text-[9px] font-bold text-amber-900">
                                  ARREAR
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-slate-500 line-clamp-1">{r.course_title}</p>
                          </td>
                          <td className="px-1.5 py-2 text-center text-slate-600">{r.cie_marks ?? '—'}</td>
                          <td className="px-1.5 py-2 text-center text-slate-600">
                            {nonCr ? '—' : r.see_marks ?? '—'}
                          </td>
                          <td className="px-1.5 py-2 text-center font-bold">{r.total_marks ?? '—'}</td>
                          <td className="px-2 py-2 text-center">
                            <span
                              className={cn(
                                'rounded-md px-1.5 py-0.5 text-[11px] font-extrabold',
                                passed ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                              )}
                            >
                              {r.grade_code ?? '—'}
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
        </div>
      )}
    </div>
  )
}
