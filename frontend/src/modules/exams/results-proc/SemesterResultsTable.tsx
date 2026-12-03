import { Printer, ShieldAlert } from 'lucide-react'
import type { ExamCycle, ExamSemesterResultItem } from '@/types/exams'
import type { CycleCgpaMap } from '../masterLedgerExcel'
import { cn } from '@/utils/cn'

interface Props {
  cycle: ExamCycle
  filteredSemester: ExamSemesterResultItem[]
  cycleCgpaMap: CycleCgpaMap
  canPublish: boolean
  isWithholding: boolean
  onToggleWithhold: (args: { studentId: string; withhold: boolean; reason: string | null }) => void
  onPrintSingle: (sr: ExamSemesterResultItem) => void
}

export function SemesterResultsTable({
  cycle,
  filteredSemester,
  cycleCgpaMap,
  canPublish,
  isWithholding,
  onToggleWithhold,
  onPrintSingle,
}: Props) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="px-4 py-2.5 font-semibold">USN &amp; Student</th>
              <th className="px-4 py-2.5 font-semibold">Program / Sem</th>
              <th className="px-4 py-2.5 font-semibold text-center">Courses (P/F)</th>
              <th className="px-4 py-2.5 font-semibold text-center">Credits</th>
              <th className="px-4 py-2.5 font-semibold text-center">SGPA / CGPA</th>
              <th className="px-4 py-2.5 font-semibold">Result</th>
              <th className="px-4 py-2.5 font-semibold text-right">Grade Card</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredSemester.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  Click <strong>Compute Grades &amp; SGPA</strong> above to generate semester results.
                </td>
              </tr>
            ) : (
              filteredSemester.map((sr) => (
                <tr key={sr.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5">
                    <span className="font-mono font-semibold text-slate-900">{sr.student_reg_no}</span>
                    <p className="text-slate-600">{sr.student_name}</p>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">
                    <span className="font-medium">{sr.program_code}</span> ({sr.program_level})
                    <p className="text-[11px] text-slate-500">{sr.period_name ?? '—'}</p>
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <span className="font-semibold text-emerald-700">{sr.passed_courses}</span> /{' '}
                    <span className="font-semibold text-red-600">{sr.failed_courses}</span>
                    <span className="text-slate-400"> (of {sr.total_courses})</span>
                  </td>
                  <td className="px-4 py-2.5 text-center font-mono">
                    {sr.credits_earned} / {sr.credits_registered}
                  </td>
                  <td className="px-4 py-2.5 text-center font-mono">
                    <span className="font-bold text-indigo-700">
                      {(cycle.cycle_type || 'REGULAR').toUpperCase() === 'REGULAR' ? sr.sgpa.toFixed(2) : '—'}
                    </span>
                    {cycleCgpaMap[sr.student_id] && Number(cycleCgpaMap[sr.student_id].cgpa) > 0 && (
                      <p className="text-[10px] font-semibold text-emerald-700">
                        CGPA {Number(cycleCgpaMap[sr.student_id].cgpa).toFixed(2)}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                        sr.overall_status === 'PASS'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : sr.overall_status === 'FAIL'
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : 'bg-amber-50 text-amber-800'
                      )}
                    >
                      {sr.overall_status}
                    </span>
                    {sr.is_published && !sr.is_withheld && (
                      <span className="ml-1.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
                        Published
                      </span>
                    )}
                    {sr.withheld_reason && (
                      <p
                        className="text-[10px] text-amber-800 mt-0.5 max-w-[180px] truncate"
                        title={sr.withheld_reason}
                      >
                        Reason: {sr.withheld_reason}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {canPublish && (
                        <button
                          type="button"
                          disabled={isWithholding}
                          onClick={() => {
                            const isWh = Boolean(sr.is_withheld || sr.overall_status === 'WITHHELD')
                            if (isWh) {
                              if (window.confirm(`Release withheld result for ${sr.student_reg_no}?`)) {
                                onToggleWithhold({ studentId: sr.student_id, withhold: false, reason: null })
                              }
                            } else {
                              const reason = window.prompt(
                                `Enter reason to WITHHOLD result for ${sr.student_reg_no}:`,
                                'Malpractice Committee / Fee Due / Verification Pending'
                              )
                              if (reason !== null) {
                                onToggleWithhold({ studentId: sr.student_id, withhold: true, reason })
                              }
                            }
                          }}
                          className={cn(
                            'inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium',
                            sr.is_withheld || sr.overall_status === 'WITHHELD'
                              ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                          )}
                        >
                          <ShieldAlert className="h-3 w-3" />
                          {sr.is_withheld || sr.overall_status === 'WITHHELD' ? 'Release' : 'Withhold'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={Boolean(sr.is_withheld || sr.overall_status === 'WITHHELD')}
                        onClick={() => onPrintSingle(sr)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                      >
                        <Printer className="h-3 w-3" />
                        Print A4
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
