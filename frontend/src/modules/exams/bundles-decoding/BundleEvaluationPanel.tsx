import { useMemo, type RefObject } from 'react'
import { OpenBookSelect, buildBundleCourseFolderOptions, buildStaffFolderOptions, type OpenBookOption } from '@/components/OpenBookSelect'
import { Barcode, Download, Eye, EyeOff, FileSpreadsheet, KeyRound, Lock, Printer, QrCode, Upload } from 'lucide-react'
import type { EvaluatorStaffOption, ExamBundleScriptItem, ExamScriptBundle } from '@/types/exams'

interface Props {
  bundles: ExamScriptBundle[]
  activeBundle: ExamScriptBundle | null
  onSelectBundle: (b: ExamScriptBundle) => void
  staffOptions: EvaluatorStaffOption[]
  evaluatorStaffId: string
  evaluatorDraftName: string
  onSelectEvaluatorStaff: (staffId: string) => void
  onEvaluatorDraftNameChange: (name: string) => void
  onSaveEvaluator: () => void
  revealUsn: boolean
  onToggleRevealUsn: () => void
  onExportCsv: () => void
  onExportLockedExcel: () => void
  onPrintQrCover: () => void
  onOpenScanIndexer: () => void
  excelInputRef: RefObject<HTMLInputElement | null>
  onImportExcel: (file: File) => void
  csvInputRef: RefObject<HTMLInputElement | null>
  onImportCsv: (file: File) => void
  onPrintSheet: (includeDecodingKey: boolean) => void
  isDecoding: boolean
  onDecodeBundle: (bundle: ExamScriptBundle) => void
  isResequencing?: boolean
  onResequenceSequential?: (bundleId: string) => void
  loadingScripts: boolean
  bundleScripts: ExamBundleScriptItem[]
  onUpdateScriptMark: (args: { scriptId: string; rawMarks: number | null; seeMax: number; seeScaleTo: number }) => void
  onUpdateScriptAttendance?: (args: { scriptId: string; status: 'PRESENT' | 'ABSENT' | 'MALPRACTICE' }) => void
  isRepackingCourse?: boolean
  onRepackCourseBundles?: (bundle: ExamScriptBundle) => void
}

export function BundleEvaluationPanel({
  bundles,
  activeBundle,
  onSelectBundle,
  staffOptions,
  evaluatorStaffId,
  evaluatorDraftName,
  onSelectEvaluatorStaff,
  onEvaluatorDraftNameChange,
  onSaveEvaluator,
  revealUsn,
  onToggleRevealUsn,
  onExportCsv,
  onExportLockedExcel,
  onPrintQrCover,
  onOpenScanIndexer,
  excelInputRef,
  onImportExcel,
  csvInputRef,
  onImportCsv,
  onPrintSheet,
  isDecoding,
  onDecodeBundle,
  isResequencing = false,
  onResequenceSequential,
  loadingScripts,
  bundleScripts,
  onUpdateScriptMark,
  onUpdateScriptAttendance,
  isRepackingCourse = false,
  onRepackCourseBundles,
}: Props) {
  const bundleOptions = useMemo(() => buildBundleCourseFolderOptions(bundles), [bundles])
  const staffFolderOptions = useMemo<OpenBookOption[]>(
    () => [
      {
        value: '',
        label: 'External / Custom Evaluator Name...',
        folder: 'External / Custom',
        searchText: 'external custom evaluator',
      },
      ...buildStaffFolderOptions(staffOptions),
    ],
    [staffOptions]
  )

  if (!activeBundle) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
        Generate Course-Branch bundles first to enter SEE marks and decode scripts.
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Active Bundle</label>
            <OpenBookSelect
              value={activeBundle.id}
              onChange={(id) => {
                const found = bundles.find((b) => b.id === id)
                if (found) onSelectBundle(found)
              }}
              options={bundleOptions}
              allowClear={false}
              searchPlaceholder="Search course code, bundle ID, branch..."
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Select Evaluator (Staff Directory)
            </label>
            <OpenBookSelect
              value={evaluatorStaffId}
              onChange={onSelectEvaluatorStaff}
              options={staffFolderOptions}
              placeholder="External / Custom Evaluator Name..."
              searchPlaceholder="Search faculty name, code, or dept..."
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Evaluator Name (Populates Print &amp; CSV Sheets)
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="Dr. / Prof. Evaluator Name"
                value={evaluatorDraftName}
                onChange={(e) => onEvaluatorDraftNameChange(e.target.value)}
                className="flex-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={onSaveEvaluator}
                className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                Save
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            {onResequenceSequential &&
              (activeBundle.status === 'CREATED' || activeBundle.status === 'DISPATCHED') &&
              bundleScripts.every((s) => s.see_marks_raw === null && s.see_marks_scaled === null) && (
                <button
                  type="button"
                  disabled={isResequencing}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Re-sequence ${activeBundle.bundle_code} so Dummy IDs match strict ascending USN order?`
                      )
                    ) {
                      onResequenceSequential(activeBundle.id)
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-40"
                >
                  {isResequencing ? 'Re-ordering...' : 'Order by USN (Un-shuffle)'}
                </button>
              )}

            {onRepackCourseBundles &&
              activeBundle.status === 'CREATED' &&
              bundleScripts.every((s) => s.see_marks_raw === null && s.see_marks_scaled === null) && (
                <button
                  type="button"
                  disabled={isRepackingCourse}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Repack ALL CREATED bundles for ${activeBundle.effective_course_code} (${activeBundle.program_code}) cleanly into contiguous B01/B02 in ascending USN order and close any gaps?\n\nONLY use this BEFORE writing dummy IDs on physical answer booklets.`
                      )
                    ) {
                      onRepackCourseBundles(activeBundle)
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-violet-300 bg-violet-50 px-2.5 py-1.5 text-xs font-semibold text-violet-900 hover:bg-violet-100 disabled:opacity-40"
                >
                  {isRepackingCourse ? 'Repacking...' : 'Repack Course (Close Gaps)'}
                </button>
              )}

            <button
              type="button"
              onClick={onToggleRevealUsn}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {revealUsn ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {revealUsn ? 'Hide USNs (Blind Mode)' : 'Reveal USNs (COE Key)'}
            </button>

            <button
              type="button"
              onClick={onExportLockedExcel}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Locked Excel (.xlsx)
            </button>

            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) onImportExcel(f)
                e.target.value = ''
              }}
            />
            <button
              type="button"
              onClick={() => excelInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Filled .xlsx
            </button>

            <button
              type="button"
              onClick={onPrintQrCover}
              className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
            >
              <QrCode className="h-3.5 w-3.5" />
              QR Cover
            </button>

            <button
              type="button"
              onClick={onOpenScanIndexer}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Barcode className="h-3.5 w-3.5 text-indigo-600" />
              {activeBundle.scan_indexed_at ? 'Re-Index Scan (OSM)' : 'Scan Index (OSM)'}
            </button>

            <button
              type="button"
              onClick={onExportCsv}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>

            <input
              ref={csvInputRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) onImportCsv(file)
                e.target.value = ''
              }}
            />
            <button
              type="button"
              onClick={() => csvInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5" />
              Import Marks CSV
            </button>

            <button
              type="button"
              onClick={() => onPrintSheet(false)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Evaluator Sheet
            </button>

            <button
              type="button"
              onClick={() => onPrintSheet(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
            >
              <Lock className="h-3.5 w-3.5" />
              Print COE Decoding Key
            </button>
          </div>

          <button
            type="button"
            disabled={isDecoding || activeBundle.status === 'LOCKED'}
            onClick={() => onDecodeBundle(activeBundle)}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-40"
          >
            <KeyRound className="h-3.5 w-3.5" />
            {isDecoding ? 'Decoding...' : 'Decode Bundle to Results'}
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-3 py-2.5 font-semibold w-12">Sl.</th>
                <th className="px-3 py-2.5 font-semibold">Dummy Code</th>
                {revealUsn && <th className="px-3 py-2.5 font-semibold">Decoded USN &amp; Name</th>}
                <th className="px-3 py-2.5 font-semibold">SEE Raw (/{activeBundle.see_max_marks})</th>
                <th className="px-3 py-2.5 font-semibold">Scaled (/{activeBundle.see_scale_to})</th>
                <th className="px-3 py-2.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loadingScripts ? (
                <tr>
                  <td colSpan={revealUsn ? 6 : 5} className="px-4 py-8 text-center text-slate-500">
                    Loading bundle scripts...
                  </td>
                </tr>
              ) : (
                bundleScripts.map((s) => {
                  const isLockedByAttendance = Boolean(s.is_absent || s.is_malpractice)
                  const currentAtt: 'PRESENT' | 'ABSENT' | 'MALPRACTICE' = s.is_malpractice
                    ? 'MALPRACTICE'
                    : s.is_absent
                      ? 'ABSENT'
                      : 'PRESENT'
                  return (
                    <tr
                      key={s.id}
                      className={
                        s.is_malpractice
                          ? 'bg-red-50/70 text-slate-500'
                          : s.is_absent
                            ? 'bg-slate-100 text-slate-400'
                            : 'hover:bg-slate-50'
                      }
                    >
                      <td className="px-3 py-2 text-slate-500">{s.script_sequence}</td>
                      <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                        <span className={isLockedByAttendance ? 'line-through decoration-slate-400 text-slate-500' : ''}>
                          {s.dummy_code}
                        </span>
                      </td>
                      {revealUsn && (
                        <td className="px-3 py-2">
                          <span className="font-mono font-semibold text-indigo-800">{s.student_reg_no}</span>
                          <span className="ml-2 text-slate-600">{s.student_name}</span>
                        </td>
                      )}
                      <td className="px-3 py-2">
                        {isLockedByAttendance ? (
                          <span
                            className={`inline-flex items-center rounded px-2.5 py-1 text-[11px] font-bold tracking-wide ${
                              s.is_malpractice
                                ? 'bg-red-100 text-red-800 border border-red-200'
                                : 'bg-slate-200 text-slate-700 border border-slate-300'
                            }`}
                          >
                            {s.is_malpractice ? 'MPC — Locked' : 'AB — Absent'}
                          </span>
                        ) : (
                          <input
                            key={`${s.id}-${s.see_marks_raw ?? 'empty'}`}
                            type="number"
                            min={0}
                            max={activeBundle.see_max_marks}
                            step="0.5"
                            disabled={activeBundle.status === 'LOCKED'}
                            defaultValue={s.see_marks_raw ?? ''}
                            placeholder={`0–${activeBundle.see_max_marks}`}
                            onBlur={(e) => {
                              const rawStr = e.target.value.trim()
                              const parsed = rawStr === '' ? null : Number(rawStr)
                              if (parsed !== s.see_marks_raw) {
                                onUpdateScriptMark({
                                  scriptId: s.id,
                                  rawMarks: parsed,
                                  seeMax: activeBundle.see_max_marks,
                                  seeScaleTo: activeBundle.see_scale_to,
                                })
                              }
                            }}
                            className="w-24 rounded border border-slate-300 px-2 py-1 text-xs font-mono disabled:bg-slate-100"
                          />
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono font-semibold text-slate-800">
                        {s.is_malpractice ? (
                          <span className="text-red-700">MP</span>
                        ) : s.is_absent ? (
                          <span className="text-slate-500">AB</span>
                        ) : s.see_marks_scaled !== null ? (
                          s.see_marks_scaled
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                              s.is_malpractice
                                ? 'bg-red-100 text-red-800'
                                : s.is_absent
                                  ? 'bg-slate-200 text-slate-700'
                                  : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {s.is_malpractice ? 'MALPRACTICE' : s.is_absent ? 'ABSENT' : s.evaluation_status}
                          </span>
                          {onUpdateScriptAttendance && activeBundle.status !== 'LOCKED' && (
                            <div className="inline-flex rounded border border-slate-200 bg-white overflow-hidden text-[10px]">
                              {(['PRESENT', 'ABSENT', 'MALPRACTICE'] as const).map((opt) => {
                                const shortLbl = opt === 'PRESENT' ? 'PR' : opt === 'ABSENT' ? 'AB' : 'MPC'
                                const active = currentAtt === opt
                                return (
                                  <button
                                    key={opt}
                                    type="button"
                                    disabled={active}
                                    onClick={() => onUpdateScriptAttendance({ scriptId: s.id, status: opt })}
                                    className={`px-1.5 py-0.5 font-semibold transition ${
                                      active
                                        ? opt === 'MALPRACTICE'
                                          ? 'bg-red-600 text-white'
                                          : opt === 'ABSENT'
                                            ? 'bg-slate-600 text-white'
                                            : 'bg-emerald-600 text-white'
                                        : 'text-slate-500 hover:bg-slate-100'
                                    }`}
                                    title={`Mark ${s.dummy_code} as ${opt}`}
                                  >
                                    {shortLbl}
                                  </button>
                                )
                              })}
                            </div>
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
