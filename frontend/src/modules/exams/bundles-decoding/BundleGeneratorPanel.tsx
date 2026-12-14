import type { RefObject } from 'react'
import { Download, FileSpreadsheet, Play, QrCode, Trash2, Upload } from 'lucide-react'
import type { ExamCycle, ExamScriptBundle } from '@/types/exams'
import type { buildCourseBranchBundles } from '../bundleEngine'
import { BUILTIN_EVALUATION_PATTERNS } from '../evaluationPatterns'
import { cn } from '@/utils/cn'
import { BUNDLE_STATUS_STYLES } from './helpers'

interface Props {
  cycle: ExamCycle
  levelFilter: 'ALL' | 'UG' | 'PG'
  onLevelFilterChange: (v: 'ALL' | 'UG' | 'PG') => void
  maxBundleSize: string
  onMaxBundleSizeChange: (v: string) => void
  splitSeriesBranches: string
  onSplitSeriesBranchesChange: (v: string) => void
  selectedPatternCode: string
  onSelectPattern: (code: string) => void
  defaultSeeMax: string
  onDefaultSeeMaxChange: (v: string) => void
  defaultSeeScale: string
  onDefaultSeeScaleChange: (v: string) => void
  requireLockedFormA: boolean
  onRequireLockedFormAChange: (v: boolean) => void
  shuffleDummyCodes: boolean
  onShuffleDummyCodesChange: (v: boolean) => void
  splitAllBranches: boolean
  onSplitAllBranchesChange: (v: boolean) => void
  includeUnseatedApproved: boolean
  onIncludeUnseatedApprovedChange: (v: boolean) => void
  plannedBundles: ReturnType<typeof buildCourseBranchBundles>
  sourceScriptsCount: number
  isGenerating: boolean
  onGenerateBundles: () => void
  loadingBundles: boolean
  filteredBundles: ExamScriptBundle[]
  onOpenBundle: (b: ExamScriptBundle) => void
  onDeleteBundle: (bundleId: string) => void
  usePocketShortDummy: boolean
  onUsePocketShortDummyChange: (v: boolean) => void
  isExportingZip: boolean
  onDownloadHybridZip: () => void
  onPrintQrCovers: () => void
  bulkExcelInputRef: RefObject<HTMLInputElement | null>
  autoDecodeOnExcelUpload: boolean
  onAutoDecodeOnExcelUploadChange: (v: boolean) => void
  isImportingExcel: boolean
  onBulkImportExcelFiles: (files: FileList) => void
}

export function BundleGeneratorPanel({
  cycle,
  levelFilter,
  onLevelFilterChange,
  maxBundleSize,
  onMaxBundleSizeChange,
  splitSeriesBranches,
  onSplitSeriesBranchesChange,
  selectedPatternCode,
  onSelectPattern,
  defaultSeeMax,
  onDefaultSeeMaxChange,
  defaultSeeScale,
  onDefaultSeeScaleChange,
  requireLockedFormA,
  onRequireLockedFormAChange,
  shuffleDummyCodes,
  onShuffleDummyCodesChange,
  splitAllBranches,
  onSplitAllBranchesChange,
  includeUnseatedApproved,
  onIncludeUnseatedApprovedChange,
  plannedBundles,
  sourceScriptsCount,
  isGenerating,
  onGenerateBundles,
  loadingBundles,
  filteredBundles,
  onOpenBundle,
  onDeleteBundle,
  usePocketShortDummy,
  onUsePocketShortDummyChange,
  isExportingZip,
  onDownloadHybridZip,
  onPrintQrCovers,
  bulkExcelInputRef,
  autoDecodeOnExcelUpload,
  onAutoDecodeOnExcelUploadChange,
  isImportingExcel,
  onBulkImportExcelFiles,
}: Props) {
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Program Level</label>
            <select
              value={levelFilter}
              onChange={(e) => onLevelFilterChange(e.target.value as 'ALL' | 'UG' | 'PG')}
              className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
            >
              <option value="ALL">All Levels (UG &amp; PG)</option>
              <option value="UG">UG Only</option>
              <option value="PG">PG Only</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Max Scripts / Bundle</label>
            <input
              type="number"
              min={5}
              max={100}
              value={maxBundleSize}
              onChange={(e) => onMaxBundleSizeChange(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Split USN Series Branches</label>
            <input
              type="text"
              value={splitSeriesBranches}
              onChange={(e) => onSplitSeriesBranchesChange(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">QP Evaluation Pattern</label>
            <select
              value={selectedPatternCode}
              onChange={(e) => onSelectPattern(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
            >
              {BUILTIN_EVALUATION_PATTERNS.map((pat) => (
                <option key={pat.code} value={pat.code}>
                  {pat.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Max → Scale</label>
            <div className="flex gap-1">
              <input
                type="number"
                min={10}
                value={defaultSeeMax}
                onChange={(e) => onDefaultSeeMaxChange(e.target.value)}
                className="w-1/2 rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                title="SEE Raw Max"
              />
              <input
                type="number"
                min={10}
                value={defaultSeeScale}
                onChange={(e) => onDefaultSeeScaleChange(e.target.value)}
                className="w-1/2 rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                title="Scale SEE To"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
            <label className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
              <input
                type="checkbox"
                checked={requireLockedFormA}
                onChange={(e) => onRequireLockedFormAChange(e.target.checked)}
                className="rounded border-emerald-400 text-emerald-600"
              />
              Require Locked Form A (Exclude Absentees &amp; Isolate MPC)
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={shuffleDummyCodes}
                onChange={(e) => onShuffleDummyCodesChange(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              Shuffle Script Order for Blind Dummy Coding
            </label>
          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded px-2 py-1">
            <input
              type="checkbox"
              checked={usePocketShortDummy}
              onChange={(e) => onUsePocketShortDummyChange(e.target.checked)}
              className="rounded border-indigo-300"
            />
            Pocket Short Dummy IDs (e.g. AB1..AB20)
          </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={splitAllBranches}
                onChange={(e) => onSplitAllBranchesChange(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              Split USN Series on All Branches
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={includeUnseatedApproved}
                onChange={(e) => onIncludeUnseatedApprovedChange(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              Include Unseated Approved Courses (PG/Labs)
            </label>
          </div>

          <button
            type="button"
            disabled={isGenerating || plannedBundles.length === 0}
            onClick={onGenerateBundles}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
          >
            <Play className="h-3.5 w-3.5" />
            {isGenerating
              ? 'Creating Bundles...'
              : `Generate ${plannedBundles.length} New Bundle${plannedBundles.length === 1 ? '' : 's'} (${sourceScriptsCount} scripts)`}
          </button>
        </div>
      </div>

      {plannedBundles.length > 0 && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 space-y-2">
          <p className="text-xs font-semibold text-indigo-900">
            Ready to Bundle ({plannedBundles.length} Course-Branch bundles from Form B Present Scripts):
          </p>
          <div className="flex flex-wrap gap-1.5">
            {plannedBundles.slice(0, 18).map((pb) => (
              <span
                key={pb.bundle_code}
                className="rounded-md bg-white border border-indigo-200 px-2 py-1 text-[11px] font-mono text-slate-800"
              >
                <strong>{pb.bundle_code}</strong> ({pb.scripts.length}) · {pb.program_level}
              </span>
            ))}
            {plannedBundles.length > 18 && (
              <span className="text-xs text-indigo-700 self-center">
                +{plannedBundles.length - 18} more bundles
              </span>
            )}
          </div>
        </div>
      )}

            <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isExportingZip || filteredBundles.length === 0}
            onClick={onDownloadHybridZip}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            {isExportingZip ? 'Building Locked Excels...' : `Download Hybrid Bundles ZIP (${filteredBundles.length})`}
          </button>

          <button
            type="button"
            disabled={filteredBundles.length === 0}
            onClick={onPrintQrCovers}
            className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-white px-3 py-1.5 font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-40"
          >
            <QrCode className="h-3.5 w-3.5" />
            Print QR Envelope Covers (A4)
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700">
            <input
              type="checkbox"
              checked={autoDecodeOnExcelUpload}
              onChange={(e) => onAutoDecodeOnExcelUploadChange(e.target.checked)}
              className="rounded border-slate-300"
            />
            Auto-Decode to Marks Ledger
          </label>
          <input
            ref={bulkExcelInputRef}
            type="file"
            accept=".xlsx"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onBulkImportExcelFiles(e.target.files)
              }
              e.target.value = ''
            }}
          />
          <button
            type="button"
            disabled={isImportingExcel || filteredBundles.length === 0}
            onClick={() => bulkExcelInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
          >
            <Upload className="h-3.5 w-3.5" />
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {isImportingExcel ? 'Uploading Excels...' : 'Upload Filled Excel(s) (.xlsx)'}
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Bundle ID (Course-Branch)</th>
                <th className="px-4 py-2.5 font-semibold">Course / Branch</th>
                <th className="px-4 py-2.5 font-semibold text-center">Scripts</th>
                <th className="px-4 py-2.5 font-semibold">Assigned Evaluator</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loadingBundles ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Loading script bundles...
                  </td>
                </tr>
              ) : filteredBundles.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No answer script bundles created for {cycle.code} yet.
                  </td>
                </tr>
              ) : (
                filteredBundles.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onOpenBundle(b)}
                        className="font-mono font-semibold text-indigo-700 hover:underline text-left"
                      >
                        {b.bundle_code}
                      </button>
                      <div className="flex items-center gap-1 mt-0.5">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                          {b.program_level}
                        </span>
                        {b.usn_series_prefix && (
                          <span className="rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-amber-800">
                            Series {b.usn_series_prefix}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono font-semibold text-slate-900">{b.effective_course_code}</span>
                      <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                        {b.program_code}
                      </span>
                      <p className="text-slate-500 mt-0.5">{b.course_title}</p>
                    </td>
                    <td className="px-4 py-3 text-center font-semibold text-slate-900">{b.script_count}</td>
                    <td className="px-4 py-3 text-slate-700">
                      {b.evaluator_name || <span className="text-slate-400">Unassigned</span>}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          'inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold',
                          BUNDLE_STATUS_STYLES[b.status]
                        )}
                      >
                        {b.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenBundle(b)}
                          className="rounded bg-indigo-50 px-2 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100"
                        >
                          Marks / Decode
                        </button>
                        {b.status === 'CREATED' && (
                          <button
                            type="button"
                            title="Delete un-evaluated bundle"
                            onClick={() => {
                              if (
                                window.confirm(`Delete bundle ${b.bundle_code}? Scripts will return to unbundled pool.`)
                              ) {
                                onDeleteBundle(b.id)
                              }
                            }}
                            className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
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
