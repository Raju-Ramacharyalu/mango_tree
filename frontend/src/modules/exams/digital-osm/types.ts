export type ScanOrderMode = 'USN_ORDER' | 'DUMMY_ORDER'

export type OsmStampTool = 'PAN' | 'TICK' | 'CROSS' | 'QUESTION' | 'BLANK' | 'MARK'

export interface OsmAnnotation {
  id: string
  /** 1-based relative page index inside the blind script (Page 1 = scan_page_start, NEVER the cover) */
  page: number
  type: Exclude<OsmStampTool, 'PAN'>
  /** Normalized 0..1 coordinates so stamps scale cleanly across any zoom or screen */
  x: number
  y: number
  label?: string
  qKey?: string
}

export interface DetectedBookletSegment {
  coverPage: number
  pageStart: number
  pageEnd: number
  barcodeValue: string | null
  coverPreviewDataUrl?: string | null
  detectionMethod: 'BARCODE' | 'FIXED' | 'MANUAL'
}

export interface BlindOsmScriptMeta {
  script_id: string
  dummy_code: string
  scan_page_start: number | null
  scan_page_end: number | null
  osm_visited_pages: number[]
  osm_annotations_json: OsmAnnotation[]
}

export interface BlindOsmBundleMeta {
  bundle: {
    id: string
    bundle_code: string
    effective_course_code: string
    scan_file_name: string | null
    scan_total_pages: number | null
    scan_indexed_at: string | null
  }
  scripts: BlindOsmScriptMeta[]
}

/**
 * Pluggable storage abstraction: Phase 1 resolves local folder/file PDFs;
 * Phase 2/3 plugs in Supabase Storage or Cloudflare R2 signed URLs with zero viewer changes.
 */
export interface BookletSourceAdapter {
  kind: 'LOCAL_FOLDER' | 'LOCAL_FILE' | 'CLOUD_SIGNED_URL'
  label: string
  fileCount: number
  resolveBundleFile(params: {
    bundleCode: string
    courseCode: string
    scanFileName?: string | null
  }): Promise<File | null>
}
