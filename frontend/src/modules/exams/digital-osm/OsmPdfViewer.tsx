import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import type { RenderTask } from 'pdfjs-dist/types/src/display/api'
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderOpen,
  Hand,
  HelpCircle,
  Loader2,
  Minus,
  RotateCw,
  ShieldCheck,
  Stamp,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type {
  BlindOsmBundleMeta,
  BlindOsmScriptMeta,
  BookletSourceAdapter,
  OsmAnnotation,
  OsmStampTool,
} from './types'
import { resolveBlindPageList } from './osmHelpers'
import { destroyPdfDocument, loadPdfDocumentFromFile, renderPdfPageToCanvas, type LoadedPdfDoc } from './pdfScanEngine'
import {
  createLocalFolderAdapterFromFileList,
  createSinglePdfFileAdapter,
  pickLocalScansFolder,
  supportsDirectoryPicker,
} from './localFolderAdapter'
import { cn } from '@/utils/cn'

interface Props {
  bundleCode: string
  courseCode: string
  osmMeta: BlindOsmBundleMeta | null
  osmMetaError: string | null
  activeScriptMeta: BlindOsmScriptMeta | null
  activeDummyCode: string
  isBundleLocked: boolean
  sourceAdapter: BookletSourceAdapter | null
  onChangeSourceAdapter: (adapter: BookletSourceAdapter) => void
  visitedPages: number[]
  annotations: OsmAnnotation[]
  onVisitPage: (relativePage: number) => void
  onUpdateAnnotations: (next: OsmAnnotation[]) => void
}

export function OsmPdfViewer({
  bundleCode,
  courseCode,
  osmMeta,
  osmMetaError,
  activeScriptMeta,
  activeDummyCode,
  isBundleLocked,
  sourceAdapter,
  onChangeSourceAdapter,
  visitedPages,
  annotations,
  onVisitPage,
  onUpdateAnnotations,
}: Props) {
  const folderInputRef = useRef<HTMLInputElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const renderTaskRef = useRef<RenderTask | null>(null)
  const pdfDocRef = useRef<LoadedPdfDoc | null>(null)

  const [loadedFileName, setLoadedFileName] = useState<string | null>(null)
  const [pdfReady, setPdfReady] = useState(false)
  const [pdfError, setPdfError] = useState<string | null>(null)
  const [isLoadingPdf, setIsLoadingPdf] = useState(false)
  const [isRenderingPage, setIsRenderingPage] = useState(false)

  const [relativePageIdx, setRelativePageIdx] = useState(0)
  const [zoom, setZoom] = useState(1.1)
  const [rotation, setRotation] = useState(0)
  const [activeTool, setActiveTool] = useState<OsmStampTool>('TICK')
  const [stampLabel, setStampLabel] = useState('Q1a: ')
  const [canvasDims, setCanvasDims] = useState({ width: 0, height: 0 })

  // Strictly blind evaluatable pages [scan_page_start .. scan_page_end] — Page 1 is never included
  const blindPages = useMemo(
    () => resolveBlindPageList(activeScriptMeta?.scan_page_start, activeScriptMeta?.scan_page_end),
    [activeScriptMeta?.scan_page_start, activeScriptMeta?.scan_page_end]
  )

  const currentRelPage = relativePageIdx + 1
  const currentPdfPage = blindPages[relativePageIdx] ?? null
  const visitedSet = useMemo(() => new Set(visitedPages), [visitedPages])
  const pageAnnotations = useMemo(
    () => annotations.filter((a) => a.page === currentRelPage),
    [annotations, currentRelPage]
  )

  // Reset to blind page 1 when switching scripts
  useEffect(() => {
    setRelativePageIdx(0)
  }, [activeScriptMeta?.script_id])

  // Record visited page whenever evaluator opens a page
  useEffect(() => {
    if (blindPages.length > 0 && currentPdfPage !== null && pdfReady) {
      if (!visitedSet.has(currentRelPage)) {
        onVisitPage(currentRelPage)
      }
    }
  }, [blindPages.length, currentPdfPage, currentRelPage, pdfReady, visitedSet, onVisitPage])

  // Resolve and load local bundle PDF via pluggable BookletSourceAdapter
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      if (!sourceAdapter) {
        setPdfReady(false)
        setLoadedFileName(null)
        return
      }
      setIsLoadingPdf(true)
      setPdfError(null)
      try {
        const file = await sourceAdapter.resolveBundleFile({
          bundleCode,
          courseCode,
          scanFileName: osmMeta?.bundle.scan_file_name,
        })
        if (cancelled) return
        if (!file) {
          destroyPdfDocument(pdfDocRef.current)
          pdfDocRef.current = null
          setPdfReady(false)
          setLoadedFileName(null)
          setPdfError(
            `Bundle PDF not found in "${sourceAdapter.label}". Expected "${osmMeta?.bundle.scan_file_name || `${bundleCode}.pdf`}".`
          )
          return
        }
        destroyPdfDocument(pdfDocRef.current)
        const doc = await loadPdfDocumentFromFile(file)
        if (cancelled) {
          destroyPdfDocument(doc)
          return
        }
        pdfDocRef.current = doc
        setLoadedFileName(file.name)
        setPdfReady(true)
      } catch (err) {
        if (!cancelled) {
          setPdfReady(false)
          setPdfError(err instanceof Error ? err.message : 'Could not open local bundle PDF.')
        }
      } finally {
        if (!cancelled) setIsLoadingPdf(false)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [sourceAdapter, bundleCode, courseCode, osmMeta?.bundle.scan_file_name])

  // Render active blind PDF page to canvas
  useEffect(() => {
    let cancelled = false
    const draw = async () => {
      const pdf = pdfDocRef.current
      const canvas = canvasRef.current
      if (!pdf || !canvas || !pdfReady || currentPdfPage === null) return
      if (currentPdfPage > pdf.numPages) {
        setPdfError(`Indexed page ${currentPdfPage} exceeds loaded PDF page count (${pdf.numPages}).`)
        return
      }
      setIsRenderingPage(true)
      try {
        const dims = await renderPdfPageToCanvas({
          pdf,
          pageNumber: currentPdfPage,
          canvas,
          scale: zoom,
          rotation,
          activeTaskRef: renderTaskRef,
        })
        if (!cancelled) setCanvasDims(dims)
      } catch (err) {
        if (!cancelled && err instanceof Error && err.name !== 'RenderingCancelledException') {
          setPdfError(err.message)
        }
      } finally {
        if (!cancelled) setIsRenderingPage(false)
      }
    }
    void draw()
    return () => {
      cancelled = true
    }
  }, [pdfReady, currentPdfPage, zoom, rotation])

  const handleConnectFolder = async () => {
    if (supportsDirectoryPicker()) {
      try {
        const adapter = await pickLocalScansFolder()
        onChangeSourceAdapter(adapter)
      } catch (err) {
        if (err instanceof Error && err.name !== 'AbortError') {
          setPdfError(err.message)
        }
      }
    } else {
      folderInputRef.current?.click()
    }
  }

  const handleOverlayClick = (e: MouseEvent<SVGSVGElement>) => {
    if (isBundleLocked || activeTool === 'PAN' || !currentPdfPage) return
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const x = Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / rect.width))
    const y = Math.max(0.02, Math.min(0.98, (e.clientY - rect.top) / rect.height))

    const newAnn: OsmAnnotation = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      page: currentRelPage,
      type: activeTool,
      x: Number(x.toFixed(4)),
      y: Number(y.toFixed(4)),
      label: activeTool === 'MARK' ? stampLabel.trim() || 'M' : undefined,
    }
    onUpdateAnnotations([...annotations, newAnn])
  }

  const handleUndoPageStamp = () => {
    const revIdx = [...annotations].reverse().findIndex((a) => a.page === currentRelPage)
    if (revIdx < 0) return
    const realIdx = annotations.length - 1 - revIdx
    onUpdateAnnotations([...annotations.slice(0, realIdx), ...annotations.slice(realIdx + 1)])
  }

  const handleClearPageStamps = () => {
    onUpdateAnnotations(annotations.filter((a) => a.page !== currentRelPage))
  }

  const unvisitedCount = Math.max(0, blindPages.length - visitedSet.size)

  return (
    <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-white overflow-hidden flex flex-col shadow-xs">
      {/* Top Local-Folder & Viewer Toolbar */}
      <div className="px-3 py-2 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 border border-emerald-400/40 px-2 py-0.5 text-[11px] font-bold text-emerald-200">
            <ShieldCheck className="h-3.5 w-3.5" />
            Page-1 Blind
          </span>
          <span className="font-mono font-bold text-amber-300">{activeDummyCode}</span>
          {loadedFileName && (
            <span className="text-[11px] text-slate-300 truncate max-w-[180px]" title={loadedFileName}>
              {loadedFileName}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={folderInputRef}
            type="file"
            multiple
            // @ts-expect-error webkitdirectory is supported in Chromium/Safari/Firefox
            webkitdirectory=""
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onChangeSourceAdapter(createLocalFolderAdapterFromFileList(e.target.files))
              }
              e.target.value = ''
            }}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) onChangeSourceAdapter(createSinglePdfFileAdapter(f))
              e.target.value = ''
            }}
          />
          <button
            type="button"
            onClick={() => void handleConnectFolder()}
            className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            {sourceAdapter?.kind === 'LOCAL_FOLDER' ? `Folder (${sourceAdapter.fileCount} PDFs)` : 'Connect Scans Folder'}
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 rounded border border-slate-600 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
            title="Pick a single bundle PDF directly"
          >
            <FileText className="h-3.5 w-3.5" />
            Pick PDF
          </button>
        </div>
      </div>

      {/* Annotation & Zoom Controls */}
      <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'PAN', label: 'View', icon: Hand },
              { id: 'TICK', label: '✓', icon: Check },
              { id: 'CROSS', label: '✗', icon: X },
              { id: 'QUESTION', label: '?', icon: HelpCircle },
              { id: 'BLANK', label: 'Blank', icon: Minus },
              { id: 'MARK', label: 'Stamp', icon: Stamp },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              disabled={isBundleLocked && id !== 'PAN'}
              onClick={() => setActiveTool(id)}
              className={cn(
                'inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold transition disabled:opacity-40',
                activeTool === id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              )}
            >
              <Icon className="h-3 w-3" />
              {label}
            </button>
          ))}
          {activeTool === 'MARK' && !isBundleLocked && (
            <input
              type="text"
              value={stampLabel}
              onChange={(e) => setStampLabel(e.target.value)}
              placeholder="e.g. Q1a: 6"
              className="w-24 rounded border border-indigo-300 bg-white px-2 py-0.5 text-[11px] font-mono"
            />
          )}
          {pageAnnotations.length > 0 && !isBundleLocked && (
            <>
              <button
                type="button"
                onClick={handleUndoPageStamp}
                title="Undo last stamp on this page"
                className="p-1 rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleClearPageStamps}
                title="Clear stamps on this page"
                className="p-1 rounded border border-slate-200 bg-white text-red-600 hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
            className="p-1 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            title="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="font-mono text-[11px] font-semibold text-slate-700 w-10 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
            className="p-1 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            title="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="p-1 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            title="Rotate 90°"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Main Split: Page Rail + Canvas */}
      {osmMetaError ? (
        <div className="p-6 text-center text-xs text-amber-900 bg-amber-50 space-y-2">
          <AlertTriangle className="h-5 w-5 mx-auto text-amber-600" />
          <p className="font-semibold">{osmMetaError}</p>
        </div>
      ) : blindPages.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-600 space-y-2">
          <AlertTriangle className="h-6 w-6 mx-auto text-amber-500" />
          <p className="font-semibold text-slate-800">
            This bundle has not been scan-indexed yet for Digital Evaluation.
          </p>
          <p>
            Go to <strong>Bundles &amp; Decoding → Scan Index (OSM)</strong> on bundle{' '}
            <span className="font-mono font-bold">{bundleCode}</span>, scan the Page-1 barcodes once, and save the blind index to Supabase.
          </p>
        </div>
      ) : !sourceAdapter ? (
        <div className="p-8 text-center text-xs text-slate-600 space-y-3">
          <FolderOpen className="h-7 w-7 mx-auto text-indigo-500" />
          <p className="font-semibold text-slate-800">
            Bundle is indexed ({blindPages.length} blind pages for {activeDummyCode}). Connect your local Scans folder to view.
          </p>
          <p className="text-[11px] text-slate-500">
            Expected PDF: <span className="font-mono font-semibold">{osmMeta?.bundle.scan_file_name || `${bundleCode}.pdf`}</span> (local read only — zero server upload).
          </p>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              onClick={() => void handleConnectFolder()}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <FolderOpen className="h-4 w-4" />
              Connect Local Scans Folder
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FileText className="h-4 w-4" />
              Pick Single Bundle PDF
            </button>
          </div>
        </div>
      ) : pdfError ? (
        <div className="p-6 text-center text-xs text-red-700 bg-red-50 space-y-2">
          <AlertTriangle className="h-5 w-5 mx-auto text-red-600" />
          <p className="font-semibold">{pdfError}</p>
        </div>
      ) : (
        <div className="flex flex-1 min-h-[560px] max-h-[76vh]">
          {/* Vertical Blind Page Rail */}
          <div className="w-20 shrink-0 border-r border-slate-200 bg-slate-50 flex flex-col">
            <div className="p-2 border-b border-slate-200 text-center">
              <p className="text-[10px] font-bold text-slate-700">Pages</p>
              <p className="text-[10px] font-mono text-emerald-700 font-semibold">
                {visitedSet.size}/{blindPages.length}
              </p>
            </div>
            <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
              {blindPages.map((_pdfPg, idx) => {
                const rel = idx + 1
                const isCur = idx === relativePageIdx
                const isVis = visitedSet.has(rel)
                const annCnt = annotations.filter((a) => a.page === rel).length
                return (
                  <button
                    key={rel}
                    type="button"
                    onClick={() => setRelativePageIdx(idx)}
                    className={cn(
                      'w-full rounded px-1.5 py-1.5 text-[11px] font-mono font-semibold flex items-center justify-between transition',
                      isCur
                        ? 'bg-indigo-600 text-white'
                        : isVis
                          ? 'bg-emerald-50 border border-emerald-200 text-emerald-900 hover:bg-emerald-100'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                    )}
                  >
                    <span>P{rel}</span>
                    {annCnt > 0 && (
                      <span
                        className={cn(
                          'rounded-full px-1 text-[9px] font-bold',
                          isCur ? 'bg-amber-400 text-slate-900' : 'bg-amber-100 text-amber-900'
                        )}
                      >
                        {annCnt}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          {/* PDF Canvas + SVG Non-Destructive Overlay */}
          <div className="flex-1 flex flex-col bg-slate-200/70 overflow-hidden">
            <div className="flex-1 overflow-auto p-4 flex justify-center items-start">
              {isLoadingPdf ? (
                <div className="py-16 flex items-center gap-2 text-xs text-slate-600">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                  Loading local bundle PDF...
                </div>
              ) : (
                <div
                  className="relative inline-block shadow-lg bg-white"
                  style={{
                    width: canvasDims.width > 0 ? canvasDims.width : undefined,
                    height: canvasDims.height > 0 ? canvasDims.height : undefined,
                  }}
                >
                  <canvas ref={canvasRef} className="block" />
                  {isRenderingPage && (
                    <div className="absolute inset-0 bg-white/50 flex items-center justify-center">
                      <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
                    </div>
                  )}
                  {canvasDims.width > 0 && canvasDims.height > 0 && (
                    <svg
                      viewBox={`0 0 ${canvasDims.width} ${canvasDims.height}`}
                      onClick={handleOverlayClick}
                      className={cn(
                        'absolute inset-0 w-full h-full select-none',
                        activeTool === 'PAN' || isBundleLocked ? 'cursor-default' : 'cursor-crosshair'
                      )}
                    >
                      {pageAnnotations.map((ann) => {
                        const cx = ann.x * canvasDims.width
                        const cy = ann.y * canvasDims.height
                        if (ann.type === 'TICK') {
                          return (
                            <text
                              key={ann.id}
                              x={cx}
                              y={cy}
                              fill="#16a34a"
                              fontSize="26"
                              fontWeight="900"
                              textAnchor="middle"
                              dominantBaseline="middle"
                            >
                              ✓
                            </text>
                          )
                        }
                        if (ann.type === 'CROSS') {
                          return (
                            <text
                              key={ann.id}
                              x={cx}
                              y={cy}
                              fill="#dc2626"
                              fontSize="24"
                              fontWeight="900"
                              textAnchor="middle"
                              dominantBaseline="middle"
                            >
                              ✗
                            </text>
                          )
                        }
                        if (ann.type === 'QUESTION') {
                          return (
                            <text
                              key={ann.id}
                              x={cx}
                              y={cy}
                              fill="#d97706"
                              fontSize="24"
                              fontWeight="900"
                              textAnchor="middle"
                              dominantBaseline="middle"
                            >
                              ?
                            </text>
                          )
                        }
                        if (ann.type === 'BLANK') {
                          return (
                            <g key={ann.id} transform={`translate(${cx - 46}, ${cy - 12})`}>
                              <rect width="92" height="24" rx="4" fill="#fee2e2" stroke="#dc2626" strokeWidth="1.5" />
                              <text x="46" y="16" fill="#991b1b" fontSize="11" fontWeight="800" textAnchor="middle">
                                BLANK PAGE
                              </text>
                            </g>
                          )
                        }
                        const txt = ann.label || 'M'
                        const boxW = Math.max(46, txt.length * 8 + 14)
                        return (
                          <g key={ann.id} transform={`translate(${cx - boxW / 2}, ${cy - 13})`}>
                            <rect width={boxW} height="26" rx="13" fill="#dc2626" opacity="0.92" />
                            <text x={boxW / 2} y="17" fill="#ffffff" fontSize="12" fontWeight="800" textAnchor="middle">
                              {txt}
                            </text>
                          </g>
                        )
                      })}
                    </svg>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Page Navigation Strip */}
            <div className="px-3 py-2 bg-white border-t border-slate-200 flex items-center justify-between text-xs">
              <button
                type="button"
                disabled={relativePageIdx <= 0}
                onClick={() => setRelativePageIdx((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev Page
              </button>
              <div className="text-center">
                <span className="font-mono font-bold text-slate-900">
                  Page {currentRelPage} of {blindPages.length}
                </span>
                {unvisitedCount > 0 ? (
                  <span className="ml-2 text-[11px] font-semibold text-amber-700">
                    ({unvisitedCount} unvisited)
                  </span>
                ) : (
                  <span className="ml-2 text-[11px] font-semibold text-emerald-700">
                    All pages reviewed ✓
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={relativePageIdx >= blindPages.length - 1}
                onClick={() => setRelativePageIdx((i) => Math.min(blindPages.length - 1, i + 1))}
                className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Next Page <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
