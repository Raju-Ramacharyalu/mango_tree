import { Download, Printer, Users } from 'lucide-react'
import { cn } from '@/utils/cn'
import type { TrackerCohortRow, TrackerStats } from './types'

interface Props {
  trackerStats: TrackerStats
  excludedNonActiveCounts: { detained: number; discontinued: number }
  branches: string[]
  filterLevel: 'ALL' | 'UG' | 'PG'
  filterBranch: string
  filterSem: string
  filterStatus: 'ALL' | 'SUBMITTED' | 'PENDING'
  onFilterLevelChange: (v: 'ALL' | 'UG' | 'PG') => void
  onFilterBranchChange: (v: string) => void
  onFilterSemChange: (v: string) => void
  onFilterStatusChange: (v: 'ALL' | 'SUBMITTED' | 'PENDING') => void
  canManage: boolean
  isAutoRegistering: boolean
  onAutoRegisterCore: () => void
  printingBulk: boolean
  onBulkPrint: () => void
  onExportPendingCsv: () => void
  loadingRegs: boolean
  visibleTrackerRows: TrackerCohortRow[]
  onPrintSingleRow: (row: TrackerCohortRow) => void
  onOpenSingleStudent: (row: TrackerCohortRow) => void
}

export function CourseRegTrackerPanel({
  trackerStats,
  excludedNonActiveCounts,
  branches,
  filterLevel,
  filterBranch,
  filterSem,
  filterStatus,
  onFilterLevelChange,
  onFilterBranchChange,
  onFilterSemChange,
  onFilterStatusChange,
  canManage,
  isAutoRegistering,
  onAutoRegisterCore,
  printingBulk,
  onBulkPrint,
  onExportPendingCsv,
  loadingRegs,
  visibleTrackerRows,
  onPrintSingleRow,
  onOpenSingleStudent,
}: Props) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 text-xs">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <p className="text-[10px] font-bold uppercase text-slate-500">Cohort Active</p>
          <p className="text-xl font-extrabold text-slate-900">{trackerStats.total}</p>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-2.5">
          <p className="text-[10px] font-bold uppercase text-emerald-700">Total Submitted</p>
          <p className="text-xl font-extrabold text-emerald-900">{trackerStats.submitted}</p>
        </div>
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-2.5">
          <p className="text-[10px] font-bold uppercase text-indigo-700">Via Student Portal</p>
          <p className="text-xl font-extrabold text-indigo-900">{trackerStats.byPortal}</p>
        </div>
        <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-2.5">
          <p className="text-[10px] font-bold uppercase text-sky-700">Via Front Office</p>
          <p className="text-xl font-extrabold text-sky-900">{trackerStats.byDesk}</p>
        </div>
        <div className="rounded-lg border border-red-200 bg-red-50/70 p-2.5">
          <p className="text-[10px] font-bold uppercase text-red-700">Pending / Delayed</p>
          <p className="text-xl font-extrabold text-red-700">{trackerStats.pending}</p>
        </div>
      </div>

      {(excludedNonActiveCounts.detained > 0 || excludedNonActiveCounts.discontinued > 0) && (
        <div className="rounded-md bg-amber-50 border border-amber-200 px-3 py-1.5 text-[11px] text-amber-900">
          <strong>Excluded from Regular Phase 1 Cohort:</strong> {excludedNonActiveCounts.detained} Detained (NFT —
          eligible for Arrear/Summer/ODE only) · {excludedNonActiveCounts.discontinued} Discontinued / Graduated.
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterLevel}
            onChange={(e) => onFilterLevelChange(e.target.value as 'ALL' | 'UG' | 'PG')}
            className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="ALL">All Levels (UG &amp; PG)</option>
            <option value="UG">UG Only</option>
            <option value="PG">PG Only</option>
          </select>
          <select
            value={filterBranch}
            onChange={(e) => onFilterBranchChange(e.target.value)}
            className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-medium"
          >
            <option value="ALL">All Branches ({branches.length})</option>
            {branches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <select
            value={filterSem}
            onChange={(e) => onFilterSemChange(e.target.value)}
            className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-medium"
          >
            <option value="ALL">All Semesters</option>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
              <option key={s} value={String(s)}>
                Semester {s}
              </option>
            ))}
          </select>
          <select
            value={filterStatus}
            onChange={(e) => onFilterStatusChange(e.target.value as 'ALL' | 'SUBMITTED' | 'PENDING')}
            className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="ALL">All Statuses</option>
            <option value="SUBMITTED">Submitted ({trackerStats.submitted})</option>
            <option value="PENDING">Pending / Delayed ({trackerStats.pending})</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManage && trackerStats.pending > 0 && (
            <button
              type="button"
              disabled={isAutoRegistering}
              onClick={onAutoRegisterCore}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              <Users className="h-3.5 w-3.5" />
              {isAutoRegistering
                ? 'Auto-Registering...'
                : `Auto-Register Pending Core (${trackerStats.pending})`}
            </button>
          )}
          <button
            type="button"
            disabled={trackerStats.submitted === 0 || printingBulk}
            onClick={onBulkPrint}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
          >
            <Printer className="h-3.5 w-3.5" />
            {printingBulk
              ? 'Preparing PDFs...'
              : `Bulk Print Official Copies (${trackerStats.submitted})`}
          </button>
          <button
            type="button"
            disabled={trackerStats.pending === 0}
            onClick={onExportPendingCsv}
            className="inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-red-50 px-2.5 py-1.5 font-semibold text-red-700 hover:bg-red-100 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Pending USNs CSV ({trackerStats.pending})
          </button>
        </div>
      </div>

      <div className="overflow-x-auto max-h-96 border border-slate-200 rounded-md">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
            <tr>
              <th className="px-3 py-2">USN &amp; Student</th>
              <th className="px-3 py-2">Branch / Sem / Scheme</th>
              <th className="px-3 py-2">Status &amp; Source</th>
              <th className="px-3 py-2 text-center">Subjects / Credits</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loadingRegs ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  Loading registrations...
                </td>
              </tr>
            ) : visibleTrackerRows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  No students match the selected filter.
                </td>
              </tr>
            ) : (
              visibleTrackerRows.slice(0, 250).map((row) => (
                <tr key={row.student.id} className={cn('hover:bg-slate-50', !row.submitted && 'bg-red-50/20')}>
                  <td className="px-3 py-2">
                    <span className="font-mono font-bold text-slate-900">{row.student.registration_number}</span>
                    <p className="text-slate-600">{row.student.full_name}</p>
                  </td>
                  <td className="px-3 py-2 text-slate-600">
                    <span className="font-semibold text-slate-800">{row.student.program_code}</span> · Sem{' '}
                    {row.student.current_sem}
                    {row.student.scheme_batch != null && (
                      <span className="ml-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                        {row.student.scheme_batch}S
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {row.submitted ? (
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10px] font-bold',
                          row.byStudent ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800'
                        )}
                      >
                        {row.byStudent ? 'Student Portal Submitted' : 'Front Office Registered'}
                      </span>
                    ) : (
                      <span className="rounded-full bg-red-100 text-red-700 px-2 py-0.5 text-[10px] font-bold">
                        PENDING
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-center font-mono">
                    {row.submitted ? `${row.courses.length} subj · ${row.totalCredits} Cr` : '—'}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {row.submitted && (
                        <button
                          type="button"
                          onClick={() => onPrintSingleRow(row)}
                          className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          <Printer className="h-3 w-3" /> Print Copy
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenSingleStudent(row)}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        {row.submitted ? 'Inspect / Edit' : 'Register'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        {visibleTrackerRows.length > 250 && (
          <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500 text-center">
            Showing first 250 of {visibleTrackerRows.length} students. Narrow by Branch/Semester or use Bulk Print /
            CSV above.
          </div>
        )}
      </div>
    </div>
  )
}
