import { OpenBookSelect } from '@/components/OpenBookSelect'
import { Lock, Printer, Save, Send } from 'lucide-react'
import { computeLabStudentMarks, type LabBatchRow, type LabBatchStudentRow, type LabMarksDraftEntry } from './types'

interface Props {
  batches: LabBatchRow[]
  selectedMarksBatchId: string
  onSelectMarksBatchId: (id: string) => void
  selectedMarksBatch: LabBatchRow | null
  batchStudents: LabBatchStudentRow[]
  loadingBatchStudents: boolean
  marksDraft: Record<string, LabMarksDraftEntry>
  onUpdateDraftRow: (rowId: string, next: LabMarksDraftEntry) => void
  canManage: boolean
  canSyncResults: boolean
  isSavingMarks: boolean
  isSyncingResults: boolean
  onPrintMarksSheet: (batch: LabBatchRow) => void
  onSaveDraft: () => void
  onSyncAndLock: () => void
}

export function LabMarksPanel({
  batches,
  selectedMarksBatchId,
  onSelectMarksBatchId,
  selectedMarksBatch,
  batchStudents,
  loadingBatchStudents,
  marksDraft,
  onUpdateDraftRow,
  canManage,
  canSyncResults,
  isSavingMarks,
  isSyncingResults,
  onPrintMarksSheet,
  onSaveDraft,
  onSyncAndLock,
}: Props) {
  const isMarksLocked = selectedMarksBatch?.status === 'LOCKED'

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
          <label className="font-semibold text-slate-700 shrink-0">Select Practical Batch:</label>
          <OpenBookSelect
            value={selectedMarksBatchId}
            onChange={onSelectMarksBatchId}
            options={batches.map((b) => ({
              value: b.id,
              label: `${b.batch_code} · ${b.exam_date} (${b.session_code})`,
              folder: `Exam Date: ${b.exam_date}`,
              badge: `${b.student_count} · ${b.status}`,
              searchText: `${b.batch_code} ${b.exam_date} ${b.session_code} ${b.status}`.toLowerCase(),
            }))}
            placeholder="-- Choose a batch to enter practical SEE marks --"
            className="flex-1 max-w-md"
            searchPlaceholder="Search practical batch or date..."
          />
        </div>

        {selectedMarksBatch && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onPrintMarksSheet(selectedMarksBatch)}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" /> Print Signed Marks Sheet
            </button>
            {canManage && !isMarksLocked && (
              <button
                type="button"
                disabled={isSavingMarks}
                onClick={onSaveDraft}
                className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-900 hover:bg-indigo-100"
              >
                <Save className="h-3.5 w-3.5" /> Save Draft
              </button>
            )}
            {canSyncResults && !isMarksLocked && (
              <button
                type="button"
                disabled={isSyncingResults}
                onClick={() => {
                  if (
                    window.confirm(
                      `Push practical SEE marks for ${selectedMarksBatch.batch_code} into exam_course_results and lock this batch?`
                    )
                  ) {
                    onSyncAndLock()
                  }
                }}
                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3.5 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" /> Sync to Results &amp; Lock
              </button>
            )}
          </div>
        )}
      </div>

      {selectedMarksBatch && (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          {isMarksLocked && (
            <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-2 text-xs font-semibold text-emerald-900 flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5" /> Batch is LOCKED and synced to Marks &amp; Results.
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Stn</th>
                  <th className="px-3 py-2">USN &amp; Student</th>
                  <th className="px-3 py-2">Attendance</th>
                  <th className="px-3 py-2 w-24 text-center">Write-up (10)</th>
                  <th className="px-3 py-2 w-24 text-center">Execution (30)</th>
                  <th className="px-3 py-2 w-24 text-center">Viva (10)</th>
                  <th className="px-3 py-2 w-24 text-center">Total (50)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingBatchStudents ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      Loading candidates...
                    </td>
                  </tr>
                ) : (
                  batchStudents.map((s) => {
                    const d = marksDraft[s.id] ?? { attendance: s.attendance_status, w: '', e: '', v: '' }
                    const computed = computeLabStudentMarks(d)
                    return (
                      <tr key={s.id} className={d.attendance !== 'PRESENT' ? 'bg-red-50/40' : ''}>
                        <td className="px-3 py-2 font-mono font-bold text-slate-600">
                          S-{String(s.station_number).padStart(2, '0')}
                        </td>
                        <td className="px-3 py-2">
                          <span className="font-mono font-bold text-slate-900">{s.usn}</span>
                          <p className="text-[11px] text-slate-600">{s.student_name}</p>
                        </td>
                        <td className="px-3 py-2">
                          <OpenBookSelect
                            disabled={isMarksLocked || !canManage}
                            value={d.attendance}
                            onChange={(v) =>
                              v &&
                              onUpdateDraftRow(s.id, {
                                ...d,
                                attendance: v as 'PRESENT' | 'ABSENT' | 'MALPRACTICE',
                              })
                            }
                            options={[
                              { value: 'PRESENT', label: 'PRESENT', folder: 'Attendance' },
                              { value: 'ABSENT', label: 'ABSENT', folder: 'Attendance' },
                              { value: 'MALPRACTICE', label: 'MALPRACTICE', folder: 'Attendance' },
                            ]}
                            allowClear={false}
                            className="min-w-[130px]"
                            searchPlaceholder="Attendance status..."
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min={0}
                            max={10}
                            step={0.5}
                            disabled={isMarksLocked || !canManage || d.attendance !== 'PRESENT'}
                            value={d.w}
                            onChange={(e) => onUpdateDraftRow(s.id, { ...d, w: e.target.value })}
                            className="w-full rounded border border-slate-300 px-2 py-1 text-center font-semibold disabled:bg-slate-100"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min={0}
                            max={30}
                            step={0.5}
                            disabled={isMarksLocked || !canManage || d.attendance !== 'PRESENT'}
                            value={d.e}
                            onChange={(e) => onUpdateDraftRow(s.id, { ...d, e: e.target.value })}
                            className="w-full rounded border border-slate-300 px-2 py-1 text-center font-semibold disabled:bg-slate-100"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min={0}
                            max={10}
                            step={0.5}
                            disabled={isMarksLocked || !canManage || d.attendance !== 'PRESENT'}
                            value={d.v}
                            onChange={(e) => onUpdateDraftRow(s.id, { ...d, v: e.target.value })}
                            className="w-full rounded border border-slate-300 px-2 py-1 text-center font-semibold disabled:bg-slate-100"
                          />
                        </td>
                        <td className="px-3 py-2 text-center font-extrabold text-indigo-950">
                          {d.attendance === 'PRESENT' ? computed.total_see_marks : d.attendance.slice(0, 2)}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
