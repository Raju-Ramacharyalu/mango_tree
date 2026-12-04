import { Link } from 'react-router-dom'
import { ArrowRight, BellRing, CheckCircle2 } from 'lucide-react'
import { cn } from '@/utils/cn'
import type { RoleActionItem } from './dashboardWidgets'

const TONE_STYLES: Record<RoleActionItem['tone'], { card: string; count: string }> = {
  urgent: {
    card: 'border-red-200 bg-red-50/50 hover:border-red-300',
    count: 'text-red-700',
  },
  amber: {
    card: 'border-amber-200 bg-amber-50/50 hover:border-amber-300',
    count: 'text-amber-900',
  },
  indigo: {
    card: 'border-indigo-200 bg-indigo-50/40 hover:border-indigo-300',
    count: 'text-indigo-900',
  },
  emerald: {
    card: 'border-emerald-200 bg-emerald-50/40 hover:border-emerald-300',
    count: 'text-emerald-800',
  },
}

interface Props {
  items: RoleActionItem[]
  isLoading: boolean
}

export function RoleActionCenter({ items, isLoading }: Props) {
  if (items.length === 0) return null

  const pendingCount = items.filter((i) => i.tone === 'urgent' || i.tone === 'amber').length

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
          {pendingCount > 0 ? (
            <BellRing className="h-4 w-4 text-amber-600" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          )}
          Role-Specific Action Queue &amp; Approvals
        </h2>
        <span className="text-[11px] font-medium text-slate-500">
          {isLoading
            ? 'Refreshing live counts...'
            : pendingCount > 0
              ? `${pendingCount} queue${pendingCount === 1 ? '' : 's'} needing attention`
              : 'All tracked queues clear'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {items.map((item) => {
          const style = TONE_STYLES[item.tone]
          const isMoney = item.id.includes('fees') || item.id.includes('collected')
          return (
            <Link
              key={item.id}
              to={item.to}
              className={cn(
                'rounded-lg border p-3.5 transition flex flex-col justify-between gap-2 group',
                style.card
              )}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">{item.title}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </div>
                <p className={cn('text-2xl font-extrabold mt-1.5', style.count)}>
                  {isMoney ? `₹${item.count.toLocaleString('en-IN')}` : item.count.toLocaleString('en-IN')}
                </p>
              </div>
              <p className="text-[11px] text-slate-600 leading-snug">{item.subtitle}</p>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
