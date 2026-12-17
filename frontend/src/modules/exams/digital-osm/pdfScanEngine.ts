import * as pdfjsLib from 'pdfjs-dist'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/types/src/display/api'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from '@zxing/library'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

export type LoadedPdfDoc = PDFDocumentProxy

export function destroyPdfDocument(pdf: PDFDocumentProxy | null | undefined): void {
  if (!pdf) return
  try {
    const doc = pdf as unknown as { destroy?: () => Promise<void>; cleanup?: () => Promise<void> }
    if (typeof doc.destroy === 'function') {
      void doc.destroy().catch(() => undefined)
    } else if (typeof doc.cleanup === 'function') {
      void doc.cleanup().catch(() => undefined)
    }
  } catch {
    // ignore teardown errors
  }
}

export async function loadPdfDocumentFromFile(file: File): Promise<PDFDocumentProxy> {
  const buf = await file.arrayBuffer()
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buf) })
  return loadingTask.promise
}

export async function renderPdfPageToCanvas(params: {
  pdf: PDFDocumentProxy
  pageNumber: number
  canvas: HTMLCanvasElement
  scale: number
  rotation?: number
  activeTaskRef?: { current: RenderTask | null }
}): Promise<{ width: number; height: number }> {
  const { pdf, pageNumber, canvas, scale, rotation = 0, activeTaskRef } = params
  if (activeTaskRef?.current) {
    try {
      activeTaskRef.current.cancel()
    } catch {
      // ignore cancellation error
    }
    activeTaskRef.current = null
  }

  const page = await pdf.getPage(pageNumber)
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const viewport = page.getViewport({ scale: scale * dpr, rotation })

  canvas.width = Math.max(1, Math.floor(viewport.width))
  canvas.height = Math.max(1, Math.floor(viewport.height))
  canvas.style.width = `${Math.floor(viewport.width / dpr)}px`
  canvas.style.height = `${Math.floor(viewport.height / dpr)}px`

  const ctx = canvas.getContext('2d', { willReadFrequently: false })
  if (!ctx) throw new Error('Could not acquire 2D canvas context.')

  const task = page.render({ canvasContext: ctx, viewport, canvas })
  if (activeTaskRef) activeTaskRef.current = task
  await task.promise
  if (activeTaskRef) activeTaskRef.current = null

  return {
    width: Math.floor(viewport.width / dpr),
    height: Math.floor(viewport.height / dpr),
  }
}

export async function renderCoverTopPreview(
  pdf: PDFDocumentProxy,
  pageNumber: number
): Promise<string | null> {
  try {
    const page = await pdf.getPage(pageNumber)
    const viewport = page.getViewport({ scale: 0.7 })
    const fullCanvas = document.createElement('canvas')
    fullCanvas.width = Math.max(1, Math.floor(viewport.width))
    fullCanvas.height = Math.max(1, Math.floor(viewport.height))
    const fctx = fullCanvas.getContext('2d')
    if (!fctx) return null
    await page.render({ canvasContext: fctx, viewport, canvas: fullCanvas }).promise

    const cropH = Math.max(60, Math.floor(fullCanvas.height * 0.34))
    const cropCanvas = document.createElement('canvas')
    cropCanvas.width = fullCanvas.width
    cropCanvas.height = cropH
    const cctx = cropCanvas.getContext('2d')
    if (!cctx) return null
    cctx.drawImage(fullCanvas, 0, 0, fullCanvas.width, cropH, 0, 0, fullCanvas.width, cropH)
    return cropCanvas.toDataURL('image/jpeg', 0.72)
  } catch {
    return null
  }
}

function buildZxingReader(): MultiFormatReader {
  const reader = new MultiFormatReader()
  const hints = new Map<DecodeHintType, unknown>()
  hints.set(DecodeHintType.TRY_HARDER, true)
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.CODE_93,
    BarcodeFormat.CODABAR,
    BarcodeFormat.ITF,
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.QR_CODE,
  ])
  reader.setHints(hints)
  return reader
}

function decodeRegionWithZxing(
  reader: MultiFormatReader,
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): string | null {
  if (w < 16 || h < 16) return null
  try {
    const img = ctx.getImageData(x, y, w, h)
    const data = img.data
    const lum = new Uint8ClampedArray(w * h)
    for (let i = 0, j = 0; i < data.length; i += 4, j += 1) {
      lum[j] = (data[i] + data[i + 1] + data[i + 1] + data[i + 2]) >> 2
    }
    const source = new RGBLuminanceSource(lum, w, h)
    const bitmap = new BinaryBitmap(new HybridBinarizer(source))
    const res = reader.decode(bitmap)
    const text = res.getText()?.trim()
    return text || null
  } catch {
    return null
  }
}

interface NativeBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>
}

function createNativeBarcodeDetector(): NativeBarcodeDetector | null {
  const Ctor = (
    window as unknown as {
      BarcodeDetector?: new (opts?: { formats?: string[] }) => NativeBarcodeDetector
    }
  ).BarcodeDetector
  if (!Ctor) return null
  try {
    return new Ctor({
      formats: ['code_128', 'code_39', 'code_93', 'codabar', 'itf', 'ean_13', 'ean_8', 'qr_code'],
    })
  } catch {
    try {
      return new Ctor()
    } catch {
      return null
    }
  }
}

export async function scanBundlePdfForBarcodes(params: {
  pdf: PDFDocumentProxy
  onProgress?: (done: number, total: number, found: number) => void
  shouldAbort?: () => boolean
}): Promise<Array<{ page: number; barcode: string; coverPreviewDataUrl: string | null }>> {
  const { pdf, onProgress, shouldAbort } = params
  const total = pdf.numPages
  const nativeDetector = createNativeBarcodeDetector()
  const zxingReader = buildZxingReader()
  const hits: Array<{ page: number; barcode: string; coverPreviewDataUrl: string | null }> = []

  const scanCanvas = document.createElement('canvas')
  const scanCtx = scanCanvas.getContext('2d', { willReadFrequently: true })
  if (!scanCtx) throw new Error('Could not create scanning canvas context.')

  for (let p = 1; p <= total; p += 1) {
    if (shouldAbort?.()) break

    const page = await pdf.getPage(p)
    const viewport = page.getViewport({ scale: 1.5 })
    scanCanvas.width = Math.max(1, Math.floor(viewport.width))
    scanCanvas.height = Math.max(1, Math.floor(viewport.height))
    await page.render({ canvasContext: scanCtx, viewport, canvas: scanCanvas }).promise

    let detected: string | null = null

    // 1. Hardware-accelerated native BarcodeDetector (Chrome/Edge macOS & Windows)
    if (nativeDetector) {
      try {
        const res = await nativeDetector.detect(scanCanvas)
        const val = res.find((r) => r.rawValue && r.rawValue.trim().length >= 3)?.rawValue?.trim()
        if (val) detected = val
      } catch {
        // fall through to ZXing
      }
    }

    // 2. Pure-JS ZXing fallback (checks top 40%, bottom 35% for upside-down covers, then full page)
    if (!detected) {
      const w = scanCanvas.width
      const h = scanCanvas.height
      detected =
        decodeRegionWithZxing(zxingReader, scanCtx, 0, 0, w, Math.floor(h * 0.42)) ||
        decodeRegionWithZxing(zxingReader, scanCtx, 0, Math.floor(h * 0.62), w, Math.floor(h * 0.38)) ||
        decodeRegionWithZxing(zxingReader, scanCtx, 0, 0, w, h)
    }

    if (detected) {
      // Crop top 34% directly from already-rendered scanCanvas for instant COE verification strip
      const cropH = Math.max(60, Math.floor(scanCanvas.height * 0.34))
      const previewCanvas = document.createElement('canvas')
      const targetW = Math.min(360, scanCanvas.width)
      const targetH = Math.max(40, Math.floor((cropH * targetW) / scanCanvas.width))
      previewCanvas.width = targetW
      previewCanvas.height = targetH
      const pctx = previewCanvas.getContext('2d')
      let previewUrl: string | null = null
      if (pctx) {
        pctx.drawImage(scanCanvas, 0, 0, scanCanvas.width, cropH, 0, 0, targetW, targetH)
        previewUrl = previewCanvas.toDataURL('image/jpeg', 0.7)
      }
      hits.push({ page: p, barcode: detected, coverPreviewDataUrl: previewUrl })
    }

    onProgress?.(p, total, hits.length)
  }

  return hits
}
