import type { DetectedBookletSegment, ScanOrderMode } from './types'

export interface IndexableBundleScript {
  id: string
  script_sequence: number
  dummy_code: string
  student_reg_no: string
  student_name: string
  is_absent: boolean
  is_malpractice: boolean
}

export function orderScriptsForScanning<T extends IndexableBundleScript>(
  scripts: T[],
  mode: ScanOrderMode
): T[] {
  const present = scripts.filter((s) => !s.is_absent && !s.is_malpractice)
  return [...present].sort((a, b) => {
    if (mode === 'USN_ORDER') {
      const cmp = a.student_reg_no.localeCompare(b.student_reg_no, undefined, { numeric: true })
      if (cmp !== 0) return cmp
    }
    return a.script_sequence - b.script_sequence || a.dummy_code.localeCompare(b.dummy_code, undefined, { numeric: true })
  })
}

/**
 * Converts detected Page-1 cover hits into strictly blind evaluatable page ranges.
 * Filters duplicate/stray barcodes within minGapPages of the previous cover and
 * always excludes Page 1 (scan_page_start = coverPage + 1).
 */
export function buildSegmentsFromCoverPages(
  hits: Array<{ page: number; barcode: string | null; coverPreviewDataUrl?: string | null }>,
  totalPages: number,
  minGapPages = 4
): DetectedBookletSegment[] {
  const sorted = [...hits]
    .filter((h) => h.page >= 1 && h.page <= totalPages)
    .sort((a, b) => a.page - b.page)

  const filtered: typeof sorted = []
  for (const h of sorted) {
    const prev = filtered[filtered.length - 1]
    if (!prev || h.page - prev.page >= Math.max(2, minGapPages)) {
      filtered.push(h)
    }
  }

  return filtered
    .map((h, idx) => {
      const nextCover = filtered[idx + 1]?.page ?? totalPages + 1
      const pageStart = h.page + 1
      const pageEnd = nextCover - 1
      return {
        coverPage: h.page,
        pageStart,
        pageEnd,
        barcodeValue: h.barcode,
        coverPreviewDataUrl: h.coverPreviewDataUrl ?? null,
        detectionMethod: 'BARCODE' as const,
      }
    })
    .filter((seg) => seg.pageEnd >= seg.pageStart)
}

export function buildFixedPageSegments(
  totalPages: number,
  pagesPerBooklet: number
): DetectedBookletSegment[] {
  const step = Math.max(2, Math.floor(pagesPerBooklet))
  const out: DetectedBookletSegment[] = []
  for (let cover = 1; cover <= totalPages; cover += step) {
    const pageStart = cover + 1
    const pageEnd = Math.min(totalPages, cover + step - 1)
    if (pageEnd >= pageStart) {
      out.push({
        coverPage: cover,
        pageStart,
        pageEnd,
        barcodeValue: null,
        coverPreviewDataUrl: null,
        detectionMethod: 'FIXED',
      })
    }
  }
  return out
}

export function splitSegmentAtPage(
  segments: DetectedBookletSegment[],
  segmentIndex: number,
  newCoverPage: number
): DetectedBookletSegment[] {
  const target = segments[segmentIndex]
  if (!target) return segments
  if (newCoverPage <= target.pageStart || newCoverPage >= target.pageEnd) {
    return segments
  }
  const first: DetectedBookletSegment = {
    ...target,
    pageEnd: newCoverPage - 1,
  }
  const second: DetectedBookletSegment = {
    coverPage: newCoverPage,
    pageStart: newCoverPage + 1,
    pageEnd: target.pageEnd,
    barcodeValue: null,
    coverPreviewDataUrl: null,
    detectionMethod: 'MANUAL',
  }
  return [...segments.slice(0, segmentIndex), first, second, ...segments.slice(segmentIndex + 1)]
}

export function mergeSegmentWithPrevious(
  segments: DetectedBookletSegment[],
  segmentIndex: number
): DetectedBookletSegment[] {
  if (segmentIndex <= 0 || segmentIndex >= segments.length) return segments
  const prev = segments[segmentIndex - 1]
  const cur = segments[segmentIndex]
  const merged: DetectedBookletSegment = {
    ...prev,
    pageEnd: cur.pageEnd,
    detectionMethod: 'MANUAL',
  }
  return [...segments.slice(0, segmentIndex - 1), merged, ...segments.slice(segmentIndex + 1)]
}

export function validateSegmentsAgainstScripts(
  segments: DetectedBookletSegment[],
  expectedCount: number
): {
  status: 'MATCH' | 'TOO_FEW' | 'TOO_MANY'
  medianPages: number
  suspiciousIndices: number[]
} {
  const lengths = segments.map((s) => s.pageEnd - s.coverPage + 1)
  const sortedLen = [...lengths].sort((a, b) => a - b)
  const medianPages =
    sortedLen.length === 0 ? 0 : sortedLen[Math.floor(sortedLen.length / 2)]

  const suspiciousIndices: number[] = []
  if (medianPages > 0 && segments.length >= 2) {
    lengths.forEach((len, idx) => {
      if (len >= Math.ceil(medianPages * 1.55) || len <= Math.floor(medianPages * 0.45)) {
        suspiciousIndices.push(idx)
      }
    })
  }

  const status =
    segments.length === expectedCount
      ? 'MATCH'
      : segments.length < expectedCount
        ? 'TOO_FEW'
        : 'TOO_MANY'

  return { status, medianPages, suspiciousIndices }
}

/**
 * Returns strictly the blind evaluatable PDF page numbers [scan_page_start..scan_page_end].
 * Cover page (scan_page_start - 1) is never included.
 */
export function resolveBlindPageList(
  pageStart: number | null | undefined,
  pageEnd: number | null | undefined
): number[] {
  if (!pageStart || !pageEnd || pageStart < 2 || pageEnd < pageStart) return []
  const pages: number[] = []
  for (let p = pageStart; p <= pageEnd; p += 1) pages.push(p)
  return pages
}

export function normalizePdfMatchKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\.pdf$/i, '')
    .replace(/[^a-z0-9]+/g, '')
}

export function matchLocalPdfFile(
  entries: Array<{ relPath: string; file: File }>,
  params: { bundleCode: string; courseCode: string; scanFileName?: string | null }
): File | null {
  const pdfs = entries.filter((e) => e.file.name.toLowerCase().endsWith('.pdf'))
  if (pdfs.length === 0) return null

  const wantedFile = params.scanFileName ? normalizePdfMatchKey(params.scanFileName) : ''
  const wantedBundle = normalizePdfMatchKey(params.bundleCode)
  const wantedCourse = normalizePdfMatchKey(params.courseCode)

  // 1. Exact scan_file_name match
  if (wantedFile) {
    const exact = pdfs.find((e) => normalizePdfMatchKey(e.file.name) === wantedFile)
    if (exact) return exact.file
  }

  // 2. Exact bundle_code.pdf match (prefer inside matching Course Code folder if duplicates exist)
  const bundleMatches = pdfs.filter((e) => normalizePdfMatchKey(e.file.name) === wantedBundle)
  if (bundleMatches.length === 1) return bundleMatches[0].file
  if (bundleMatches.length > 1) {
    const inCourse = bundleMatches.find((e) => normalizePdfMatchKey(e.relPath).includes(wantedCourse))
    return (inCourse ?? bundleMatches[0]).file
  }

  // 3. Partial bundle_code inclusion (e.g. 1BMATS101-CS-B01_SCAN.pdf)
  const partial = pdfs.find((e) => normalizePdfMatchKey(e.file.name).includes(wantedBundle))
  if (partial) return partial.file

  return null
}
