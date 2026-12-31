import { useMemo, type RefObject } from 'react'
import { OpenBookSelect, inferCourseDepartment, type OpenBookOption } from '@/components/OpenBookSelect'
import {
  Award,
  Database,
  Download,
  FileSpreadsheet,
  Globe,
  Lock,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Upload,
} from 'lucide-react'
import type { ExamCycle } from '@/types/exams'
import { cn } from '@/utils/cn'

interface Props {
  cycle: ExamCycle
  subTab: 'LEDGER' | 'SEMESTER' | 'RANK_LEDGER'
  minCiePct: string
  minSeePct: string
  minTotalPct: string
  onMinCiePctChange: (v: string) => void
  onMinSeePctChange: (v: string) => void
  onMinTotalPctChange: (v: string) => void
  canEnterCie: boolean
  canPublish: boolean
  isPrincipalOrAdmin: boolean
  isPublished: boolean
  courseResultsCount: number
  semesterResultsCount: number
  filteredLedgerCount: number
  filteredSemesterCount: number
  cieCsvRef: RefObject<HTMLInputElement | null>
  isSyncing: boolean
  isPullingCie: boolean
  blankCieCount: number
  isComputing: boolean
  isSubmittingApproval: boolean
  isApprovingPublish: boolean
  isReturningDraft: boolean
  onSyncLedger: () => void
  onPullPriorCie: (overwriteExisting: boolean) => void
  onDownloadCieTemplate: () => void
  isExportingCieTemplate?: boolean
  onImportCieCsv: (file: File) => void
  onComputeGrades: () => void
  onSubmitApproval: () => void
  onApprovePublish: () => void
  onReturnToDraft: () => void
  searchQuery: string
  onSearchQueryChange: (v: string) => void
  programFilter: string
  onProgramFilterChange: (v: string) => void
  courseFilter: string
  onCourseFilterChange: (v: string) => void
  programOptions: string[]
  courseOptions: string[]
  onExportCsv: () => void
  onPrintGradeCards: () => void
}

export function ResultsControlBar({
  cycle,
  subTab,
  minCiePct,
  minSeePct,
  minTotalPct,
  onMinCiePctChange,
  onMinSeePctChange,
  onMinTotalPctChange,
  canEnterCie,
  canPublish,
  isPrincipalOrAdmin,
  isPublished,
  courseResultsCount,
  semesterResultsCount,
  filteredLedgerCount,
  filteredSemesterCount,
  cieCsvRef,
  isSyncing,
  isPullingCie,
  blankCieCount,
  isComputing,
  isSubmittingApproval,
  isApprovingPublish,
  isReturningDraft,
  onSyncLedger,
  onPullPriorCie,
  onDownloadCieTemplate,
  isExportingCieTemplate = false,
  onImportCieCsv,
  onComputeGrades,
  onSubmitApproval,
  onApprovePublish,
  onReturnToDraft,
  searchQuery,
  onSearchQueryChange,
  programFilter,
  onProgramFilterChange,
  courseFilter,
  onCourseFilterChange,
  programOptions,
  courseOptions,
  onExportCsv,
  onPrintGradeCards,
}: Props) {
  const gateStatus = cycle.result_publish_status ?? (isPublished ? 'PUBLISHED' : 'DRAFT')

  const branchFilterOptions = useMemo<OpenBookOption[]>(
    () => [
      { value: 'ALL', label: 'All Branches', folder: 'All Branches' },
      ...programOptions.map((p) => ({
        value: p,
        label: p,
        folder: 'Programs / Branches',
        searchText: p.toLowerCase(),
      })),
    ],
    [programOptions]
  )

  const courseFilterOptions = useMemo<OpenBookOption[]>(
    () => [
      { value: 'ALL', label: 'All Courses', folder: 'All Courses' },
      ...courseOptions.map((c) => ({
        value: c,
        label: c,
        folder: inferCourseDepartment({ course_code: c }),
        searchText: c.toLowerCase(),
      })),
    ],
    [courseOptions]
  )

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="inline-flex items-center gap-1 text-slate-600">
            Min CIE %:
            <input
              type="number"
              value={minCiePct}
              onChange={(e) => onMinCiePctChange(e.target.value)}
              className="w-14 rounded border border-slate-300 px-1.5 py-1 text-xs"
            />
          </label>
          <label className="inline-flex items-center gap-1 text-slate-600">
            Min SEE %:
            <input
              type="number"
              value={minSeePct}
              onChange={(e) => onMinSeePctChange(e.target.value)}
              className="w-14 rounded border border-slate-300 px-1.5 py-1 text-xs"
            />
          </label>
          <label className="inline-flex items-center gap-1 text-slate-600">
            Min Total %:
            <input
              type="number"
              value={minTotalPct}
              onChange={(e) => onMinTotalPctChange(e.target.value)}
              className="w-14 rounded border border-slate-300 px-1.5 py-1 text-xs"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEnterCie && (
            <>
              <button
                type="button"
                disabled={isSyncing}
                onClick={onSyncLedger}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={cn('h-3.5 w-3.5', isSyncing && 'animate-spin')} />
                Sync Approved Registrations
              </button>

              <button
                type="button"
                disabled={isPullingCie || courseResultsCount === 0}
                onClick={() => onPullPriorCie(false)}
                title="Pull prior CIE from DB for rows where CIE is currently blank"
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
              >
                <Database className={cn('h-3.5 w-3.5', isPullingCie && 'animate-pulse')} />
                Pull Prior CIE ({blankCieCount} blank)
              </button>

              <button
                type="button"
                disabled={isPullingCie || courseResultsCount === 0}
                onClick={() => {
                  if (
                    window.confirm(
                      'Override ALL existing CIE marks in this cycle with authoritative prior CIE marks from DB (where available)?'
                    )
                  ) {
                    onPullPriorCie(true)
                  }
                }}
                title="Override even already-filled CIE marks in this cycle with DB CIE marks"
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Override CIE from DB
              </button>

              <button
                type="button"
                disabled={filteredLedgerCount === 0 || isExportingCieTemplate}
                onClick={onDownloadCieTemplate}
                title={
                  filteredLedgerCount === 0
                    ? 'Click Sync Approved Registrations first to generate the pre-filled CIE Excel template'
                    : 'Download pre-filled Excel template (USN, Course_Code, CIE, SEE) for the currently filtered rows'
                }
                className="inline-flex items-center gap-1.5 rounded-md border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-900 hover:bg-teal-100 disabled:opacity-40"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                {isExportingCieTemplate ? 'Building...' : 'CIE Template (.xlsx)'}
              </button>

              <input
                ref={cieCsvRef}
                type="file"
                accept=".csv,.xlsx"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) onImportCieCsv(file)
                  e.target.value = ''
                }}
              />
              <button
                type="button"
                onClick={() => cieCsvRef.current?.click()}
                title="Upload CSV or Excel (.xlsx) with columns: USN, Course_Code, CIE (and optional SEE)"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Upload className="h-3.5 w-3.5" />
                Import / Override CIE (CSV/XLSX)
              </button>
            </>
          )}

          {canPublish && (
            <>
              <button
                type="button"
                disabled={isComputing || courseResultsCount === 0}
                onClick={onComputeGrades}
                className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                <Award className="h-3.5 w-3.5" />
                {isComputing ? 'Computing...' : 'Compute Grades & SGPA'}
              </button>

              {gateStatus === 'DRAFT' ? (
                <button
                  type="button"
                  disabled={isSubmittingApproval || semesterResultsCount === 0}
                  onClick={onSubmitApproval}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                  Submit for Principal Approval
                </button>
              ) : gateStatus === 'PENDING_APPROVAL' ? (
                <>
                  {isPrincipalOrAdmin ? (
                    <button
                      type="button"
                      disabled={isApprovingPublish}
                      onClick={onApprovePublish}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                    >
                      <Globe className="h-3.5 w-3.5" />
                      Principal Approve &amp; Publish
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 border border-amber-300 px-2.5 py-1.5 text-xs font-semibold text-amber-900">
                      <Lock className="h-3.5 w-3.5" /> Awaiting Principal Sign-Off
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={isReturningDraft}
                    onClick={onReturnToDraft}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Return to Draft
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={isReturningDraft}
                  onClick={onReturnToDraft}
                  className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-40"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Unpublish / Reopen Draft
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-2.5 top-2" />
          <input
            type="text"
            placeholder="Search USN, student name, course, or branch..."
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5 text-xs"
          />
        </div>
        <OpenBookSelect
          value={programFilter}
          onChange={(v) => onProgramFilterChange(v || 'ALL')}
          options={branchFilterOptions}
          allowClear={false}
          className="min-w-[155px]"
          searchPlaceholder="Search branch..."
        />
        {subTab === 'LEDGER' && (
          <OpenBookSelect
            value={courseFilter}
            onChange={(v) => onCourseFilterChange(v || 'ALL')}
            options={courseFilterOptions}
            allowClear={false}
            className="min-w-[180px]"
            searchPlaceholder="Search course code..."
          />
        )}
        <button
          type="button"
          disabled={filteredLedgerCount === 0}
          onClick={onExportCsv}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          <Download className="h-3.5 w-3.5" />
          Export Results CSV
        </button>
        {subTab === 'SEMESTER' && (
          <button
            type="button"
            disabled={filteredSemesterCount === 0}
            onClick={onPrintGradeCards}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Grade Cards ({filteredSemesterCount})
          </button>
        )}
      </div>
    </div>
  )
}
