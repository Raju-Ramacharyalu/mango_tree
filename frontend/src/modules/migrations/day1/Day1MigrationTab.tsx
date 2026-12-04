import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import Papa from 'papaparse'
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileArchive,
  Play,
  Upload,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { cn } from '@/utils/cn'
import {
  DAY1_DATASETS,
  downloadDay1CsvTemplate,
  downloadDay1StarterKitZip,
  downloadErrorFixCsv,
  validateDay1Rows,
  type Day1DatasetId,
  type Day1PreviewRow,
} from './day1Templates'
import { Day1ReadinessPanel } from './Day1ReadinessPanel'

interface Props {
  institutionId: string
  institutionCode: string
  canManage: boolean
}

const RPC_BY_DATASET: Record<Day1DatasetId, string> = {
  STUDENT_LIFECYCLE: 'import_student_lifecycle_batch_atomic',
  HISTORICAL_RESULTS: 'import_historical_results_batch_atomic',
  FACULTY_ALLOCATIONS: 'import_faculty_allocations_batch_atomic',
  COURSE_REGISTRATIONS: 'import_course_registrations_batch_atomic',
  EXAM_ROOMS: 'import_exam_rooms_batch_atomic',
  PAYEE_BANK_DIRECTORY: 'import_remuneration_payees_batch_atomic',
  FEE_OPENING_BALANCES: 'import_fee_opening_balances_batch_atomic',
}

interface ServerBatchError {
  row_number: number
  reason: string
}

interface CommitSummary {
  imported: number
  updated: number
  skipped: number
  failed: number
  serverErrors: Array<{ rowNumber: number; raw: Record<string, string>; message: string }>
}

export function Day1MigrationTab({ institutionId, institutionCode, canManage }: Props) {
  const queryClient = useQueryClient()
  const [selectedId, setSelectedId] = useState<Day1DatasetId>('HISTORICAL_RESULTS')
  const [importMode, setImportMode] = useState<'SAFE' | 'OVERWRITE'>('SAFE')
  const [fileName, setFileName] = useState('')
  const [stagedRows, setStagedRows] = useState<Day1PreviewRow[]>([])
  const [filter, setFilter] = useState<'ALL' | 'READY' | 'ERROR'>('ALL')
  const [isZipping, setIsZipping] = useState(false)
  const [isCommitting, setIsCommitting] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [commitSummary, setCommitSummary] = useState<CommitSummary | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const spec = useMemo(
    () => DAY1_DATASETS.find((d) => d.id === selectedId) ?? DAY1_DATASETS[0],
    [selectedId]
  )

  const readyRows = useMemo(() => stagedRows.filter((r) => r.status === 'READY'), [stagedRows])
  const errorRows = useMemo(() => stagedRows.filter((r) => r.status === 'ERROR'), [stagedRows])
  const visibleRows = useMemo(
    () => stagedRows.filter((r) => filter === 'ALL' || r.status === filter),
    [stagedRows, filter]
  )

  const handleDownloadKit = async () => {
    setIsZipping(true)
    try {
      await downloadDay1StarterKitZip(institutionCode)
    } finally {
      setIsZipping(false)
    }
  }

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setErrorMsg(null)
    setCommitSummary(null)
    setFileName(file.name)

    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: 'greedy',
      complete: (results) => {
        if (!results.data || results.data.length === 0) {
          setErrorMsg('The uploaded CSV contains no data rows.')
          setStagedRows([])
          return
        }
        const validated = validateDay1Rows(selectedId, results.data)
        setStagedRows(validated)
      },
      error: (err) => {
        setErrorMsg(err.message || 'CSV parse error')
        setStagedRows([])
      },
    })
    e.target.value = ''
  }

  const handleCommit = async () => {
    if (!canManage || readyRows.length === 0) return
    setErrorMsg(null)
    setCommitSummary(null)
    setIsCommitting(true)

    const rpcName = RPC_BY_DATASET[selectedId]
    const chunkSize = 200
    let imported = 0
    let updated = 0
    let skipped = 0
    let failed = errorRows.length
    const serverErrors: Array<{ rowNumber: number; raw: Record<string, string>; message: string }> = errorRows.map(
      (r) => ({ rowNumber: r.rowNumber, raw: r.raw, message: r.message })
    )

    const rawByRowNum = new Map(stagedRows.map((r) => [r.rowNumber, r.raw]))
    setProgress({ done: 0, total: readyRows.length })

    try {
      for (let i = 0; i < readyRows.length; i += chunkSize) {
        const chunk = readyRows.slice(i, i + chunkSize)
        const payloadRows = chunk.map((r) => ({
          ...r.normalized,
          _row_number: r.rowNumber,
        }))

        const { data, error } = await supabase.rpc(rpcName, {
          p_institution_id: institutionId,
          p_import_mode: importMode,
          p_rows: payloadRows,
        })
        if (error) throw error

        const res = data as {
          imported?: number
          updated?: number
          skipped?: number
          failed?: number
          errors?: ServerBatchError[]
        }

        imported += Number(res?.imported ?? 0)
        updated += Number(res?.updated ?? 0)
        skipped += Number(res?.skipped ?? 0)
        failed += Number(res?.failed ?? 0)

        for (const se of res?.errors ?? []) {
          serverErrors.push({
            rowNumber: se.row_number,
            raw: rawByRowNum.get(se.row_number) ?? {},
            message: se.reason,
          })
        }

        setProgress({ done: Math.min(readyRows.length, i + chunk.length), total: readyRows.length })
      }

      setCommitSummary({ imported, updated, skipped, failed, serverErrors })
      queryClient.invalidateQueries({ queryKey: ['day1_readiness_snapshot', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['reconciliation-stats', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-institution'] })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Batch commit failed')
    } finally {
      setIsCommitting(false)
    }
  }

  return (
    <div className="space-y-5 text-xs">
      <Day1ReadinessPanel institutionId={institutionId} />

      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Standardized Day-1 CSV Template Pack (KISS — Fill &amp; Upload)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Download all 7 Excel-ready UTF-8-SIG templates + order guide in one ZIP. Hand them to Exam Section, HODs,
            and Accounts to migrate an entire college cleanly on Day 1.
          </p>
        </div>
        <button
          type="button"
          disabled={isZipping}
          onClick={handleDownloadKit}
          className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          <FileArchive className="h-4 w-4" />
          {isZipping ? 'Building ZIP...' : 'Download Full Day-1 Starter Kit (.zip)'}
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">
              1. Select Day-1 Sync Dataset (After Base Programs / Courses / Staff / Students)
            </label>
            <select
              value={selectedId}
              onChange={(e) => {
                setSelectedId(e.target.value as Day1DatasetId)
                setStagedRows([])
                setCommitSummary(null)
                setErrorMsg(null)
                setFileName('')
              }}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
            >
              {DAY1_DATASETS.map((d) => (
                <option key={d.id} value={d.id}>
                  Step {d.step}: {d.title}
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500 mt-1.5">{spec.description}</p>
            <p className="text-[11px] text-indigo-800 bg-indigo-50/70 border border-indigo-200 rounded px-2.5 py-1.5 mt-2">
              <strong>Format Rule:</strong> {spec.notes}
            </p>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">2. Conflict Behavior</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setImportMode('SAFE')}
                className={cn(
                  'px-3 py-2 rounded-md border text-xs font-semibold transition',
                  importMode === 'SAFE'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                )}
              >
                Safe Mode (New Only)
              </button>
              <button
                type="button"
                onClick={() => setImportMode('OVERWRITE')}
                className={cn(
                  'px-3 py-2 rounded-md border text-xs font-semibold transition',
                  importMode === 'OVERWRITE'
                    ? 'border-amber-600 bg-amber-50 text-amber-800'
                    : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                )}
              >
                Overwrite Legacy
              </button>
            </div>
            <p className="text-[11px] text-slate-500 mt-1.5">
              {importMode === 'SAFE'
                ? 'Skips records already in Mango Tree — safe to re-run.'
                : 'Updates existing records (strictly blocks overwriting locked live exam cycles).'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => downloadDay1CsvTemplate(spec)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" /> Download {spec.shortLabel} CSV Template
          </button>

          {canManage && (
            <label className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer">
              <Upload className="h-4 w-4" /> Upload &amp; Pre-Validate CSV
              <input type="file" accept=".csv,text/csv" onChange={handleFileUpload} className="hidden" />
            </label>
          )}

          {fileName && <span className="text-slate-500 font-mono">Loaded: {fileName}</span>}
        </div>

        {errorMsg && (
          <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 p-3 text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" /> {errorMsg}
          </div>
        )}

        {commitSummary && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2 text-emerald-950">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Migration Complete: {commitSummary.imported} inserted · {commitSummary.updated} updated ·{' '}
                {commitSummary.skipped} skipped · {commitSummary.failed} failed
              </p>
              {commitSummary.serverErrors.length > 0 && (
                <button
                  type="button"
                  onClick={() => downloadErrorFixCsv(spec, commitSummary.serverErrors)}
                  className="inline-flex items-center gap-1 rounded bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-700"
                >
                  <Download className="h-3.5 w-3.5" /> Download Failed Rows Fix-CSV ({commitSummary.serverErrors.length})
                </button>
              )}
            </div>
            {commitSummary.serverErrors.length > 0 && (
              <ul className="text-[11px] text-red-800 space-y-0.5 max-h-28 overflow-y-auto bg-white/80 rounded p-2 border border-red-200">
                {commitSummary.serverErrors.slice(0, 15).map((e, i) => (
                  <li key={i}>
                    Row {e.rowNumber}: {e.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {stagedRows.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
          <div className="p-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setFilter('ALL')}
                className={cn(
                  'rounded-full px-3 py-1 font-semibold border',
                  filter === 'ALL' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300'
                )}
              >
                All ({stagedRows.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('READY')}
                className={cn(
                  'rounded-full px-3 py-1 font-semibold border',
                  filter === 'READY'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-emerald-700 border-emerald-300'
                )}
              >
                Ready ({readyRows.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('ERROR')}
                className={cn(
                  'rounded-full px-3 py-1 font-semibold border',
                  filter === 'ERROR' ? 'bg-red-600 text-white border-red-600' : 'bg-white text-red-700 border-red-300'
                )}
              >
                Format Errors ({errorRows.length})
              </button>
              {errorRows.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    downloadErrorFixCsv(
                      spec,
                      errorRows.map((r) => ({ rowNumber: r.rowNumber, raw: r.raw, message: r.message }))
                    )
                  }
                  className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-2.5 py-1 font-semibold text-red-700 hover:bg-red-100"
                >
                  <Download className="h-3.5 w-3.5" /> Export Error Rows
                </button>
              )}
            </div>

            {canManage && (
              <button
                type="button"
                disabled={isCommitting || readyRows.length === 0}
                onClick={handleCommit}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5" />
                {isCommitting && progress
                  ? `Importing ${progress.done}/${progress.total}...`
                  : `Commit ${readyRows.length} Valid Row${readyRows.length === 1 ? '' : 's'}`}
              </button>
            )}
          </div>

          <div className="overflow-x-auto max-h-80">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                <tr>
                  <th className="px-3 py-2 w-16">Row</th>
                  <th className="px-3 py-2 w-24">Status</th>
                  <th className="px-3 py-2">Validated Summary / Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleRows.slice(0, 150).map((r) => (
                  <tr key={r.rowNumber} className={r.status === 'ERROR' ? 'bg-red-50/40' : ''}>
                    <td className="px-3 py-2 font-mono text-slate-500">#{r.rowNumber}</td>
                    <td className="px-3 py-2">
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10px] font-bold',
                          r.status === 'READY' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'
                        )}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-800">{r.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {visibleRows.length > 150 && (
            <p className="px-3 py-2 text-[11px] text-slate-500 bg-slate-50 border-t border-slate-200">
              Showing first 150 of {visibleRows.length} staged rows (all {readyRows.length} valid rows will be committed).
            </p>
          )}
        </div>
      )}
    </div>
  )
}
