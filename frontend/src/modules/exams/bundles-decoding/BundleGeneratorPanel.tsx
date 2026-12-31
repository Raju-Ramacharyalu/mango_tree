import { useEffect, useMemo, useState, type RefObject } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Folder,
  FolderArchive,
  FolderOpen,
  FolderPlus,
  Play,
  Barcode,
  QrCode,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import type { ExamCycle, ExamScriptBundle } from '@/types/exams'
import {
  OpenBookSelect,
  buildEvaluationPatternFolderOptions,
  type OpenBookOption,
} from '@/components/OpenBookSelect'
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
  onOpenScanIndexer: (b: ExamScriptBundle) => void
  onDeleteBundle: (bundleId: string) => void
  usePocketShortDummy: boolean
  onUsePocketShortDummyChange: (v: boolean) => void
  isExportingZip: boolean
  onDownloadHybridZip: (subset?: ExamScriptBundle[]) => void
  onPrintQrCovers: (subset?: ExamScriptBundle[]) => void
  isCreatingBlueprint: boolean
  onCreateScanFoldersOnDisk: () => void
  onDownloadScanBlueprintZip: () => void
  bulkExcelInputRef: RefObject<HTMLInputElement | null>
  autoDecodeOnExcelUpload: boolean
  onAutoDecodeOnExcelUploadChange: (v: boolean) => void
  isImportingExcel: boolean
  onBulkImportExcelFiles: (files: FileList) => void
}

const LEVEL_OPTIONS: OpenBookOption[] = [
  { value: 'ALL', label: 'All Levels (UG & PG)', folder: 'Program Scope' },
  { value: 'UG', label: 'UG Only', folder: 'Program Scope' },
  { value: 'PG', label: 'PG Only', folder: 'Program Scope' },
]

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
  onOpenScanIndexer,
  onDeleteBundle,
  usePocketShortDummy,
  onUsePocketShortDummyChange,
  isExportingZip,
  onDownloadHybridZip,
  onPrintQrCovers,
  isCreatingBlueprint,
  onCreateScanFoldersOnDisk,
  onDownloadScanBlueprintZip,
  bulkExcelInputRef,
  autoDecodeOnExcelUpload,
  onAutoDecodeOnExcelUploadChange,
  isImportingExcel,
  onBulkImportExcelFiles,
}: Props) {
  const [folderQuery, setFolderQuery] = useState('')
  const [expandedCourses, setExpandedCourses] = useState<Record<string, boolean>>({})

  const patternOptions = useMemo(() => buildEvaluationPatternFolderOptions(BUILTIN_EVALUATION_PATTERNS), [])

  // Group planned (ready-to-bundle) scripts by Course Code
  const plannedCourseFolders = useMemo(() => {
    const map = new Map<
      string,
      { courseCode: string; courseTitle: string; totalScripts: number; items: typeof plannedBundles }
    >()
    for (const pb of plannedBundles) {
      const code = pb.effective_course_code.trim().toUpperCase()
      const entry = map.get(code) ?? {
        courseCode: code,
        courseTitle: pb.course_title,
        totalScripts: 0,
        items: [],
      }
      entry.totalScripts += pb.scripts.length
      entry.items.push(pb)
      map.set(code, entry)
    }
    return Array.from(map.values()).sort((a, b) => a.courseCode.localeCompare(b.courseCode))
  }, [plannedBundles])

  // Group generated bundles into Open Book folders strictly by Course Code
  const courseFolders = useMemo(() => {
    const q = folderQuery.trim().toLowerCase()
    const matching = q
      ? filteredBundles.filter((b) =>
          `${b.effective_course_code} ${b.course_title} ${b.bundle_code} ${b.program_code} ${b.usn_series_prefix ?? ''} ${b.evaluator_name ?? ''} ${b.status}`
            .toLowerCase()
            .includes(q)
        )
      : filteredBundles

    const map = new Map<
      string,
      {
        courseCode: string
        courseTitle: string
        bundles: ExamScriptBundle[]
        totalScripts: number
        decodedCount: number
        evaluatedCount: number
      }
    >()

    for (const b of matching) {
      const code = b.effective_course_code.trim().toUpperCase()
      const entry = map.get(code) ?? {
        courseCode: code,
        courseTitle: b.course_title,
        bundles: [],
        totalScripts: 0,
        decodedCount: 0,
        evaluatedCount: 0,
      }
      entry.bundles.push(b)
      entry.totalScripts += b.script_count
      if (b.status === 'DECODED' || b.status === 'LOCKED') entry.decodedCount += 1
      if (b.status === 'EVALUATED' || b.status === 'DECODED' || b.status === 'LOCKED') entry.evaluatedCount += 1
      map.set(code, entry)
    }

    return Array.from(map.values()).sort((a, b) => a.courseCode.localeCompare(b.courseCode))
  }, [filteredBundles, folderQuery])

  // Auto-open folders when there are <= 5 courses so user immediately sees contents without extra clicks
  useEffect(() => {
    setExpandedCourses((prev) => {
      const next = { ...prev }
      courseFolders.forEach((f, idx) => {
        if (next[f.courseCode] === undefined) {
          next[f.courseCode] = courseFolders.length <= 4 || idx === 0
        }
      })
      return next
    })
  }, [courseFolders])

  const setAllFoldersExpanded = (open: boolean) => {
    const next: Record<string, boolean> = {}
    for (const f of courseFolders) next[f.courseCode] = open
    setExpandedCourses(next)
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Program Level</label>
            <OpenBookSelect
              value={levelFilter}
              onChange={(v) => onLevelFilterChange((v || 'ALL') as 'ALL' | 'UG' | 'PG')}
              options={LEVEL_OPTIONS}
              allowClear={false}
              searchPlaceholder="Filter program level..."
            />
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
            <OpenBookSelect
              value={selectedPatternCode}
              onChange={(v) => {
                if (v) onSelectPattern(v)
              }}
              options={patternOptions}
              allowClear={false}
              searchPlaceholder="Search QP pattern..."
            />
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
              Require Locked Form A (Record AB &amp; MPC as Greyed-Out Dummy Scripts)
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

      {/* Ready to Bundle preview — grouped by Course Code folders */}
      {plannedCourseFolders.length > 0 && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 space-y-2">
          <p className="text-xs font-semibold text-indigo-900">
            Ready to Bundle ({plannedBundles.length} bundles across {plannedCourseFolders.length} Course Code folder
            {plannedCourseFolders.length === 1 ? '' : 's'}):
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {plannedCourseFolders.slice(0, 12).map((cf) => (
              <div
                key={cf.courseCode}
                className="rounded-md bg-white border border-indigo-200 px-2.5 py-2 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-mono font-bold text-slate-900">
                    <Folder className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                    {cf.courseCode}
                  </span>
                  <span className="text-[11px] font-semibold text-indigo-700">
                    {cf.items.length} bundle{cf.items.length === 1 ? '' : 's'} · {cf.totalScripts} scripts
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {cf.items.map((pb) => (
                    <span
                      key={pb.bundle_code}
                      className="rounded bg-slate-50 border border-slate-200 px-1.5 py-0.5 text-[10px] font-mono text-slate-700"
                    >
                      {pb.bundle_code} ({pb.scripts.length})
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {plannedCourseFolders.length > 12 && (
            <p className="text-[11px] text-indigo-700">+{plannedCourseFolders.length - 12} more course folders</p>
          )}
        </div>
      )}

      {/* Hybrid ZIP + QR Covers + Bulk Excel Upload Toolbar */}
      <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isExportingZip || filteredBundles.length === 0}
            onClick={() => onDownloadHybridZip()}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            {isExportingZip ? 'Building Locked Excels...' : `Download All Course Folders ZIP (${filteredBundles.length})`}
          </button>

          <button
            type="button"
            disabled={filteredBundles.length === 0}
            onClick={() => onPrintQrCovers()}
            className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-white px-3 py-1.5 font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-40"
          >
            <QrCode className="h-3.5 w-3.5" />
            Print All QR Covers (A4)
          </button>

          <button
            type="button"
            disabled={isCreatingBlueprint || filteredBundles.length === 0}
            onClick={onCreateScanFoldersOnDisk}
            title="Directly create Scans/<CYCLE>/<COURSE_CODE>/ folders and checklists on your local drive or LAN share (Chrome/Edge)"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40"
          >
            <FolderPlus className="h-3.5 w-3.5 text-amber-600" />
            {isCreatingBlueprint ? 'Creating Folders...' : 'Create Scan Folders'}
          </button>

          <button
            type="button"
            disabled={isCreatingBlueprint || filteredBundles.length === 0}
            onClick={onDownloadScanBlueprintZip}
            title="Download ready-to-extract Scans/<CYCLE>/<COURSE_CODE>/ folder blueprint ZIP with checklists & Windows/Mac scripts"
            className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40"
          >
            <FolderArchive className="h-3.5 w-3.5" />
            Scan Blueprint (.zip)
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

      {/* OPEN BOOK COURSE-CODE FOLDER EXPLORER FOR EVALUATION BUNDLES */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2 flex-1 min-w-[220px] max-w-md rounded-md border border-slate-300 bg-white px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              value={folderQuery}
              onChange={(e) => setFolderQuery(e.target.value)}
              placeholder="Search course code, title, bundle ID, branch, evaluator..."
              className="w-full text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 font-medium">
              {courseFolders.length} Course Folder{courseFolders.length === 1 ? '' : 's'} · {filteredBundles.length}{' '}
              Bundle{filteredBundles.length === 1 ? '' : 's'}
            </span>
            {courseFolders.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setAllFoldersExpanded(true)}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  Expand All
                </button>
                <button
                  type="button"
                  onClick={() => setAllFoldersExpanded(false)}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  Collapse All
                </button>
              </>
            )}
          </div>
        </div>

        {loadingBundles ? (
          <div className="px-4 py-8 text-center text-xs text-slate-500">Loading course bundle folders...</div>
        ) : courseFolders.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-500">
            No answer script bundles found for {cycle.code}.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {courseFolders.map((folder) => {
              const isOpen = Boolean(folderQuery.trim()) || Boolean(expandedCourses[folder.courseCode])
              return (
                <div key={folder.courseCode}>
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-50/80 hover:bg-indigo-50/40 transition">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCourses((prev) => ({ ...prev, [folder.courseCode]: !isOpen }))
                      }
                      className="flex items-center gap-2 text-left min-w-0 flex-1"
                    >
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-indigo-600" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                      {isOpen ? (
                        <FolderOpen className="h-4 w-4 shrink-0 text-amber-500" />
                      ) : (
                        <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                      )}
                      <span className="font-mono text-xs font-bold text-slate-900 shrink-0">
                        {folder.courseCode}
                      </span>
                      <span className="text-xs text-slate-600 truncate">— {folder.courseTitle}</span>
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="rounded-full bg-white border border-slate-200 px-2 py-0.5 font-semibold text-slate-700">
                        {folder.bundles.length} bundle{folder.bundles.length === 1 ? '' : 's'}
                      </span>
                      <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 font-semibold text-indigo-800">
                        {folder.totalScripts} scripts
                      </span>
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 font-semibold',
                          folder.decodedCount === folder.bundles.length
                            ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                            : 'bg-amber-50 border border-amber-200 text-amber-800'
                        )}
                      >
                        {folder.decodedCount}/{folder.bundles.length} decoded
                      </span>
                      <button
                        type="button"
                        disabled={isExportingZip}
                        onClick={() => onDownloadHybridZip(folder.bundles)}
                        title={`Download locked Excel ZIP for ${folder.courseCode}`}
                        className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
                      >
                        <Download className="h-3 w-3" />
                        ZIP
                      </button>
                      <button
                        type="button"
                        onClick={() => onPrintQrCovers(folder.bundles)}
                        title={`Print QR Envelope Covers for ${folder.courseCode}`}
                        className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-white px-2 py-0.5 font-semibold text-indigo-700 hover:bg-indigo-50"
                      >
                        <QrCode className="h-3 w-3" />
                        QR
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="overflow-x-auto bg-white">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-white text-slate-500 border-y border-slate-100 text-[11px]">
                          <tr>
                            <th className="pl-10 pr-3 py-2 font-semibold">Bundle ID</th>
                            <th className="px-3 py-2 font-semibold">Branch / Series</th>
                            <th className="px-3 py-2 font-semibold text-center">Scripts</th>
                            <th className="px-3 py-2 font-semibold">Assigned Evaluator</th>
                            <th className="px-3 py-2 font-semibold">Status</th>
                            <th className="px-4 py-2 font-semibold text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {folder.bundles.map((b) => (
                            <tr key={b.id} className="hover:bg-slate-50">
                              <td className="pl-10 pr-3 py-2.5">
                                <button
                                  type="button"
                                  onClick={() => onOpenBundle(b)}
                                  className="font-mono font-semibold text-indigo-700 hover:underline text-left"
                                >
                                  {b.bundle_code}
                                </button>
                              </td>
                              <td className="px-3 py-2.5">
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                                  {b.program_code}
                                </span>
                                <span className="ml-1 rounded bg-slate-50 border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600">
                                  {b.program_level}
                                </span>
                                {b.usn_series_prefix && (
                                  <span className="ml-1 rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-amber-800">
                                    Series {b.usn_series_prefix}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-center font-semibold text-slate-900">
                                {b.script_count}
                              </td>
                              <td className="px-3 py-2.5 text-slate-700">
                                {b.evaluator_name || <span className="text-slate-400">Unassigned</span>}
                              </td>
                              <td className="px-3 py-2.5">
                                <span
                                  className={cn(
                                    'inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold',
                                    BUNDLE_STATUS_STYLES[b.status]
                                  )}
                                >
                                  {b.status}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => onOpenScanIndexer(b)}
                                    title="Index scanned 1-PDF bundle via Page-1 Booklet Barcodes for Digital OSM"
                                    className={cn(
                                      'inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium',
                                      b.scan_indexed_at
                                        ? 'bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                    )}
                                  >
                                    <Barcode className="h-3 w-3" />
                                    {b.scan_indexed_at ? 'OSM Indexed' : 'Scan Index'}
                                  </button>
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
                                          window.confirm(
                                            `Delete bundle ${b.bundle_code}? Scripts will return to unbundled pool.`
                                          )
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
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
