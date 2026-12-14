import type { ExamCourseResultItem } from '@/types/exams'
import { cn } from '@/utils/cn'
import { RESULT_BADGES } from './sgpaRollup'

interface Props {
  loadingLedger: boolean
  filteredLedger: ExamCourseResultItem[]
  canEnterCie: boolean
  canPublish: boolean
  onUpdateMarkCell: (patch: { id: string; cie_marks?: number | null; see_marks?: number | null }) => void
}

export function CourseLedgerTable({
  loadingLedger,
  filteredLedger,
  canEnterCie,
  canPublish,
  onUpdateMarkCell,
}: Props) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="px-3 py-2.5 font-semibold">USN &amp; Student</th>
              <th className="px-3 py-2.5 font-semibold">Course / Branch</th>
              <th className="px-3 py-2.5 font-semibold">CIE</th>
              <th className="px-3 py-2.5 font-semibold">SEE (Decoded)</th>
              <th className="px-3 py-2.5 font-semibold text-center">TOT</th>
              <th className="px-3 py-2.5 font-semibold text-center">GRD / GP</th>
              <th className="px-3 py-2.5 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loadingLedger ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  Loading marks ledger...
                </td>
              </tr>
            ) : filteredLedger.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  No marks rows yet. Click <strong>Sync Approved Registrations</strong> above or decode bundles from the{' '}
                  <strong>Bundles &amp; Decoding</strong> tab.
                </td>
              </tr>
            ) : (
              filteredLedger.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2">
                    <span className="font-mono font-semibold text-slate-900">{r.student_reg_no}</span>
                    <p className="text-slate-600">{r.student_name}</p>
                  </td>
                  <td className="px-3 py-2">
                    <span className="font-mono font-semibold text-slate-900">{r.effective_course_code}</span>
                    <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                      {r.program_code}
                    </span>
                    <p className="text-[11px] text-slate-500">{r.course_title}</p>
                  </td>
                  <td className="px-3 py-2">
                    {r.is_online_exempt ? (
                      <span className="text-slate-400">Exempt</span>
                    ) : (
                      <input
                        key={`${r.id}-cie-${r.cie_marks ?? 'blank'}`}
                        type="number"
                        min={0}
                        max={r.cie_max_marks}
                        step="0.5"
                        disabled={!canEnterCie || r.is_published}
                        defaultValue={r.cie_marks ?? ''}
                        title="Type directly to override CIE marks" 
                        placeholder={`/${r.cie_max_marks}`}
                        onBlur={(e) => {
                          const raw = e.target.value.trim()
                          const val = raw === '' ? null : Number(raw)
                          if (val !== r.cie_marks) {
                            onUpdateMarkCell({ id: r.id, cie_marks: val })
                          }
                        }}
                        className="w-20 rounded border border-slate-300 px-2 py-1 text-xs font-mono disabled:bg-slate-100"
                      />
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {r.is_online_exempt ? (
                      <span className="text-slate-400">Exempt</span>
                    ) : (
                      <input
                        key={`${r.id}-see-${r.see_marks ?? 'blank'}`}
                        type="number"
                        min={0}
                        max={r.see_max_marks}
                        step="0.5"
                        disabled={!canPublish || r.is_published}
                        defaultValue={r.see_marks ?? ''}
                        placeholder={`/${r.see_max_marks}`}
                        onBlur={(e) => {
                          const raw = e.target.value.trim()
                          const val = raw === '' ? null : Number(raw)
                          if (val !== r.see_marks) {
                            onUpdateMarkCell({ id: r.id, see_marks: val })
                          }
                        }}
                        className="w-20 rounded border border-slate-300 px-2 py-1 text-xs font-mono disabled:bg-slate-100"
                      />
                    )}
                  </td>
                  <td className="px-3 py-2 text-center font-mono font-bold text-slate-900">
                    {r.is_online_exempt ? 'EX' : r.total_marks ?? '—'}
                  </td>
                  <td className="px-3 py-2 text-center font-mono">
                    <strong>{r.grade_code ?? '—'}</strong>
                    {r.grade_point !== null && <span className="text-slate-500"> ({r.grade_point})</span>}
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={cn(
                        'inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold',
                        RESULT_BADGES[r.result_status]
                      )}
                    >
                      {r.result_status}
                    </span>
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
