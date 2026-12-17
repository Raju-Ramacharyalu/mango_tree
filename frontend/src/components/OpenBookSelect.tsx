import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronRight, Folder, FolderOpen, Search, X, Star } from 'lucide-react'
import { cn } from '@/utils/cn'

export interface OpenBookOption {
  value: string
  label: string
  sublabel?: string
  folder: string
  badge?: string
  searchText?: string
}

interface Props {
  value: string
  onChange: (value: string) => void
  options: OpenBookOption[]
  priorityFolder?: string | string[] | null
  placeholder?: string
  searchPlaceholder?: string
  disabled?: boolean
  className?: string
  emptyText?: string
  allowClear?: boolean
}

export function inferCourseSemBadge(courseCode: string): string | undefined {
  const m = courseCode.trim().match(/[A-Za-z]+([1-8])\d{1,2}[A-Za-z]*$/)
  return m ? `S${m[1]}` : undefined
}

export function inferCourseDepartment(c: {
  course_code: string
  unit_code?: string | null
  unit_name?: string | null
}): string {
  if (c.unit_code && c.unit_name) return `${c.unit_code} — ${c.unit_name}`
  if (c.unit_code) return c.unit_code
  if (c.unit_name) return c.unit_name
  const code = c.course_code.toUpperCase()
  if (/^1B(MAT|PHY|CHE|ENG|KSK|KBK|ICO|SKS|ESC|PLC|IDTL|PRJ|CED)/.test(code)) return '1st Year / Basic Sciences'
  const m = code.match(/^\d{0,2}[A-Z]?([A-Z]{2,4})\d/)
  if (m) return `Dept: ${m[1]}`
  return 'General Courses'
}

export function buildCourseFolderOptions(
  courses: Array<{
    id: string
    course_code: string
    title: string
    default_credits?: number
    course_type?: string
    unit_code?: string | null
    unit_name?: string | null
  }>
): OpenBookOption[] {
  return courses.map((c) => {
    const folder = inferCourseDepartment(c)
    const sem = inferCourseSemBadge(c.course_code)
    const parts = [sem, c.course_type, c.default_credits != null ? `${c.default_credits}Cr` : null].filter(Boolean)
    return {
      value: c.id,
      label: `${c.course_code} — ${c.title}`,
      sublabel: folder,
      folder,
      badge: parts.join(' · ') || undefined,
      searchText: `${c.course_code} ${c.title} ${folder} ${sem ?? ''} ${c.course_type ?? ''}`.toLowerCase(),
    }
  })
}

export function buildStaffFolderOptions(
  staff: Array<{
    id: string
    employee_code: string
    full_name: string
    designation?: string
    department_label?: string | null
    branch_label?: string | null
    unit_code?: string | null
    unit_name?: string | null
  }>
): OpenBookOption[] {
  return staff.map((s) => {
    const folder =
      (s.unit_code && s.unit_name ? `${s.unit_code} — ${s.unit_name}` : null) ||
      s.branch_label ||
      s.department_label ||
      'General Faculty'
    return {
      value: s.id,
      label: `${s.full_name} (${s.employee_code})`,
      sublabel: s.designation || folder,
      folder,
      badge: s.designation || undefined,
      searchText: `${s.full_name} ${s.employee_code} ${folder} ${s.designation ?? ''}`.toLowerCase(),
    }
  })
}

export function buildBundleCourseFolderOptions(
  bundles: Array<{
    id: string
    bundle_code: string
    effective_course_code: string
    course_title?: string | null
    program_code: string
    program_level?: string | null
    usn_series_prefix?: string | null
    script_count: number
    status: string
    entered_count?: number
    mpc_count?: number
  }>
): OpenBookOption[] {
  return bundles.map((b) => {
    const code = b.effective_course_code.trim().toUpperCase()
    const title = (b.course_title ?? '').trim()
    const folder = title && title !== '—' ? `${code} — ${title}` : code
    const seriesTag = b.usn_series_prefix ? ` · ${b.usn_series_prefix}` : ''
    const hasProgress = typeof b.entered_count === 'number'
    const gradable = Math.max(0, b.script_count - (b.mpc_count ?? 0))
    const badge = hasProgress
      ? `${b.entered_count}/${gradable} · ${b.status}`
      : `${b.script_count} scripts · ${b.status}`
    return {
      value: b.id,
      label: `${b.bundle_code} (${b.program_code}${seriesTag})`,
      sublabel: folder,
      folder,
      badge,
      searchText: `${b.bundle_code} ${code} ${title} ${b.program_code} ${b.usn_series_prefix ?? ''} ${b.status}`.toLowerCase(),
    }
  })
}

export function buildEvaluationPatternFolderOptions(
  patterns: Array<{
    code: string
    name: string
    rule_type: string
    is_system?: boolean
  }>
): OpenBookOption[] {
  const folderLabels: Record<string, string> = {
    PAIRED_OR: 'Paired Module (OR) Patterns',
    BEST_N_PLUS_MANDATORY: 'Best-N + Mandatory (PG) Patterns',
    DIRECT_OMR: 'OMR Objective Patterns',
    SUM_ALL: 'Sum-All Patterns',
  }
  return patterns.map((p) => {
    const folder =
      p.is_system === false ? 'Custom Institution Patterns' : (folderLabels[p.rule_type] ?? 'Other Patterns')
    return {
      value: p.code,
      label: p.name,
      sublabel: p.code,
      folder,
      badge: p.code,
      searchText: `${p.code} ${p.name} ${p.rule_type} ${folder}`.toLowerCase(),
    }
  })
}

function matchesPriority(folderName: string, priority: string | string[] | null | undefined): boolean {
  if (!priority) return false
  const list = Array.isArray(priority) ? priority : [priority]
  const f = folderName.toLowerCase()
  return list.some((item) => {
    const p = (item ?? '').trim().toLowerCase()
    if (!p) return false
    return f === p || f.startsWith(`${p} `) || f.startsWith(`${p}—`) || f.includes(p)
  })
}

interface PopoverRect {
  top?: number
  bottom?: number
  left: number
  width: number
}

export function OpenBookSelect({
  value,
  onChange,
  options,
  priorityFolder,
  placeholder = 'Select option...',
  searchPlaceholder = 'Search code, title, or department...',
  disabled = false,
  className,
  emptyText = 'No matching items found.',
  allowClear = true,
}: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({})
  const [popoverRect, setPopoverRect] = useState<PopoverRect | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  const selectedOption = useMemo(() => options.find((o) => o.value === value) ?? null, [options, value])

  const groupedFolders = useMemo(() => {
    const q = query.trim().toLowerCase()
    const filtered = q
      ? options.filter((o) => (o.searchText ?? `${o.label} ${o.folder}`.toLowerCase()).includes(q))
      : options

    const map = new Map<string, OpenBookOption[]>()
    for (const opt of filtered) {
      const list = map.get(opt.folder) ?? []
      list.push(opt)
      map.set(opt.folder, list)
    }

    const entries = Array.from(map.entries()).map(([folder, items]) => ({
      folder,
      isPriority: matchesPriority(folder, priorityFolder),
      items: items.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
    }))

    entries.sort((a, b) => {
      if (a.isPriority !== b.isPriority) return a.isPriority ? -1 : 1
      return a.folder.localeCompare(b.folder)
    })
    return entries
  }, [options, query, priorityFolder])

  const updatePosition = useCallback(() => {
    const btn = buttonRef.current
    if (!btn) return
    const rect = btn.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    const width = Math.min(vw - 16, Math.max(rect.width, 280))
    const left = Math.max(8, Math.min(rect.left, vw - width - 8))
    const spaceBelow = vh - rect.bottom
    const openUpward = spaceBelow < 290 && rect.top > 240
    if (openUpward) {
      setPopoverRect({ bottom: vh - rect.top + 4, left, width })
    } else {
      setPopoverRect({ top: rect.bottom + 4, left, width })
    }
  }, [])

  useEffect(() => {
    if (!open) return
    updatePosition()
    setExpandedFolders((prev) => {
      const next = { ...prev }
      groupedFolders.forEach((g, idx) => {
        if (next[g.folder] === undefined) {
          next[g.folder] = g.isPriority || groupedFolders.length <= 2 || idx === 0
        }
      })
      return next
    })
  }, [open, groupedFolders, updatePosition])

  useEffect(() => {
    if (!open) return
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    const onRelayout = () => updatePosition()
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', onRelayout, true)
    window.addEventListener('resize', onRelayout)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onRelayout, true)
      window.removeEventListener('resize', onRelayout)
    }
  }, [open, updatePosition])

  const toggleFolder = (folder: string) => {
    setExpandedFolders((prev) => ({ ...prev, [folder]: !prev[folder] }))
  }

  const menuPopover =
    open && popoverRect
      ? createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              top: popoverRect.top,
              bottom: popoverRect.bottom,
              left: popoverRect.left,
              width: popoverRect.width,
              zIndex: 9999,
            }}
            className="rounded-lg border border-slate-300 bg-white shadow-2xl overflow-hidden"
          >
            <div className="p-2 border-b border-slate-200 bg-slate-50 flex items-center gap-1.5">
              <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
              />
              {query && (
                <button type="button" onClick={() => setQuery('')} className="text-slate-400 hover:text-slate-700">
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
              {groupedFolders.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-slate-500">{emptyText}</div>
              ) : (
                groupedFolders.map((group) => {
                  const isExpanded = Boolean(query.trim()) || Boolean(expandedFolders[group.folder])
                  return (
                    <div key={group.folder}>
                      <button
                        type="button"
                        onClick={() => toggleFolder(group.folder)}
                        className={cn(
                          'w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left text-[11px] font-bold transition',
                          group.isPriority
                            ? 'bg-indigo-50 text-indigo-950 hover:bg-indigo-100/80'
                            : 'bg-slate-50/90 text-slate-700 hover:bg-slate-100'
                        )}
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          )}
                          {isExpanded ? (
                            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                          ) : (
                            <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                          )}
                          <span className="truncate">{group.folder}</span>
                          {group.isPriority && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-indigo-600 px-1.5 py-0.2 text-[9px] font-bold text-white shrink-0">
                              <Star className="h-2.5 w-2.5 fill-amber-300 text-amber-300" /> Priority
                            </span>
                          )}
                        </span>
                        <span className="rounded-full bg-white border border-slate-200 px-1.5 py-0.2 text-[10px] font-semibold text-slate-600 shrink-0">
                          {group.items.length}
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="divide-y divide-slate-50 bg-white">
                          {group.items.map((opt) => {
                            const isSelected = opt.value === value
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => {
                                  onChange(opt.value)
                                  setOpen(false)
                                  setQuery('')
                                }}
                                className={cn(
                                  'w-full pl-7 pr-3 py-1.5 flex items-center justify-between gap-2 text-left text-xs transition',
                                  isSelected
                                    ? 'bg-indigo-600 text-white font-semibold'
                                    : 'text-slate-800 hover:bg-indigo-50/70'
                                )}
                              >
                                <span className="truncate">{opt.label}</span>
                                {opt.badge && (
                                  <span
                                    className={cn(
                                      'rounded px-1.5 py-0.5 text-[10px] font-mono shrink-0',
                                      isSelected ? 'bg-indigo-500 text-white' : 'bg-slate-100 text-slate-600'
                                    )}
                                  >
                                    {opt.badge}
                                  </span>
                                )}
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          </div>,
          document.body
        )
      : null

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={cn(
          'w-full flex items-center justify-between gap-2 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-left text-xs transition',
          disabled ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'hover:border-indigo-400 focus:border-indigo-500',
          open && 'ring-2 ring-indigo-500/20 border-indigo-500'
        )}
      >
        <span className={cn('truncate', selectedOption ? 'font-medium text-slate-900' : 'text-slate-400')}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {allowClear && selectedOption && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation()
                onChange('')
              }}
              className="p-0.5 rounded hover:bg-slate-200 text-slate-400 hover:text-slate-700"
              title="Clear selection"
            >
              <X className="h-3 w-3" />
            </span>
          )}
          <ChevronDown className={cn('h-3.5 w-3.5 text-slate-400 transition', open && 'rotate-180')} />
        </div>
      </button>
      {menuPopover}
    </div>
  )
}
