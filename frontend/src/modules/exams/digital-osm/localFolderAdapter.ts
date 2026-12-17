import type { BookletSourceAdapter } from './types'
import { matchLocalPdfFile } from './osmHelpers'

interface LocalFileEntry {
  relPath: string
  file: File
}

async function collectFilesFromDirectoryHandle(
  dirHandle: FileSystemDirectoryHandle,
  prefix = '',
  depth = 0
): Promise<LocalFileEntry[]> {
  if (depth > 4) return []
  const out: LocalFileEntry[] = []
  const iter = (dirHandle as unknown as { values: () => AsyncIterable<FileSystemHandle> }).values()
  for await (const handle of iter) {
    const relPath = prefix ? `${prefix}/${handle.name}` : handle.name
    if (handle.kind === 'file') {
      if (handle.name.toLowerCase().endsWith('.pdf')) {
        const file = await (handle as FileSystemFileHandle).getFile()
        out.push({ relPath, file })
      }
    } else if (handle.kind === 'directory') {
      const nested = await collectFilesFromDirectoryHandle(
        handle as FileSystemDirectoryHandle,
        relPath,
        depth + 1
      )
      out.push(...nested)
    }
  }
  return out
}

export function createLocalFolderAdapterFromEntries(
  label: string,
  entries: LocalFileEntry[]
): BookletSourceAdapter {
  const pdfEntries = entries.filter((e) => e.file.name.toLowerCase().endsWith('.pdf'))
  return {
    kind: 'LOCAL_FOLDER',
    label,
    fileCount: pdfEntries.length,
    async resolveBundleFile(params) {
      return matchLocalPdfFile(pdfEntries, params)
    },
  }
}

export function createSinglePdfFileAdapter(file: File): BookletSourceAdapter {
  return {
    kind: 'LOCAL_FILE',
    label: file.name,
    fileCount: 1,
    async resolveBundleFile() {
      return file
    },
  }
}

export function createLocalFolderAdapterFromFileList(files: FileList): BookletSourceAdapter {
  const entries: LocalFileEntry[] = Array.from(files)
    .filter((f) => f.name.toLowerCase().endsWith('.pdf'))
    .map((f) => ({
      relPath: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name,
      file: f,
    }))
  const rootName = entries[0]?.relPath.split('/')[0] || 'Local Scans Folder'
  return createLocalFolderAdapterFromEntries(rootName, entries)
}

export function supportsDirectoryPicker(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
}

export async function pickLocalScansFolder(): Promise<BookletSourceAdapter> {
  const picker = (window as unknown as { showDirectoryPicker: (opts?: { mode?: string }) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker
  const handle = await picker({ mode: 'read' })
  const entries = await collectFilesFromDirectoryHandle(handle)
  return createLocalFolderAdapterFromEntries(handle.name, entries)
}
