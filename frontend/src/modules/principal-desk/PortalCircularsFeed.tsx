import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BellRing, ChevronDown, ChevronUp, FileText, Printer } from 'lucide-react'
import { supabase } from '@/services/supabase'
import { cn } from '@/utils/cn'
import {
  CIRCULAR_DOC_LABELS,
  type CircularAudience,
  type PrincipalCircularRow,
} from './principalDeskHelpers'
import { printPrincipalCircularPdf } from './circularPrint'

export function filterCircularsForAudience(
  rows: PrincipalCircularRow[],
  audiences: CircularAudience[]
): PrincipalCircularRow[] {
  const allowed = new Set(audiences)
  return rows.filter((r) => r.status === 'PUBLISHED' && allowed.has(r.target_audience))
}

interface Props {
  institutionId: string
  institutionName: string
  audiences: CircularAudience[]
  compact?: boolean
}

export function PortalCircularsFeed({
  institutionId,
  institutionName,
  audiences,
  compact = false,
}: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const audienceKey = audiences.join(',')

  const { data: circulars = [] } = useQuery<PrincipalCircularRow[]>({
    queryKey: ['portal_principal_circulars', institutionId, audienceKey],
    enabled: Boolean(institutionId),
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('principal_circulars')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('status', 'PUBLISHED')
        .in('target_audience', audiences)
        .order('issue_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(15)
      if (error) throw error
      return (data ?? []) as PrincipalCircularRow[]
    },
  })

  if (circulars.length === 0) return null

  const visible = showAll ? circulars : circulars.slice(0, compact ? 2 : 3)
  const hasUrgent = circulars.some((c) => c.priority === 'URGENT')

  return (
    <div
      className={cn(
        'bg-white border shadow-xs overflow-hidden',
        compact ? 'rounded-3xl border-amber-200/80' : 'rounded-2xl border-indigo-200/80'
      )}
    >
      <div
        className={cn(
          'px-4 py-2.5 border-b flex items-center justify-between gap-2',
          hasUrgent
            ? 'bg-gradient-to-r from-rose-50 via-amber-50 to-white border-amber-200'
            : 'bg-gradient-to-r from-indigo-50/80 via-[#FFFBF2] to-white border-amber-200/70'
        )}
      >
        <div className="flex items-center gap-2 min-w-0">
          <BellRing
            className={cn('h-4 w-4 shrink-0', hasUrgent ? 'text-rose-600' : 'text-[#1A1C4B]')}
          />
          <p className="text-xs font-extrabold text-[#1A1C4B] truncate">
            Principal Office Circulars &amp; Notices
          </p>
          <span className="rounded-full bg-[#1A1C4B] text-amber-300 px-2 py-0.5 text-[10px] font-bold shrink-0">
            {circulars.length}
          </span>
        </div>
        {circulars.length > (compact ? 2 : 3) && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="text-[11px] font-bold text-indigo-700 hover:underline shrink-0"
          >
            {showAll ? 'Show less' : `View all (${circulars.length})`}
          </button>
        )}
      </div>

      <div className="divide-y divide-amber-100/80">
        {visible.map((c) => {
          const isOpen = expandedId === c.id
          return (
            <div key={c.id} className="px-4 py-2.5 text-xs">
              <button
                type="button"
                onClick={() => setExpandedId(isOpen ? null : c.id)}
                className="w-full text-left flex items-start justify-between gap-2"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-indigo-900">
                      <FileText className="h-3 w-3 text-indigo-500" />
                      {c.ref_number}
                    </span>
                    <span className="rounded bg-slate-100 text-slate-700 px-1.5 py-0.2 text-[9px] font-bold">
                      {CIRCULAR_DOC_LABELS[c.doc_type]}
                    </span>
                    {c.priority !== 'NORMAL' && (
                      <span
                        className={cn(
                          'rounded-full px-1.5 py-0.2 text-[9px] font-extrabold',
                          c.priority === 'URGENT'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-900'
                        )}
                      >
                        {c.priority}
                      </span>
                    )}
                    <span className="text-[10px] text-slate-400">{c.issue_date}</span>
                  </div>
                  <p className="font-bold text-slate-900 leading-snug">{c.subject}</p>
                </div>
                {isOpen ? (
                  <ChevronUp className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                )}
              </button>

              {isOpen && (
                <div className="mt-2.5 pt-2.5 border-t border-slate-100 space-y-2.5">
                  <p className="text-slate-700 whitespace-pre-line leading-relaxed">{c.body_text}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] text-slate-400">
                      Issued by {c.signatory_label || 'Principal'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void printPrincipalCircularPdf({
                          institutionId,
                          institutionName,
                          circular: c,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-900 hover:bg-indigo-100"
                    >
                      <Printer className="h-3 w-3" /> Official Letterhead PDF
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
