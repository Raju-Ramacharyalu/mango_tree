import JSZip from 'jszip'

export interface ScanBlueprintBundleInput {
  bundle_code: string
  effective_course_code: string
  course_title?: string | null
  program_code: string
  program_level?: string | null
  usn_series_prefix?: string | null
  script_count: number
  scan_file_name?: string | null
  scan_indexed_at?: string | null
}

export interface ScanBlueprintCourseFolder {
  courseCode: string
  courseFolder: string
  courseTitle: string
  totalScripts: number
  bundles: Array<{
    bundleCode: string
    targetFileName: string
    programCode: string
    programLevel: string
    seriesPrefix: string
    scriptCount: number
    alreadyIndexed: boolean
  }>
  checklistText: string
}

export interface ScanBlueprintPlan {
  cycleFolder: string
  totalBundles: number
  totalScripts: number
  courses: ScanBlueprintCourseFolder[]
  manifestCsv: string
  readmeText: string
  windowsBatScript: string
  macCommandScript: string
}

export function sanitizePathSegment(raw: string | null | undefined, fallback = 'GENERAL'): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
  return cleaned || fallback
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = String(val ?? '').trim()
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

export function buildScanBlueprintPlan(
  cycleCode: string,
  bundles: ScanBlueprintBundleInput[]
): ScanBlueprintPlan {
  const cycleFolder = sanitizePathSegment(cycleCode, 'EXAM_CYCLE')
  const map = new Map<
    string,
    {
      courseCode: string
      courseFolder: string
      courseTitle: string
      items: ScanBlueprintBundleInput[]
    }
  >()

  for (const b of bundles) {
    const code = b.effective_course_code.trim().toUpperCase() || 'GENERAL'
    const folder = sanitizePathSegment(code, 'GENERAL')
    const existing = map.get(folder) ?? {
      courseCode: code,
      courseFolder: folder,
      courseTitle: (b.course_title ?? '').trim() || code,
      items: [],
    }
    existing.items.push(b)
    map.set(folder, existing)
  }

  const courses: ScanBlueprintCourseFolder[] = Array.from(map.values())
    .sort((a, b) => a.courseCode.localeCompare(b.courseCode, undefined, { numeric: true }))
    .map((group) => {
      const sortedItems = [...group.items].sort((a, b) =>
        a.bundle_code.localeCompare(b.bundle_code, undefined, { numeric: true })
      )
      const mappedBundles = sortedItems.map((b) => {
        const safeBundle = sanitizePathSegment(b.bundle_code, 'BUNDLE')
        const targetFileName = b.scan_file_name?.trim() || `${safeBundle}.pdf`
        return {
          bundleCode: b.bundle_code,
          targetFileName,
          programCode: b.program_code,
          programLevel: b.program_level || 'UG',
          seriesPrefix: b.usn_series_prefix || '',
          scriptCount: Number(b.script_count || 0),
          alreadyIndexed: Boolean(b.scan_indexed_at),
        }
      })

      const totalScripts = mappedBundles.reduce((sum, x) => sum + x.scriptCount, 0)
      const checklistLines = [
        `SCANNING CHECKLIST — ${group.courseCode} (${group.courseTitle})`,
        `Exam Cycle : ${cycleCode}`,
        `Folder Path: Scans/${cycleFolder}/${group.courseFolder}/`,
        `Bundles    : ${mappedBundles.length} | Total Present Booklets: ${totalScripts}`,
        '========================================================================',
        'Scanner Presets: 150-200 DPI | Grayscale (8-bit) | Duplex | 1 PDF / Bundle',
        'Stack Order    : Form A (USN) order (no physical shuffling required)',
        'Page-1 Barcode : Pre-printed Booklet No. barcode on Page 1 splits booklets',
        '------------------------------------------------------------------------',
        ...mappedBundles.map(
          (mb, idx) =>
            `[ ] ${String(idx + 1).padStart(2, '0')}. ${mb.targetFileName}  |  Bundle: ${mb.bundleCode}  |  Branch: ${mb.programCode}${mb.seriesPrefix ? ` (${mb.seriesPrefix})` : ''}  |  Booklets: ${mb.scriptCount}${mb.alreadyIndexed ? '  [INDEXED]' : ''}`
        ),
        '',
      ]

      return {
        courseCode: group.courseCode,
        courseFolder: group.courseFolder,
        courseTitle: group.courseTitle,
        totalScripts,
        bundles: mappedBundles,
        checklistText: checklistLines.join('\r\n'),
      }
    })

  const headers = [
    'Course_Code',
    'Course_Title',
    'Bundle_Code',
    'Branch',
    'Level',
    'USN_Series',
    'Expected_Booklets',
    'Folder_Path',
    'Recommended_PDF_Filename',
    'OSM_Indexed',
  ]
  const csvRows: Array<Array<string | number>> = []
  for (const c of courses) {
    for (const b of c.bundles) {
      csvRows.push([
        c.courseCode,
        c.courseTitle,
        b.bundleCode,
        b.programCode,
        b.programLevel,
        b.seriesPrefix,
        b.scriptCount,
        `Scans/${cycleFolder}/${c.courseFolder}`,
        b.targetFileName,
        b.alreadyIndexed ? 'YES' : 'NO',
      ])
    }
  }
  const manifestCsv =
    '\uFEFF' + [headers, ...csvRows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n') + '\r\n'

  const totalBundles = courses.reduce((s, c) => s + c.bundles.length, 0)
  const totalScripts = courses.reduce((s, c) => s + c.totalScripts, 0)

  const readmeText = [
    'DIGITAL EVALUATION (OSM) — SCANNING DESK BLUEPRINT',
    `Exam Cycle : ${cycleCode}`,
    `Folders    : ${courses.length} Course Folder(s) | ${totalBundles} Bundle(s) | ${totalScripts} Present Booklets`,
    '========================================================================',
    '1. Extract this ZIP onto your scanning PC or LAN share (e.g. D:\\Scans or Z:\\Scans).',
    '2. Recommended ADF Scanner Profile: 150-200 DPI, Grayscale, Duplex, 1 continuous PDF per bundle.',
    '3. Keep physical booklets in Form A (USN) order — no manual shuffling needed.',
    '4. Save each bundle PDF inside its matching Course Code folder (check _SCAN_CHECKLIST.txt).',
    '5. In Mango Tree -> Bundles & Decoding -> click "Scan Index" on the bundle to detect Page-1',
    '   barcodes and save the strictly blind Page 2..N index to Supabase.',
    '6. Evaluators connect the root Scans folder once in Evaluation Desk -> Digital OSM.',
    '',
  ].join('\r\n')

  const windowsBatLines = [
    '@echo off',
    `echo Creating Digital OSM Scan Folders for ${cycleCode}...`,
    ...courses.map((c) => `mkdir "%~dp0${c.courseFolder}" 2>nul`),
    `echo Done! Created ${courses.length} Course Code folder(s) inside %~dp0`,
    'pause',
    '',
  ]

  const macCommandLines = [
    '#!/bin/zsh',
    'cd "$(dirname "$0")"',
    ...courses.map((c) => `mkdir -p "${c.courseFolder}"`),
    `echo "Done! Created ${courses.length} Course Code folder(s) in $(pwd)"`,
    '',
  ]

  return {
    cycleFolder,
    totalBundles,
    totalScripts,
    courses,
    manifestCsv,
    readmeText,
    windowsBatScript: windowsBatLines.join('\r\n'),
    macCommandScript: macCommandLines.join('\n'),
  }
}

export async function downloadScanBlueprintZip(
  cycleCode: string,
  bundles: ScanBlueprintBundleInput[]
): Promise<{ courseCount: number; bundleCount: number; zipFileName: string }> {
  const plan = buildScanBlueprintPlan(cycleCode, bundles)
  const zip = new JSZip()
  const root = zip.folder(`Scans/${plan.cycleFolder}`)!

  root.file('00_SCAN_MANIFEST.csv', plan.manifestCsv)
  root.file('README_SCANNING_GUIDE.txt', plan.readmeText)
  root.file('Create_Scan_Folders.bat', plan.windowsBatScript)
  root.file('Create_Scan_Folders.command', plan.macCommandScript)

  for (const c of plan.courses) {
    const courseDir = root.folder(c.courseFolder)!
    courseDir.file('_SCAN_CHECKLIST.txt', c.checklistText)
  }

  const blob = await zip.generateAsync({ type: 'blob' })
  const zipFileName = `${plan.cycleFolder}_Scan_Folder_Blueprint.zip`
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = zipFileName
  a.click()
  URL.revokeObjectURL(url)

  return {
    courseCount: plan.courses.length,
    bundleCount: plan.totalBundles,
    zipFileName,
  }
}

async function writeTextFile(
  dirHandle: FileSystemDirectoryHandle,
  fileName: string,
  content: string
): Promise<void> {
  const fileHandle = await dirHandle.getFileHandle(fileName, { create: true })
  const writable = await fileHandle.createWritable()
  await writable.write(content)
  await writable.close()
}

export function supportsWritableDirectoryPicker(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  )
}

export async function createScanFoldersOnDisk(
  cycleCode: string,
  bundles: ScanBlueprintBundleInput[]
): Promise<{ rootName: string; cycleFolder: string; courseCount: number; bundleCount: number }> {
  const picker = (
    window as unknown as {
      showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>
    }
  ).showDirectoryPicker
  if (typeof picker !== 'function') {
    throw new Error('Direct folder creation requires Chrome or Edge. Use "Scan Blueprint (.zip)" on this browser.')
  }

  const plan = buildScanBlueprintPlan(cycleCode, bundles)
  const pickedDir = await picker({ mode: 'readwrite' })

  const scansRoot =
    pickedDir.name.trim().toLowerCase() === 'scans'
      ? pickedDir
      : await pickedDir.getDirectoryHandle('Scans', { create: true })

  const cycleDir = await scansRoot.getDirectoryHandle(plan.cycleFolder, { create: true })
  await writeTextFile(cycleDir, '00_SCAN_MANIFEST.csv', plan.manifestCsv)
  await writeTextFile(cycleDir, 'README_SCANNING_GUIDE.txt', plan.readmeText)

  for (const c of plan.courses) {
    const courseDir = await cycleDir.getDirectoryHandle(c.courseFolder, { create: true })
    await writeTextFile(courseDir, '_SCAN_CHECKLIST.txt', c.checklistText)
  }

  return {
    rootName: pickedDir.name,
    cycleFolder: plan.cycleFolder,
    courseCount: plan.courses.length,
    bundleCount: plan.totalBundles,
  }
}
