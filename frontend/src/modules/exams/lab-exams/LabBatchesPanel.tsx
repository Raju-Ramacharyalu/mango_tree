import { useEffect, useState, type ComponentProps } from 'react'
import { Printer, Sparkles, Trash2, Users } from 'lucide-react'
import type { ExamCycle } from '@/types/exams'
import { OpenBookSelect } from '@/components/OpenBookSelect'
import { cn } from '@/utils/cn'
import type {
  AutoGenerateBatchesPayload,
  LabBatchRow,
  LabCourseOption,
  LabFacilityRow,
  SaveExaminersPayload,
} from './types'

interface Props {
  cycle: ExamCycle | null
  canManage: boolean
  labs: LabFacilityRow[]
  labById: Map<string, LabFacilityRow>
  coursesCount: number
  courseByCode: Map<string, LabCourseOption>
  courseOptions: ComponentProps<typeof OpenBookSelect>['options']
  staffOptions: ComponentProps<typeof OpenBookSelect>['options']
  showAllCourses: boolean
  onShowAllCoursesChange: (v: boolean) => void
  batches: LabBatchRow[]
  loadingBatches: boolean
  isGenerating: boolean
  isSavingExaminers: boolean
  onAutoGenerate: (payload: AutoGenerateBatchesPayload) => void
  onSaveExaminers: (payload: SaveExaminersPayload, onDone: () => void) => void
  onPublishBatch: (id: string) => void
  onDeleteBatch: (id: string) => void
  onPrintBatch: (batch: LabBatchRow) => void
  onOpenMarks: (batchId: string) => void
}

export function LabBatchesPanel({
  cycle,
  canManage,
  labs,
  labById,
  coursesCount,
  courseByCode,
  courseOptions,
  staffOptions,
  showAllCourses,
  onShowAllCoursesChange,
  batches,
  loadingBatches,
  isGenerating,
  isSavingExaminers,
  onAutoGenerate,
  onSaveExaminers,
  onPublishBatch,
  onDeleteBatch,
  onPrintBatch,
  onOpenMarks,
}: Props) {
  const [genCourseId, setGenCourseId] = useState('')
  const [genLabId, setGenLabId] = useState('')
  const [genStartDate, setGenStartDate] = useState(() => cycle?.exam_starts_on || new Date().toISOString().slice(0, 10))
  const [genSessionsMode, setGenSessionsMode] = useState<'BOTH' | 'FN' | 'AN'>('BOTH')
  const [genBatchSize, setGenBatchSize] = useState('20')
  const [genSkipSunday, setGenSkipSunday] = useState(true)
  const [genSeparateArrear, setGenSeparateArrear] = useState(true)

  const [editingBatchId, setEditingBatchId] = useState<string | null>(null)
  const [exInternalId, setExInternalId] = useState('')
  const [exExternalName, setExExternalName] = useState('')
  const [exExternalCollege, setExExternalCollege] = useState('')
  const [exExternalMobile, setExExternalMobile] = useState('')
  const [exAttender, setExAttender] = useState('')

  useEffect(() => {
    if (cycle?.exam_starts_on) setGenStartDate(cycle.exam_starts_on)
  }, [cycle?.id, cycle?.exam_starts_on])

  if (!cycle) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
        Select an Exam Cycle to generate and manage practical exam batches.
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="rounded-lg border border-indigo-200 bg-white p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-indigo-600" />
              Auto-Generate Zero-Collision Practical Batches ({cycle.code})
            </h3>
            <label className="inline-flex items-center gap-1.5 text-slate-600">
              <input
                type="checkbox"
                checked={showAllCourses}
                onChange={(e) => onShowAllCoursesChange(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              Show All Courses ({coursesCount})
            </label>
          </div>

          {labs.length === 0 ? (
            <p className="text-amber-900 bg-amber-50 border border-amber-200 rounded p-2.5">
              Add at least one physical laboratory under the <strong>Lab Infrastructure</strong> sub-tab first so usable
              station capacity can be enforced.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5 items-end">
                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Practical / Lab Course *</label>
                  <OpenBookSelect
                    value={genCourseId}
                    onChange={setGenCourseId}
                    options={courseOptions}
                    placeholder="Open folder & pick lab course..."
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Target Lab Facility *</label>
                  <OpenBookSelect
                    value={genLabId}
                    onChange={(id) => {
                      setGenLabId(id)
                      const l = labById.get(id)
                      if (l) setGenBatchSize(String(Math.min(20, l.exam_usable_capacity)))
                    }}
                    options={labs
                      .filter((l) => l.is_active)
                      .map((l) => ({
                        value: l.id,
                        label: `${l.lab_code} — ${l.lab_name}`,
                        folder: 'Active Lab Facilities',
                        badge: `Cap ${l.exam_usable_capacity}`,
                        searchText: `${l.lab_code} ${l.lab_name}`.toLowerCase(),
                      }))}
                    placeholder="Select lab..."
                    searchPlaceholder="Search lab code or name..."
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Start Date *</label>
                  <input
                    type="date"
                    value={genStartDate}
                    onChange={(e) => setGenStartDate(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Batch Size</label>
                  <input
                    type="number"
                    min={1}
                    max={genLabId ? (labById.get(genLabId)?.exam_usable_capacity ?? 60) : 60}
                    value={genBatchSize}
                    onChange={(e) => setGenBatchSize(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2 py-1.5 font-bold"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-4">
                  <OpenBookSelect
                    value={genSessionsMode}
                    onChange={(v) => setGenSessionsMode((v || 'BOTH') as 'BOTH' | 'FN' | 'AN')}
                    options={[
                      { value: 'BOTH', label: '2 Batches / Day (FN + AN)', folder: 'Daily Lab Sessions' },
                      { value: 'FN', label: 'FN Only (09:00–12:00)', folder: 'Daily Lab Sessions' },
                      { value: 'AN', label: 'AN Only (13:30–16:30)', folder: 'Daily Lab Sessions' },
                    ]}
                    allowClear={false}
                    className="min-w-[200px]"
                    searchPlaceholder="Select session mode..."
                  />
                  <label className="inline-flex items-center gap-1.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={genSkipSunday}
                      onChange={(e) => setGenSkipSunday(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    Skip Sundays
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={genSeparateArrear}
                      onChange={(e) => setGenSeparateArrear(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    Separate Arrear Batch
                  </label>
                </div>

                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() =>
                    onAutoGenerate({
                      courseId: genCourseId,
                      labId: genLabId,
                      startDate: genStartDate,
                      sessionsMode: genSessionsMode,
                      batchSize: genBatchSize,
                      skipSunday: genSkipSunday,
                      separateArrear: genSeparateArrear,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {isGenerating ? 'Checking Collisions & Batching...' : 'Auto-Generate Batches'}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {editingBatchId && (
        <div className="rounded-lg border border-amber-300 bg-amber-50/50 p-4 space-y-3 text-xs">
          <h4 className="font-bold text-amber-950">
            Assign Internal &amp; External Examiners — {batches.find((b) => b.id === editingBatchId)?.batch_code}
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Internal Examiner</label>
              <OpenBookSelect
                value={exInternalId}
                onChange={setExInternalId}
                options={staffOptions}
                placeholder="Pick faculty..."
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">External Examiner Name</label>
              <input
                value={exExternalName}
                onChange={(e) => setExExternalName(e.target.value)}
                placeholder="External Examiner Name"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">External College</label>
              <input
                value={exExternalCollege}
                onChange={(e) => setExExternalCollege(e.target.value)}
                placeholder="Visiting Institution"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">External Mobile</label>
              <input
                value={exExternalMobile}
                onChange={(e) => setExExternalMobile(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Lab Attender</label>
              <input
                value={exAttender}
                onChange={(e) => setExAttender(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingBatchId(null)}
              className="rounded border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSavingExaminers}
              onClick={() =>
                onSaveExaminers(
                  {
                    batchId: editingBatchId,
                    internalExaminerId: exInternalId,
                    externalExaminerName: exExternalName,
                    externalExaminerCollege: exExternalCollege,
                    externalExaminerMobile: exExternalMobile,
                    labAttenderName: exAttender,
                  },
                  () => setEditingBatchId(null)
                )
              }
              className="rounded bg-indigo-600 px-3.5 py-1 font-semibold text-white hover:bg-indigo-700"
            >
              Save Examiners
            </button>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2.5">Batch &amp; Course</th>
                <th className="px-3 py-2.5">Lab &amp; Slot</th>
                <th className="px-3 py-2.5 text-center">Students</th>
                <th className="px-3 py-2.5">Internal / External Examiners</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loadingBatches ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Loading batches...
                  </td>
                </tr>
              ) : batches.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No practical batches scheduled for {cycle.code} yet.
                  </td>
                </tr>
              ) : (
                batches.map((b) => {
                  const lab = labById.get(b.lab_facility_id)
                  return (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5">
                        <span className="font-mono font-bold text-indigo-900">{b.batch_code}</span>
                        <p className="text-[11px] text-slate-500">
                          {courseByCode.get(b.course_code)?.title ?? b.course_code}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-slate-900">
                          {lab?.lab_code ?? 'Lab'} · {b.exam_date}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {b.session_code} ({b.start_time.slice(0, 5)}–{b.end_time.slice(0, 5)})
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono font-bold text-slate-900">
                        {b.student_count} / {b.max_batch_size}
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="text-slate-800">
                          Int: <strong>{b.internal_examiner_name || 'Unassigned'}</strong>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Ext: {b.external_examiner_name || 'TBA'}
                          {b.external_examiner_college ? ` (${b.external_examiner_college})` : ''}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-bold',
                            b.status === 'LOCKED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : b.status === 'MARKS_ENTERED'
                                ? 'bg-sky-100 text-sky-800'
                                : b.status === 'PUBLISHED'
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : 'bg-amber-100 text-amber-800'
                          )}
                        >
                          {b.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1 flex-wrap justify-end">
                          <button
                            type="button"
                            onClick={() => onPrintBatch(b)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Printer className="h-3 w-3" /> Batch PDF
                          </button>
                          {canManage && b.status !== 'LOCKED' && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBatchId(b.id)
                                setExInternalId(b.internal_examiner_id ?? '')
                                setExExternalName(b.external_examiner_name ?? '')
                                setExExternalCollege(b.external_examiner_college ?? '')
                                setExExternalMobile(b.external_examiner_mobile ?? '')
                                setExAttender(b.lab_attender_name ?? '')
                              }}
                              className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800"
                            >
                              <Users className="h-3 w-3" /> Examiners
                            </button>
                          )}
                          {canManage && b.status === 'DRAFT' && (
                            <button
                              type="button"
                              onClick={() => onPublishBatch(b.id)}
                              className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                            >
                              Publish
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenMarks(b.id)}
                            className="rounded bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                          >
                            Marks
                          </button>
                          {canManage && b.status === 'DRAFT' && (
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`Delete draft batch ${b.batch_code}?`)) onDeleteBatch(b.id)
                              }}
                              className="p-1 text-slate-400 hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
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
  )
}
