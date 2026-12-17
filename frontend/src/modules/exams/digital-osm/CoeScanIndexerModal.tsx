import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Barcode,
  CheckCircle2,
  FileUp,
  GitMerge,
  Loader2,
  Lock,
  Scissors,
  X,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { OpenBookSelect, type OpenBookOption } from '@/components/OpenBookSelect'
import type { ExamScriptBundle } from '@/types/exams'
import type { DetectedBookletSegment, ScanOrderMode } from './types'
import {
  buildFixedPageSegments,
  buildSegmentsFromCoverPages,
  mergeSegmentWithPrevious,
  orderScriptsForScanning,
  splitSegmentAtPage,
  validateSegmentsAgainstScripts,
  type IndexableBundleScript,
} from './osmHelpers'
import {
  destroyPdfDocument,
  loadPdfDocumentFromFile,
  renderCoverTopPreview,
  scanBundlePdfForBarcodes,
  type LoadedPdfDoc,
} from './pdfScanEngine'
import { cn } from '@/utils/cn'

interface Props {
  institutionId: string
  cycleId: string
  bundle: ExamScriptBundle
  onClose: () => void
  onIndexed: (summary: string) => void
}

const ORDER_MODE_OPTIONS: OpenBookOption[] = [
  {
    value: 'USN_ORDER',
    label: 'Form A / USN Order (Recommended — no physical shuffling)',
    folder: 'Physical Stack Order',
  },
  {
    value: 'DUMMY_ORDER',
    label: 'Dummy Code / Pocket Sequence Order',
    folder: 'Physical Stack Order',
  },
]

const DETECT_MODE_OPTIONS: OpenBookOption[] = [
  {
    value: 'BARCODE',
    label: 'Auto-Detect Page-1 Booklet Barcodes (Variable Page Support)',
    folder: 'Booklet Boundary Detection',
  },
  {
    value: 'FIXED',
    label: 'Fixed Page Count per Booklet (Fallback)',
    folder: 'Booklet Boundary Detection',
  },
]

export function CoeScanIndexerModal({
  institutionId,
  cycleId,
  bundle,
  onClose,
  onIndexed,
}: Props) {
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const abortRef = useRef(false)
  const pdfRef = useRef<LoadedPdfDoc | null>(null)

  const [orderMode, setOrderMode] = useState<ScanOrderMode>('USN_ORDER')
  const [detectMode, setDetectMode] = useState<'BARCODE' | 'FIXED'>('BARCODE')
  const [minGapPages, setMinGapPages] = useState('4')
  const [fixedPagesPerBooklet, setFixedPagesPerBooklet] = useState('24')

  const [pdfFile, setPdfFile] = useState<File | null>(null)
  const [totalPages, setTotalPages] = useState(0)
  const [isScanning, setIsScanning] = useState(false)
  const [scanProgress, setScanProgress] = useState({ done: 0, total: 0, found: 0 })
  const [segments, setSegments] = useState<DetectedBookletSegment[]>([])
  const [scanError, setScanError] = useState<string | null>(null)
  const [splitTargetIdx, setSplitTargetIdx] = useState<number | null>(null)
  const [splitPageInput, setSplitPageInput] = useState('')

  useEffect(() => {
    return () => {
      abortRef.current = true
      destroyPdfDocument(pdfRef.current)
    }
  }, [])

  // Fetch COE-only bundle scripts (USN + Dummy Code) for alignment verification
  const { data: rawScripts = [], isLoading: loadingScripts } = useQuery<IndexableBundleScript[]>({
    queryKey: ['coe_scan_index_scripts', institutionId, bundle.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('exam_bundle_scripts')
        .select('id, script_sequence, dummy_code, is_absent, is_malpractice, students(registration_number, full_name)')
        .eq('institution_id', institutionId)
        .eq('bundle_id', bundle.id)
        .order('script_sequence', { ascending: true })
      if (error) throw error
      return (data ?? []).map((row) => {
        const stuRaw = row.students as
          | { registration_number: string; full_name: string }
          | Array<{ registration_number: string; full_name: string }>
          | null
        const stu = Array.isArray(stuRaw) ? stuRaw[0] : stuRaw
        return {
          id: row.id as string,
          script_sequence: Number(row.script_sequence),
          dummy_code: row.dummy_code as string,
          student_reg_no: stu?.registration_number ?? '—',
          student_name: stu?.full_name ?? '—',
          is_absent: Boolean(row.is_absent),
          is_malpractice: Boolean(row.is_malpractice),
        }
      })
    },
  })

  const orderedScripts = useMemo(
    () => orderScriptsForScanning(rawScripts, orderMode),
    [rawScripts, orderMode]
  )

  const validation = useMemo(
    () => validateSegmentsAgainstScripts(segments, orderedScripts.length),
    [segments, orderedScripts.length]
  )

  const runDetection = async (file: File, mode: 'BARCODE' | 'FIXED') => {
    setScanError(null)
    setIsScanning(true)
    abortRef.current = false
    setSegments([])
    try {
      destroyPdfDocument(pdfRef.current)
      const pdf = await loadPdfDocumentFromFile(file)
      pdfRef.current = pdf
      setTotalPages(pdf.numPages)

      if (mode === 'FIXED') {
        const step = Math.max(2, Number(fixedPagesPerBooklet) || 24)
        const fixedSegs = buildFixedPageSegments(pdf.numPages, step)
        const withPreviews: DetectedBookletSegment[] = []
        for (let i = 0; i < fixedSegs.length; i += 1) {
          if (abortRef.current) break
          const s = fixedSegs[i]
          const preview = await renderCoverTopPreview(pdf, s.coverPage)
          withPreviews.push({ ...s, coverPreviewDataUrl: preview })
          setScanProgress({ done: i + 1, total: fixedSegs.length, found: i + 1 })
        }
        setSegments(withPreviews)
      } else {
        setScanProgress({ done: 0, total: pdf.numPages, found: 0 })
        const hits = await scanBundlePdfForBarcodes({
          pdf,
          onProgress: (done, total, found) => setScanProgress({ done, total, found }),
          shouldAbort: () => abortRef.current,
        })
        const minGap = Math.max(2, Number(minGapPages) || 4)
        const built = buildSegmentsFromCoverPages(hits, pdf.numPages, minGap)
        setSegments(built)
        if (built.length === 0) {
          setScanError(
            'No Page-1 barcodes were detected in this PDF. Try switching to Fixed Page Count mode or scanning at 150–200 DPI grayscale.'
          )
        }
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Failed to inspect PDF file.')
    } finally {
      setIsScanning(false)
    }
  }

  const handleSplitConfirm = async (idx: number) => {
    const splitAt = Number(splitPageInput)
    if (!Number.isFinite(splitAt)) return
    const next = splitSegmentAtPage(segments, idx, splitAt)
    if (next.length !== segments.length && pdfRef.current) {
      const preview = await renderCoverTopPreview(pdfRef.current, splitAt)
      next[idx + 1] = { ...next[idx + 1], coverPreviewDataUrl: preview }
    }
    setSegments(next)
    setSplitTargetIdx(null)
    setSplitPageInput('')
  }

  const saveIndexMutation = useMutation({
    mutationFn: async () => {
      if (!pdfFile || totalPages < 2) throw new Error('Select and scan a bundle PDF first.')
      if (segments.length !== orderedScripts.length) {
        throw new Error(
          `Count mismatch: detected ${segments.length} booklets in PDF, but bundle expects ${orderedScripts.length} present scripts. Use Split or Merge before locking.`
        )
      }
      const ranges = orderedScripts.map((script, idx) => {
        const seg = segments[idx]
        return {
          script_id: script.id,
          scan_cover_page: seg.coverPage,
          scan_page_start: seg.pageStart,
          scan_page_end: seg.pageEnd,
          booklet_barcode: seg.barcodeValue,
        }
      })

      const { data, error } = await supabase.rpc('save_bundle_scan_index', {
        p_institution_id: institutionId,
        p_bundle_id: bundle.id,
        p_scan_file_name: pdfFile.name,
        p_scan_total_pages: totalPages,
        p_scan_order_mode: orderMode,
        p_script_ranges: ranges,
      })
      if (error) throw error
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_script_bundles', institutionId, cycleId] })
      queryClient.invalidateQueries({ queryKey: ['blind_osm_bundle_meta', institutionId, bundle.id] })
      onIndexed(
        `Indexed ${bundle.bundle_code} (${orderedScripts.length} booklets from ${pdfFile?.name}, Page-1 covers strictly hidden from evaluators).`
      )
      onClose()
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to save scan index to Supabase.'
      if (msg.includes('save_bundle_scan_index')) {
        setScanError(
          'Database RPC save_bundle_scan_index not found. Please run supabase/migrations/0071_digital_osm_scan_index.sql in Supabase SQL Editor first.'
        )
      } else {
        setScanError(msg)
      }
    },
  })

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 bg-slate-900 text-white">
          <div className="flex items-center gap-2.5">
            <Barcode className="h-5 w-5 text-amber-300" />
            <div>
              <h3 className="text-sm font-bold">
                COE Scan Indexer (Page-1 Barcode → Blind OSM) — {bundle.bundle_code}
              </h3>
              <p className="text-[11px] text-slate-300">
                {bundle.effective_course_code} · {bundle.program_code} · Expected {orderedScripts.length} present booklet(s) · Page 1 is strictly hidden from evaluators
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              abortRef.current = true
              onClose()
            }}
            className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Config Bar */}
        <div className="p-4 border-b border-slate-200 bg-slate-50 space-y-3 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-4">
              <label className="block font-semibold text-slate-700 mb-1">1. Physical Stack Order</label>
              <OpenBookSelect
                value={orderMode}
                onChange={(v) => setOrderMode((v || 'USN_ORDER') as ScanOrderMode)}
                options={ORDER_MODE_OPTIONS}
                allowClear={false}
                searchPlaceholder="Select scan order..."
              />
            </div>
            <div className="md:col-span-4">
              <label className="block font-semibold text-slate-700 mb-1">2. Page-1 Detection Mode</label>
              <OpenBookSelect
                value={detectMode}
                onChange={(v) => setDetectMode((v || 'BARCODE') as 'BARCODE' | 'FIXED')}
                options={DETECT_MODE_OPTIONS}
                allowClear={false}
                searchPlaceholder="Select detection mode..."
              />
            </div>
            <div className="md:col-span-2">
              {detectMode === 'BARCODE' ? (
                <>
                  <label className="block font-semibold text-slate-700 mb-1">Min Pages/Booklet</label>
                  <input
                    type="number"
                    min={2}
                    max={40}
                    value={minGapPages}
                    onChange={(e) => setMinGapPages(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                  />
                </>
              ) : (
                <>
                  <label className="block font-semibold text-slate-700 mb-1">Pages / Booklet</label>
                  <input
                    type="number"
                    min={2}
                    max={64}
                    value={fixedPagesPerBooklet}
                    onChange={(e) => setFixedPagesPerBooklet(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                  />
                </>
              )}
            </div>
            <div className="md:col-span-2 flex items-end">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) {
                    setPdfFile(f)
                    void runDetection(f, detectMode)
                  }
                  e.target.value = ''
                }}
              />
              <button
                type="button"
                disabled={isScanning || loadingScripts}
                onClick={() => fileInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                <FileUp className="h-3.5 w-3.5" />
                {pdfFile ? 'Change PDF' : 'Pick Bundle PDF'}
              </button>
            </div>
          </div>

          {pdfFile && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-semibold text-slate-900">{pdfFile.name}</span>
                {totalPages > 0 && (
                  <span className="rounded bg-white border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    {totalPages} PDF pages
                  </span>
                )}
                {isScanning && (
                  <span className="inline-flex items-center gap-1.5 text-indigo-700 font-semibold">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Scanning page {scanProgress.done}/{scanProgress.total} ({scanProgress.found} Page-1 barcodes found)...
                  </span>
                )}
              </div>
              {!isScanning && (
                <button
                  type="button"
                  onClick={() => void runDetection(pdfFile, detectMode)}
                  className="rounded border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                >
                  Re-Scan with Current Settings
                </button>
              )}
            </div>
          )}

          {scanError && (
            <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
              {scanError}
            </div>
          )}

          {/* Count Gate Status Strip */}
          {!isScanning && pdfFile && segments.length > 0 && (
            <div
              className={cn(
                'flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs',
                validation.status === 'MATCH'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
              )}
            >
              <span className="inline-flex items-center gap-1.5 font-semibold">
                {validation.status === 'MATCH' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-700" />
                )}
                {validation.status === 'MATCH'
                  ? `Exact Count Match: ${segments.length} / ${orderedScripts.length} booklets aligned. Verify the Page-1 thumbnails below, then lock.`
                  : `Count Gate Blocked: Detected ${segments.length} booklets vs. ${orderedScripts.length} present scripts (median ${validation.medianPages} pages/booklet). Use Split or Merge ↑ on highlighted rows.`}
              </span>
              {validation.suspiciousIndices.length > 0 && (
                <span className="font-mono text-[11px]">
                  Check row(s): #{validation.suspiciousIndices.map((i) => i + 1).join(', #')}
                </span>
              )}
            </div>
          )}
        </div>

        {/* COE Visual Verification Strip Table */}
        <div className="flex-1 overflow-y-auto">
          {segments.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-500 space-y-2">
              <p className="font-semibold text-slate-700">
                Pick the continuous scanned PDF for bundle <span className="font-mono">{bundle.bundle_code}</span>.
              </p>
              <p>
                Nothing is uploaded to any server — the PDF is indexed locally on your PC, and only the verified page numbers (excluding Page 1) are saved to Supabase.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 text-slate-700 border-b border-slate-200 z-10">
                <tr>
                  <th className="px-3 py-2 font-semibold w-10">#</th>
                  <th className="px-3 py-2 font-semibold w-56">Page-1 Cover Crop (COE Check)</th>
                  <th className="px-3 py-2 font-semibold">Detected Barcode &amp; Blind Pages</th>
                  <th className="px-3 py-2 font-semibold">Assigned Student ({orderMode === 'USN_ORDER' ? 'USN Order' : 'Dummy Order'})</th>
                  <th className="px-3 py-2 font-semibold">Blind Dummy ID</th>
                  <th className="px-3 py-2 font-semibold text-right">Adjust</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {segments.map((seg, idx) => {
                  const assigned = orderedScripts[idx]
                  const isSuspicious = validation.suspiciousIndices.includes(idx)
                  const totalBookletPages = seg.pageEnd - seg.coverPage + 1
                  const blindPages = seg.pageEnd - seg.pageStart + 1
                  return (
                    <tr
                      key={`${seg.coverPage}-${seg.pageEnd}`}
                      className={cn(isSuspicious && 'bg-amber-50/70', !assigned && 'bg-red-50/50')}
                    >
                      <td className="px-3 py-2 font-mono font-bold text-slate-600">{idx + 1}</td>
                      <td className="px-3 py-2">
                        {seg.coverPreviewDataUrl ? (
                          <img
                            src={seg.coverPreviewDataUrl}
                            alt={`Cover P${seg.coverPage}`}
                            className="h-16 w-48 object-cover rounded border border-slate-300 bg-white"
                          />
                        ) : (
                          <span className="text-[11px] text-slate-400">Cover P{seg.coverPage}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 space-y-1">
                        <p className="font-mono text-[11px] font-semibold text-slate-900">
                          {seg.barcodeValue ? `Barcode: ${seg.barcodeValue}` : `(${seg.detectionMethod})`}
                        </p>
                        <p className="text-[11px] text-slate-600">
                          <span className="text-red-700 font-semibold">Hide P{seg.coverPage}</span> →{' '}
                          <span className="text-emerald-700 font-semibold">
                            Faculty P{seg.pageStart}–{seg.pageEnd} ({blindPages}p)
                          </span>
                          <span className="ml-1 text-slate-400">[{totalBookletPages}p total]</span>
                        </p>
                      </td>
                      <td className="px-3 py-2">
                        {assigned ? (
                          <div>
                            <p className="font-mono font-bold text-slate-900">{assigned.student_reg_no}</p>
                            <p className="text-[11px] text-slate-600 truncate max-w-[180px]">{assigned.student_name}</p>
                          </div>
                        ) : (
                          <span className="text-red-600 font-semibold">Extra booklet — Merge ↑</span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono font-bold text-indigo-800">
                        {assigned ? assigned.dummy_code : '—'}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          {splitTargetIdx === idx ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={seg.pageStart + 1}
                                max={seg.pageEnd - 1}
                                value={splitPageInput}
                                onChange={(e) => setSplitPageInput(e.target.value)}
                                placeholder={`P${seg.pageStart + 1}..${seg.pageEnd - 1}`}
                                className="w-20 rounded border border-indigo-300 px-1.5 py-0.5 text-[11px] font-mono"
                              />
                              <button
                                type="button"
                                onClick={() => void handleSplitConfirm(idx)}
                                className="rounded bg-indigo-600 px-2 py-0.5 text-[11px] font-semibold text-white"
                              >
                                Split
                              </button>
                              <button
                                type="button"
                                onClick={() => setSplitTargetIdx(null)}
                                className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px]"
                              >
                                ✕
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                title="Split missed booklet inside this page range"
                                onClick={() => {
                                  setSplitTargetIdx(idx)
                                  setSplitPageInput(String(Math.floor((seg.coverPage + seg.pageEnd + 1) / 2)))
                                }}
                                className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                              >
                                <Scissors className="h-3 w-3" /> Split
                              </button>
                              {idx > 0 && (
                                <button
                                  type="button"
                                  title="Merge stray split into previous booklet"
                                  onClick={() => setSegments(mergeSegmentWithPrevious(segments, idx))}
                                  className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                >
                                  <GitMerge className="h-3 w-3" /> Merge ↑
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-slate-200 bg-slate-50 text-xs">
          <span className="text-slate-600">
            Cover thumbnails exist only in COE memory during this verification step and are never stored or exposed to evaluators.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                isScanning ||
                saveIndexMutation.isPending ||
                validation.status !== 'MATCH' ||
                orderedScripts.length === 0
              }
              onClick={() => saveIndexMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              <Lock className="h-3.5 w-3.5" />
              {saveIndexMutation.isPending
                ? 'Saving Index to Supabase...'
                : `Approve & Save Blind Index (${orderedScripts.length} booklets)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
